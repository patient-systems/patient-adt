use std::time::Duration;

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;
use url::Url;

use crate::endpoint_store::normalize_base_url;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub current_version: String,
}

fn resolve_updater_url(
    server_base_url: &str,
    custom_endpoint: Option<&str>,
) -> Result<Url, String> {
    let endpoint_str = match custom_endpoint.map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => custom.to_string(),
        None => {
            let base = normalize_base_url(server_base_url)?;
            format!("{base}/updates/latest.json")
        }
    };
    Url::parse(&endpoint_str).map_err(|e| format!("رابط التحديثات غير صالح: {e}"))
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    server_base_url: String,
    custom_endpoint: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let endpoint_url = resolve_updater_url(&server_base_url, custom_endpoint.as_deref())?;

    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint_url])
        .map_err(|e| format!("تعذر إعداد مصدر التحديثات: {e}"))?
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("تعذر تهيئة نظام التحديث: {e}"))?;

    let current_version = env!("CARGO_PKG_VERSION").to_string();

    match updater
        .check()
        .await
        .map_err(|e| format!("تعذر التحقق من وجود تحديثات: {e}"))?
    {
        Some(update) => Ok(UpdateCheckResult {
            available: true,
            version: Some(update.version),
            notes: update.body,
            current_version,
        }),
        None => Ok(UpdateCheckResult {
            available: false,
            version: None,
            notes: None,
            current_version,
        }),
    }
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    server_base_url: String,
    custom_endpoint: Option<String>,
) -> Result<bool, String> {
    let endpoint_url = resolve_updater_url(&server_base_url, custom_endpoint.as_deref())?;

    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint_url])
        .map_err(|e| format!("تعذر إعداد مصدر التحديثات: {e}"))?
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("تعذر تهيئة نظام التحديث: {e}"))?;

    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("تعذر التحقق من التحديث: {e}"))?
    else {
        return Ok(false);
    };

    update
        .download_and_install(|_chunk, _total| {}, || {})
        .await
        .map_err(|e| format!("فشل تنزيل أو تثبيت التحديث: {e}"))?;

    Ok(true)
}
