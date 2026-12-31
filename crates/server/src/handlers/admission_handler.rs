use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use patient_adt_shared::{
    AdmissionDto, AdmissionListQuery, CreateAdmissionRequest, DischargeAdmissionRequest,
    PaginatedAdmissionsResponse, SoftDeleteRequest, UpdateAdmissionRequest,
};
use uuid::Uuid;

use crate::error::AppResult;
use crate::middleware::{AdminUser, AuthUser, extract_idempotency_key};
use crate::services::admission_service;
use crate::state::AppState;

pub async fn list(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<AdmissionListQuery>,
) -> AppResult<Json<PaginatedAdmissionsResponse>> {
    auth.ensure_password_updated()?;
    let res = admission_service::list_admissions(&state.pool, query, auth.is_admin()).await?;
    Ok(Json(res))
}

pub async fn get_by_id(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<AdmissionDto>> {
    auth.ensure_password_updated()?;
    let res = admission_service::get_admission(&state.pool, id, auth.is_admin()).await?;
    Ok(Json(res))
}

pub async fn create(
    State(state): State<AppState>,
    auth: AuthUser,
    headers: HeaderMap,
    Json(req): Json<CreateAdmissionRequest>,
) -> AppResult<(StatusCode, Json<AdmissionDto>)> {
    auth.ensure_password_updated()?;
    let idempotency_key = extract_idempotency_key(&headers)?;
    let created =
        admission_service::create_admission(&state.pool, auth.user.id, idempotency_key, req)
            .await?;
    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateAdmissionRequest>,
) -> AppResult<Json<AdmissionDto>> {
    auth.ensure_password_updated()?;
    let updated = admission_service::update_admission(&state.pool, auth.user.id, id, req).await?;
    Ok(Json(updated))
}

pub async fn discharge(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
    Json(req): Json<DischargeAdmissionRequest>,
) -> AppResult<Json<AdmissionDto>> {
    auth.ensure_password_updated()?;
    let updated =
        admission_service::discharge_admission(&state.pool, auth.user.id, id, req).await?;
    Ok(Json(updated))
}

pub async fn soft_delete(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<SoftDeleteRequest>,
) -> AppResult<Json<AdmissionDto>> {
    let archived =
        admission_service::soft_delete_admission(&state.pool, admin.user.id, id, req).await?;
    Ok(Json(archived))
}

pub async fn restore(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<AdmissionDto>> {
    let restored = admission_service::restore_admission(&state.pool, admin.user.id, id).await?;
    Ok(Json(restored))
}
