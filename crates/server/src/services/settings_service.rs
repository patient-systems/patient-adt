use patient_adt_shared::{AppSettingsDto, UpdateAppSettingsRequest, normalize_required_text};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::repositories::settings_repo;
use crate::state::AppState;

pub async fn get_settings(state: &AppState) -> AppResult<AppSettingsDto> {
    Ok(settings_repo::get_settings(&state.pool).await?)
}

pub async fn update_settings(
    state: &AppState,
    actor_id: Uuid,
    req: UpdateAppSettingsRequest,
) -> AppResult<AppSettingsDto> {
    let hospital_name =
        normalize_required_text(&req.hospital_name, 120).map_err(AppError::validation)?;

    let updated = settings_repo::update_settings(
        &state.pool,
        &hospital_name,
        req.show_hospital_name_on_login,
        req.default_print_mode,
        actor_id,
    )
    .await?;

    let mut cache = state.hospital_name_cache.write().await;
    *cache = updated.hospital_name.clone();

    Ok(updated)
}
