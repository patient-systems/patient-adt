use axum::extract::{FromRequestParts, Request, State};
use axum::http::header::{AUTHORIZATION, HeaderValue};
use axum::http::request::Parts;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use patient_adt_shared::{
    HEADER_CLIENT_VERSION, HEADER_IDEMPOTENCY_KEY, HEADER_LATEST_SERVER_VERSION,
    HEADER_MIN_CLIENT_VERSION, HEADER_UPDATE_AVAILABLE, HEADER_UPGRADE_REQUIRED, UserRole,
    UserSummary,
};
use semver::Version;
use uuid::Uuid;

use crate::error::AppError;
use crate::services::auth_service;
use crate::services::version_service::{ClientVersionStatus, evaluate_client_version};
use crate::state::AppState;

/// Authenticated user extracted from `Authorization: Bearer <token>`.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user: UserSummary,
    pub raw_token: String,
}

impl AuthUser {
    pub fn is_admin(&self) -> bool {
        self.user.role == UserRole::Admin
    }

    pub fn ensure_password_updated(&self) -> Result<(), AppError> {
        if self.user.must_change_password {
            return Err(AppError::password_change_required());
        }
        Ok(())
    }
}

/// Authenticated administrator user.
#[derive(Debug, Clone)]
pub struct AdminUser(pub AuthUser);

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::unauthorized("يرجى تسجيل الدخول أولاً."))?;

        let token = header
            .strip_prefix("Bearer ")
            .or_else(|| header.strip_prefix("bearer "))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::unauthorized("صيغة رمز الجلسة غير صالحة."))?;

        let user = auth_service::authenticate_token(&state.pool, token).await?;
        Ok(Self {
            user,
            raw_token: token.to_string(),
        })
    }
}

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth = AuthUser::from_request_parts(parts, state).await?;
        auth.ensure_password_updated()?;
        if !auth.is_admin() {
            return Err(AppError::forbidden("هذه العملية متاحة لمسؤولي النظام فقط."));
        }
        Ok(Self(auth))
    }
}

/// Extracts and validates the UUID `Idempotency-Key` header for mutating save requests.
pub fn extract_idempotency_key(headers: &axum::http::HeaderMap) -> Result<Uuid, AppError> {
    let raw = headers
        .get(HEADER_IDEMPOTENCY_KEY)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::validation("مفتاح منع التكرار (Idempotency-Key) مفقود في الطلب.")
        })?;

    Uuid::parse_str(raw)
        .map_err(|_| AppError::validation("صيغة مفتاح منع التكرار (Idempotency-Key) غير صالحة."))
}

/// Enforces `MIN_SUPPORTED_CLIENT_VERSION` on protected `/api/v1/*` routes
/// and attaches advisory version headers so older-but-supported clients prompt to update.
pub async fn client_version_guard(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let server_version =
        Version::parse(env!("CARGO_PKG_VERSION")).unwrap_or_else(|_| Version::new(0, 1, 0));
    let min_version = &state.config.min_supported_client_version;

    let raw_client_ver = request
        .headers()
        .get(HEADER_CLIENT_VERSION)
        .and_then(|v| v.to_str().ok());

    let (status, display_ver) =
        evaluate_client_version(raw_client_ver, min_version, &server_version);

    if status == ClientVersionStatus::UpgradeRequired {
        let mut resp =
            AppError::upgrade_required(&display_ver, &min_version.to_string()).into_response();
        attach_version_headers(resp.headers_mut(), &server_version, min_version, true, true);
        return resp;
    }

    let mut resp = next.run(request).await;
    let update_available = status == ClientVersionStatus::UpdateRecommended;
    attach_version_headers(
        resp.headers_mut(),
        &server_version,
        min_version,
        false,
        update_available,
    );
    resp
}

fn attach_version_headers(
    headers: &mut axum::http::HeaderMap,
    server_version: &Version,
    min_version: &Version,
    upgrade_required: bool,
    update_available: bool,
) {
    if let Ok(v) = HeaderValue::from_str(&server_version.to_string()) {
        headers.insert(HEADER_LATEST_SERVER_VERSION, v);
    }
    if let Ok(v) = HeaderValue::from_str(&min_version.to_string()) {
        headers.insert(HEADER_MIN_CLIENT_VERSION, v);
    }
    headers.insert(
        HEADER_UPGRADE_REQUIRED,
        HeaderValue::from_static(if upgrade_required { "true" } else { "false" }),
    );
    headers.insert(
        HEADER_UPDATE_AVAILABLE,
        HeaderValue::from_static(if update_available { "true" } else { "false" }),
    );
}
