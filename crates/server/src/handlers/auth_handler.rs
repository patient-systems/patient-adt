use std::net::SocketAddr;

use axum::Json;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::StatusCode;
use patient_adt_shared::{
    ChangePasswordRequest, CreateUserRequest, FirstRunSetupRequest, LoginRequest, LoginResponse,
    UpdateUserRequest, UserSummary,
};
use uuid::Uuid;

use crate::error::AppResult;
use crate::middleware::{AdminUser, AuthUser};
use crate::services::auth_service;
use crate::state::AppState;

pub async fn first_run_setup(
    State(state): State<AppState>,
    Json(req): Json<FirstRunSetupRequest>,
) -> AppResult<(StatusCode, Json<LoginResponse>)> {
    let res = auth_service::initialize_first_run(&state, req).await?;
    Ok((StatusCode::CREATED, Json(res)))
}

pub async fn login(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Json(req): Json<LoginRequest>,
) -> AppResult<Json<LoginResponse>> {
    let client_ip = peer.ip().to_string();
    let res = auth_service::login(
        &state.pool,
        &state.login_rate_limiter,
        &client_ip,
        req,
        state.config.session_ttl_hours,
    )
    .await?;
    Ok(Json(res))
}

pub async fn logout(State(state): State<AppState>, auth: AuthUser) -> AppResult<StatusCode> {
    auth_service::logout(&state.pool, &auth.raw_token).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn me(auth: AuthUser) -> Json<UserSummary> {
    Json(auth.user)
}

pub async fn change_password(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<ChangePasswordRequest>,
) -> AppResult<Json<UserSummary>> {
    let updated = auth_service::change_own_password(
        &state.pool,
        auth.user.id,
        &auth.raw_token,
        state.config.session_ttl_hours,
        req,
    )
    .await?;
    Ok(Json(updated))
}

pub async fn list_users(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<Vec<UserSummary>>> {
    Ok(Json(auth_service::list_users(&state.pool).await?))
}

pub async fn create_user(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<CreateUserRequest>,
) -> AppResult<(StatusCode, Json<UserSummary>)> {
    let created = auth_service::create_user(&state.pool, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update_user(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateUserRequest>,
) -> AppResult<Json<UserSummary>> {
    let updated = auth_service::update_user(&state.pool, admin.user.id, id, req).await?;
    Ok(Json(updated))
}
