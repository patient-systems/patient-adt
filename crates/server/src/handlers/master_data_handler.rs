use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use patient_adt_shared::{
    CodedMasterItem, MasterDataBundle, MasterDataKind, NamedMasterItem, UpsertCodedMasterRequest,
    UpsertNamedMasterRequest,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::AppResult;
use crate::middleware::{AdminUser, AuthUser};
use crate::services::master_data_service;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct BundleQuery {
    #[serde(default)]
    pub include_inactive: bool,
}

pub async fn get_bundle(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<BundleQuery>,
) -> AppResult<Json<MasterDataBundle>> {
    auth.ensure_password_updated()?;
    let include_inactive = query.include_inactive && auth.is_admin();
    Ok(Json(
        master_data_service::get_bundle(&state.pool, include_inactive).await?,
    ))
}

pub async fn create_department(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertCodedMasterRequest>,
) -> AppResult<(StatusCode, Json<CodedMasterItem>)> {
    let item =
        master_data_service::create_coded(&state.pool, MasterDataKind::Departments, req).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub async fn update_department(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpsertCodedMasterRequest>,
) -> AppResult<Json<CodedMasterItem>> {
    Ok(Json(
        master_data_service::update_coded(&state.pool, MasterDataKind::Departments, id, req)
            .await?,
    ))
}

pub async fn create_diagnosis(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertCodedMasterRequest>,
) -> AppResult<(StatusCode, Json<CodedMasterItem>)> {
    let item =
        master_data_service::create_coded(&state.pool, MasterDataKind::Diagnoses, req).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub async fn update_diagnosis(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpsertCodedMasterRequest>,
) -> AppResult<Json<CodedMasterItem>> {
    Ok(Json(
        master_data_service::update_coded(&state.pool, MasterDataKind::Diagnoses, id, req).await?,
    ))
}

pub async fn create_admission_type(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertNamedMasterRequest>,
) -> AppResult<(StatusCode, Json<NamedMasterItem>)> {
    let item =
        master_data_service::create_named(&state.pool, MasterDataKind::AdmissionTypes, req).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub async fn update_admission_type(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpsertNamedMasterRequest>,
) -> AppResult<Json<NamedMasterItem>> {
    Ok(Json(
        master_data_service::update_named(&state.pool, MasterDataKind::AdmissionTypes, id, req)
            .await?,
    ))
}

pub async fn create_address(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertNamedMasterRequest>,
) -> AppResult<(StatusCode, Json<NamedMasterItem>)> {
    let item =
        master_data_service::create_named(&state.pool, MasterDataKind::Addresses, req).await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub async fn quick_add_address(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<UpsertNamedMasterRequest>,
) -> AppResult<(StatusCode, Json<NamedMasterItem>)> {
    auth.ensure_password_updated()?;
    let (item, created) = master_data_service::quick_add_address(&state.pool, req).await?;
    let status = if created {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    Ok((status, Json(item)))
}

pub async fn update_address(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<Uuid>,
    Json(req): Json<UpsertNamedMasterRequest>,
) -> AppResult<Json<NamedMasterItem>> {
    Ok(Json(
        master_data_service::update_named(&state.pool, MasterDataKind::Addresses, id, req).await?,
    ))
}
