use axum::Json;
use axum::extract::State;
use patient_adt_shared::{API_PREFIX_V1, APP_DISPLAY_NAME_AR, APP_TECHNICAL_NAME, HealthResponse};
use time::OffsetDateTime;

use crate::repositories::{auth_repo, settings_repo};
use crate::state::AppState;

pub async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    let db_connected = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
        .is_ok();

    let setup_required = if db_connected {
        auth_repo::count_all_users(&state.pool)
            .await
            .map(|count| count == 0)
            .unwrap_or(false)
    } else {
        false
    };

    let (hospital_name, show_hospital_name_on_login) =
        match settings_repo::get_settings(&state.pool).await {
            Ok(s) => (s.hospital_name, s.show_hospital_name_on_login),
            Err(_) => (state.hospital_name_cache.read().await.clone(), true),
        };

    Json(HealthResponse {
        status: if db_connected { "ok" } else { "degraded" }.to_string(),
        service: APP_TECHNICAL_NAME.to_string(),
        display_name: APP_DISPLAY_NAME_AR.to_string(),
        server_name: state.config.server_display_name.clone(),
        server_version: env!("CARGO_PKG_VERSION").to_string(),
        api_version: API_PREFIX_V1.to_string(),
        min_supported_client_version: state.config.min_supported_client_version.to_string(),
        hospital_name,
        show_hospital_name_on_login,
        db_connected,
        setup_required,
        server_time_utc: OffsetDateTime::now_utc(),
    })
}
