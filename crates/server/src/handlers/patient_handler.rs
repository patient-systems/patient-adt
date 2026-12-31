use axum::Json;
use axum::extract::{Query, State};
use patient_adt_shared::{DuplicateCheckResponse, PatientDto};
use serde::Deserialize;

use crate::error::AppResult;
use crate::middleware::AuthUser;
use crate::services::patient_service;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct NationalIdQuery {
    pub national_id: String,
}

pub async fn search(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<SearchQuery>,
) -> AppResult<Json<Vec<PatientDto>>> {
    auth.ensure_password_updated()?;
    let results =
        patient_service::search_patients(&state.pool, query.q.as_deref().unwrap_or("")).await?;
    Ok(Json(results))
}

pub async fn check_national_id(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<NationalIdQuery>,
) -> AppResult<Json<DuplicateCheckResponse>> {
    auth.ensure_password_updated()?;
    let result =
        patient_service::check_duplicate_national_id(&state.pool, &query.national_id).await?;
    Ok(Json(result))
}
