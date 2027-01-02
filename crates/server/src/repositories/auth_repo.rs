use patient_adt_shared::{UserRole, UserSummary};
use sqlx::{FromRow, PgPool, Postgres, Transaction};
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub username: String,
    pub full_name: String,
    pub password_hash: String,
    pub role: String,
    pub is_active: bool,
    pub must_change_password: bool,
    pub created_at: OffsetDateTime,
}

impl UserRow {
    pub fn to_summary(&self) -> UserSummary {
        UserSummary {
            id: self.id,
            username: self.username.clone(),
            full_name: self.full_name.clone(),
            role: UserRole::from_db_str(&self.role),
            is_active: self.is_active,
            must_change_password: self.must_change_password,
            created_at: self.created_at,
        }
    }
}

pub async fn find_user_by_username(
    pool: &PgPool,
    username: &str,
) -> Result<Option<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        FROM users
        WHERE LOWER(username) = LOWER($1)
        "#,
    )
    .bind(username)
    .fetch_optional(pool)
    .await
}

pub async fn find_user_by_id(pool: &PgPool, id: Uuid) -> Result<Option<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        FROM users
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn list_users(pool: &PgPool) -> Result<Vec<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        FROM users
        ORDER BY created_at ASC
        "#,
    )
    .fetch_all(pool)
    .await
}

pub async fn insert_user(
    pool: &PgPool,
    id: Uuid,
    username: &str,
    full_name: &str,
    password_hash: &str,
    role: UserRole,
    must_change_password: bool,
) -> Result<UserRow, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        r#"
        INSERT INTO users (id, username, full_name, password_hash, role, is_active, must_change_password)
        VALUES ($1, $2, $3, $4, $5, TRUE, $6)
        RETURNING id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        "#,
    )
    .bind(id)
    .bind(username)
    .bind(full_name)
    .bind(password_hash)
    .bind(role.as_db_str())
    .bind(must_change_password)
    .fetch_one(pool)
    .await
}

pub async fn update_user_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    full_name: &str,
    role: UserRole,
    is_active: bool,
    new_password_hash: Option<&str>,
) -> Result<Option<UserRow>, sqlx::Error> {
    let row = sqlx::query_as::<_, UserRow>(
        r#"
        UPDATE users
        SET
            full_name = $2,
            role = $3,
            is_active = $4,
            password_hash = COALESCE($5, password_hash),
            must_change_password = CASE WHEN $5 IS NOT NULL THEN TRUE ELSE must_change_password END,
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        "#,
    )
    .bind(id)
    .bind(full_name)
    .bind(role.as_db_str())
    .bind(is_active)
    .bind(new_password_hash)
    .fetch_optional(&mut **tx)
    .await?;

    Ok(row)
}

pub async fn update_password_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    new_password_hash: &str,
    must_change_password: bool,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        UPDATE users
        SET password_hash = $2, must_change_password = $3, updated_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(user_id)
    .bind(new_password_hash)
    .bind(must_change_password)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn create_session(
    pool: &PgPool,
    session_id: Uuid,
    user_id: Uuid,
    token_hash: &str,
    expires_at: OffsetDateTime,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        "#,
    )
    .bind(session_id)
    .bind(user_id)
    .bind(token_hash)
    .bind(expires_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn create_session_tx(
    tx: &mut Transaction<'_, Postgres>,
    session_id: Uuid,
    user_id: Uuid,
    token_hash: &str,
    expires_at: OffsetDateTime,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO user_sessions (id, user_id, token_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        "#,
    )
    .bind(session_id)
    .bind(user_id)
    .bind(token_hash)
    .bind(expires_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn find_active_user_by_token_hash(
    pool: &PgPool,
    token_hash: &str,
) -> Result<Option<UserRow>, sqlx::Error> {
    let user = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT u.id, u.username, u.full_name, u.password_hash, u.role, u.is_active, u.must_change_password, u.created_at
        FROM user_sessions s
        INNER JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.expires_at > NOW()
          AND u.is_active = TRUE
        "#,
    )
    .bind(token_hash)
    .fetch_optional(pool)
    .await?;

    if user.is_some()
        && let Err(err) =
            sqlx::query("UPDATE user_sessions SET last_used_at = NOW() WHERE token_hash = $1")
                .bind(token_hash)
                .execute(pool)
                .await
    {
        tracing::warn!(error = %err, "Failed to update session last_used_at timestamp");
    }

    Ok(user)
}

pub async fn delete_session_by_token_hash(
    pool: &PgPool,
    token_hash: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM user_sessions WHERE token_hash = $1")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn revoke_user_sessions_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM user_sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

pub async fn find_user_by_id_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
) -> Result<Option<UserRow>, sqlx::Error> {
    sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, username, full_name, password_hash, role, is_active, must_change_password, created_at
        FROM users
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn count_active_admins_tx(
    tx: &mut Transaction<'_, Postgres>,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = TRUE",
    )
    .fetch_one(&mut **tx)
    .await
}

pub async fn count_all_users(pool: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await
}

pub async fn delete_expired_sessions(pool: &PgPool) -> Result<u64, sqlx::Error> {
    let res = sqlx::query("DELETE FROM user_sessions WHERE expires_at <= NOW()")
        .execute(pool)
        .await?;
    Ok(res.rows_affected())
}
