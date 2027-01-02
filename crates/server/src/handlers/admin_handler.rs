use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use patient_adt_shared::{
    API_PREFIX_V1, AppSettingsDto, BackupRunDto, ClientErrorLogRequest, ServerDiagnosticsDto,
    UpdateAppSettingsRequest,
};

use crate::backup;
use crate::discovery;
use crate::error::AppResult;
use crate::middleware::{AdminUser, AuthUser};
use crate::repositories::backup_repo;
use crate::services::settings_service;
use crate::state::AppState;

pub async fn get_settings(
    State(state): State<AppState>,
    auth: AuthUser,
) -> AppResult<Json<AppSettingsDto>> {
    auth.ensure_password_updated()?;
    Ok(Json(settings_service::get_settings(&state).await?))
}

pub async fn update_settings(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<UpdateAppSettingsRequest>,
) -> AppResult<Json<AppSettingsDto>> {
    Ok(Json(
        settings_service::update_settings(&state, admin.user.id, req).await?,
    ))
}

pub async fn diagnostics(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ServerDiagnosticsDto>> {
    let db_connected = match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
    {
        Ok(_) => true,
        Err(err) => {
            tracing::warn!(error = %err, "Diagnostics database probe failed");
            false
        }
    };

    let (pg_dump_path, pg_dump_available) = backup::backup_config_summary(&state.config);
    let recent_backups = if db_connected {
        match backup_repo::list_recent_backups(&state.pool, 15).await {
            Ok(rows) => rows,
            Err(err) => {
                tracing::warn!(error = %err, "Diagnostics failed to fetch recent backup runs");
                Vec::new()
            }
        }
    } else {
        Vec::new()
    };
    let latest_update_version = read_latest_update_version(&state.config.updates_dir);

    Ok(Json(ServerDiagnosticsDto {
        server_name: state.config.server_display_name.clone(),
        server_version: env!("CARGO_PKG_VERSION").to_string(),
        api_version: API_PREFIX_V1.to_string(),
        min_supported_client_version: state.config.min_supported_client_version.to_string(),
        bind_addr: state.config.bind_addr.to_string(),
        http_port: state.config.port,
        discovery_enabled: state.config.discovery_enabled,
        discovery_port: state.config.discovery_port,
        local_ips: discovery::detect_local_ipv4s(),
        db_connected,
        backup_enabled: state.config.backup_enabled,
        backup_dir: state.config.backup_dir.to_string_lossy().to_string(),
        backup_retention_days: state.config.backup_retention_days,
        backup_daily_hour_utc: state.config.backup_daily_hour_utc,
        pg_dump_path,
        pg_dump_available,
        updates_dir: state.config.updates_dir.to_string_lossy().to_string(),
        latest_update_version,
        recent_backups,
    }))
}

pub async fn trigger_backup(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
) -> AppResult<(StatusCode, Json<BackupRunDto>)> {
    let label = format!("manual:{}", admin.user.username);
    let run = backup::run_backup_now(&state, &label).await?;
    Ok((StatusCode::CREATED, Json(run)))
}

pub async fn log_client_error(Json(payload): Json<ClientErrorLogRequest>) -> StatusCode {
    let level = payload.level.trim().to_ascii_lowercase();
    let msg: String = payload.message.chars().take(1000).collect();
    let ctx: String = payload
        .context
        .unwrap_or_default()
        .chars()
        .take(500)
        .collect();
    let ver = payload
        .client_version
        .unwrap_or_else(|| "unknown".to_string());

    if level == "warn" {
        tracing::warn!(source = "client", client_version = %ver, context = %ctx, "{msg}");
    } else {
        tracing::error!(source = "client", client_version = %ver, context = %ctx, "{msg}");
    }
    StatusCode::NO_CONTENT
}

fn read_latest_update_version(updates_dir: &std::path::Path) -> Option<String> {
    let manifest_path = updates_dir.join("latest.json");
    let raw = match std::fs::read_to_string(&manifest_path) {
        Ok(content) => content,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return None,
        Err(err) => {
            tracing::warn!(path = %manifest_path.display(), error = %err, "Failed to read updates/latest.json");
            return None;
        }
    };
    let json: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(val) => val,
        Err(err) => {
            tracing::warn!(path = %manifest_path.display(), error = %err, "Invalid JSON in updates/latest.json");
            return None;
        }
    };
    json.get("version")
        .and_then(serde_json::Value::as_str)
        .map(ToOwned::to_owned)
}
