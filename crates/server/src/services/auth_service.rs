use argon2::Argon2;
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use patient_adt_shared::{
    ChangePasswordRequest, CreateUserRequest, ErrorCode, FirstRunSetupRequest, LoginRequest,
    LoginResponse, UpdateUserRequest, UserRole, UserSummary, normalize_required_text,
    validate_password, validate_username,
};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::rate_limit::LoginRateLimiter;
use crate::repositories::auth_repo;
use crate::seed_data;
use crate::state::AppState;

/// Atomically performs one-time first-run system initialization:
/// - Acquires a PostgreSQL transaction-scoped advisory lock so concurrent requests cannot race.
/// - Rejects with 409 Conflict if ANY user already exists (permanently locked after setup).
/// - Saves hospital name, creates the first admin account (with the password chosen by the user),
///   optionally loads Arabic starter master data, and returns an active session token.
pub async fn initialize_first_run(
    state: &AppState,
    req: FirstRunSetupRequest,
) -> AppResult<LoginResponse> {
    let hospital_name = normalize_required_text(&req.hospital_name, 120)
        .map_err(|_| AppError::validation("يرجى إدخال اسم المستشفى."))?;
    let full_name = normalize_required_text(&req.admin_full_name, 120)
        .map_err(|_| AppError::validation("يرجى إدخال الاسم الكامل لمدير النظام."))?;
    let username = validate_username(&req.admin_username).map_err(AppError::validation)?;
    validate_password(&req.admin_password).map_err(AppError::validation)?;

    let pw = req.admin_password;
    let pw_hash = tokio::task::spawn_blocking(move || hash_password(&pw))
        .await
        .map_err(|e| AppError::internal("setup_hash_join", e))?
        .map_err(|e| AppError::internal("setup_hash", e))?;

    let mut tx = state.pool.begin().await?;

    // Serialize concurrent first-run setup requests across all reception PCs.
    sqlx::query("SELECT pg_advisory_xact_lock(72819405)")
        .execute(&mut *tx)
        .await?;

    let existing_users = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
        .fetch_one(&mut *tx)
        .await?;
    if existing_users > 0 {
        return Err(AppError::conflict(
            ErrorCode::Conflict,
            "تم إعداد النظام مسبقًا. يرجى تسجيل الدخول بحسابك.",
        ));
    }

    let admin_id = Uuid::new_v4();
    let user_row = sqlx::query_as::<_, auth_repo::UserRow>(
        r#"
        INSERT INTO users (id, username, full_name, password_hash, role, is_active, must_change_password)
        VALUES ($1, $2, $3, $4, 'admin', TRUE, FALSE)
        RETURNING id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        "#,
    )
    .bind(admin_id)
    .bind(&username)
    .bind(&full_name)
    .bind(&pw_hash)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        r#"
        UPDATE app_settings
        SET hospital_name = $1, show_hospital_name_on_login = $2, updated_by = $3, updated_at = NOW()
        WHERE id = 1
        "#,
    )
    .bind(&hospital_name)
    .bind(req.show_hospital_name_on_login)
    .bind(admin_id)
    .execute(&mut *tx)
    .await?;

    if req.load_starter_data {
        seed_data::seed_starter_master_data(&mut tx).await?;
    }

    let raw_token = generate_session_token()?;
    let token_hash = hash_session_token(&raw_token);
    let expires_at = OffsetDateTime::now_utc() + Duration::hours(state.config.session_ttl_hours);

    sqlx::query(
        r#"
        INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        "#,
    )
    .bind(Uuid::new_v4())
    .bind(admin_id)
    .bind(&token_hash)
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let mut cache = state.hospital_name_cache.write().await;
    *cache = hospital_name;

    Ok(LoginResponse {
        token: raw_token,
        expires_at,
        user: user_row.to_summary(),
    })
}

pub fn hash_password(password: &str) -> Result<String, String> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| format!("Argon2 hashing failed: {e}"))
}

pub fn verify_password(password: &str, encoded_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(encoded_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn hash_session_token(raw_token: &str) -> String {
    let digest = Sha256::digest(raw_token.as_bytes());
    hex::encode(digest)
}

pub fn generate_session_token() -> Result<String, AppError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| AppError::internal("generate_session_token", e))?;
    Ok(hex::encode(bytes))
}

pub async fn login(
    pool: &PgPool,
    rate_limiter: &LoginRateLimiter,
    client_ip: &str,
    req: LoginRequest,
    session_ttl_hours: i64,
) -> AppResult<LoginResponse> {
    let username = req.username.trim().to_ascii_lowercase();
    if username.is_empty() || req.password.is_empty() {
        return Err(AppError::validation(
            "يرجى إدخال اسم المستخدم وكلمة المرور.",
        ));
    }

    let limiter_key = format!("{username}|{client_ip}");
    if let Err(retry_after) = rate_limiter.check_allowed(&limiter_key) {
        tracing::warn!(username = %username, client_ip = %client_ip, retry_after, "Login rate-limited");
        return Err(AppError::too_many_requests(retry_after));
    }

    let Some(user) = auth_repo::find_user_by_username(pool, &username).await? else {
        rate_limiter.record_failure(&limiter_key);
        return Err(AppError::invalid_credentials());
    };

    if !user.is_active {
        return Err(AppError::forbidden(
            "هذا الحساب معطّل. يرجى التواصل مع مسؤول النظام.",
        ));
    }

    let password_owned = req.password;
    let hash_owned = user.password_hash.clone();
    let matches =
        tokio::task::spawn_blocking(move || verify_password(&password_owned, &hash_owned))
            .await
            .map_err(|e| AppError::internal("verify_password_join", e))?;

    if !matches {
        rate_limiter.record_failure(&limiter_key);
        return Err(AppError::invalid_credentials());
    }

    rate_limiter.clear_key(&limiter_key);

    let raw_token = generate_session_token()?;
    let token_hash = hash_session_token(&raw_token);
    let expires_at = OffsetDateTime::now_utc() + Duration::hours(session_ttl_hours);

    auth_repo::create_session(pool, Uuid::new_v4(), user.id, &token_hash, expires_at).await?;

    Ok(LoginResponse {
        token: raw_token,
        expires_at,
        user: user.to_summary(),
    })
}

pub async fn logout(pool: &PgPool, raw_token: &str) -> AppResult<()> {
    let token_hash = hash_session_token(raw_token);
    auth_repo::delete_session_by_token_hash(pool, &token_hash).await?;
    Ok(())
}

pub async fn authenticate_token(pool: &PgPool, raw_token: &str) -> AppResult<UserSummary> {
    let token_hash = hash_session_token(raw_token);
    let user = auth_repo::find_active_user_by_token_hash(pool, &token_hash)
        .await?
        .ok_or_else(|| AppError::unauthorized("انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى."))?;
    Ok(user.to_summary())
}

pub async fn change_own_password(
    pool: &PgPool,
    user_id: Uuid,
    current_token: &str,
    session_ttl_hours: i64,
    req: ChangePasswordRequest,
) -> AppResult<UserSummary> {
    validate_password(&req.new_password).map_err(AppError::validation)?;

    if req.current_password == req.new_password {
        return Err(AppError::validation(
            "يجب أن تختلف كلمة المرور الجديدة عن كلمة المرور الحالية.",
        ));
    }

    let user = auth_repo::find_user_by_id(pool, user_id)
        .await?
        .ok_or_else(|| AppError::not_found("المستخدم غير موجود."))?;

    let current_pw = req.current_password;
    let stored_hash = user.password_hash.clone();
    let valid = tokio::task::spawn_blocking(move || verify_password(&current_pw, &stored_hash))
        .await
        .map_err(|e| AppError::internal("change_password_verify_join", e))?;

    if !valid {
        return Err(AppError::validation("كلمة المرور الحالية غير صحيحة."));
    }

    let new_pw = req.new_password;
    let new_hash = tokio::task::spawn_blocking(move || hash_password(&new_pw))
        .await
        .map_err(|e| AppError::internal("change_password_hash_join", e))?
        .map_err(|e| AppError::internal("change_password_hash", e))?;

    let mut tx = pool.begin().await?;
    auth_repo::update_password_tx(&mut tx, user_id, &new_hash, false).await?;

    // Atomically revoke all prior sessions and preserve only the caller's active session.
    let token_hash = hash_session_token(current_token);
    auth_repo::revoke_user_sessions_tx(&mut tx, user_id).await?;
    auth_repo::create_session_tx(
        &mut tx,
        Uuid::new_v4(),
        user_id,
        &token_hash,
        OffsetDateTime::now_utc() + Duration::hours(session_ttl_hours),
    )
    .await?;
    tx.commit().await?;

    let updated = auth_repo::find_user_by_id(pool, user_id)
        .await?
        .ok_or_else(|| AppError::not_found("المستخدم غير موجود."))?;
    Ok(updated.to_summary())
}

pub async fn list_users(pool: &PgPool) -> AppResult<Vec<UserSummary>> {
    let users = auth_repo::list_users(pool).await?;
    Ok(users.iter().map(auth_repo::UserRow::to_summary).collect())
}

pub async fn create_user(pool: &PgPool, req: CreateUserRequest) -> AppResult<UserSummary> {
    let username = validate_username(&req.username).map_err(AppError::validation)?;
    let full_name = normalize_required_text(&req.full_name, 120).map_err(AppError::validation)?;
    validate_password(&req.password).map_err(AppError::validation)?;

    if auth_repo::find_user_by_username(pool, &username)
        .await?
        .is_some()
    {
        return Err(AppError::conflict(
            ErrorCode::Conflict,
            "اسم المستخدم مستخدم بالفعل.",
        ));
    }

    let pw = req.password;
    let pw_hash = tokio::task::spawn_blocking(move || hash_password(&pw))
        .await
        .map_err(|e| AppError::internal("create_user_hash_join", e))?
        .map_err(|e| AppError::internal("create_user_hash", e))?;

    let user = auth_repo::insert_user(
        pool,
        Uuid::new_v4(),
        &username,
        &full_name,
        &pw_hash,
        req.role,
        true,
    )
    .await?;

    Ok(user.to_summary())
}

pub async fn update_user(
    pool: &PgPool,
    actor_id: Uuid,
    target_id: Uuid,
    req: UpdateUserRequest,
) -> AppResult<UserSummary> {
    let full_name = normalize_required_text(&req.full_name, 120).map_err(AppError::validation)?;

    if actor_id == target_id && !req.is_active {
        return Err(AppError::validation("لا يمكنك تعطيل حسابك الحالي."));
    }

    let new_password_hash = if let Some(raw_pw) = req.reset_password.filter(|s| !s.is_empty()) {
        validate_password(&raw_pw).map_err(AppError::validation)?;
        let hash = tokio::task::spawn_blocking(move || hash_password(&raw_pw))
            .await
            .map_err(|e| AppError::internal("reset_pw_join", e))?
            .map_err(|e| AppError::internal("reset_pw_hash", e))?;
        Some(hash)
    } else {
        None
    };

    let mut tx = pool.begin().await?;
    // Serialize admin-role / deactivation checks so concurrent updates cannot leave zero active admins.
    sqlx::query("SELECT pg_advisory_xact_lock(72819406)")
        .execute(&mut *tx)
        .await?;

    let existing = auth_repo::find_user_by_id_tx(&mut tx, target_id)
        .await?
        .ok_or_else(|| AppError::not_found("المستخدم غير موجود."))?;

    let was_active_admin = existing.role == UserRole::Admin.as_db_str() && existing.is_active;
    let will_be_active_admin = req.role == UserRole::Admin && req.is_active;
    if was_active_admin && !will_be_active_admin {
        let active_admins = auth_repo::count_active_admins_tx(&mut tx).await?;
        if active_admins <= 1 {
            return Err(AppError::validation(
                "يجب الإبقاء على حساب مسؤول نظام نشط واحد على الأقل.",
            ));
        }
    }

    let updated = auth_repo::update_user_tx(
        &mut tx,
        target_id,
        &full_name,
        req.role,
        req.is_active,
        new_password_hash.as_deref(),
    )
    .await?
    .ok_or_else(|| AppError::not_found("المستخدم غير موجود."))?;

    if !req.is_active || new_password_hash.is_some() {
        auth_repo::revoke_user_sessions_tx(&mut tx, target_id).await?;
    }

    tx.commit().await?;
    Ok(updated.to_summary())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_and_verifies_password_with_argon2() {
        let hash = hash_password("Hospital#2026!").unwrap();
        assert!(hash.starts_with("$argon2"));
        assert!(verify_password("Hospital#2026!", &hash));
        assert!(!verify_password("wrong-password", &hash));
    }

    #[test]
    fn session_token_hash_is_deterministic_hex_sha256() {
        let h1 = hash_session_token("abc123");
        let h2 = hash_session_token("abc123");
        assert_eq!(h1, h2);
        assert_eq!(h1.len(), 64);
        assert_ne!(h1, hash_session_token("abc124"));
    }

    #[test]
    fn generated_session_tokens_are_unique() {
        let t1 = generate_session_token().unwrap();
        let t2 = generate_session_token().unwrap();
        assert_eq!(t1.len(), 64);
        assert_ne!(t1, t2);
    }
}
