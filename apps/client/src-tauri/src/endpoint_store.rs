use std::path::PathBuf;
use std::time::{Duration, Instant};

use patient_adt_shared::{APP_TECHNICAL_NAME, HealthResponse};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use url::Url;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedServerEndpoint {
    pub base_url: String,
    pub server_name: String,
    pub last_verified_ms: u64,
    pub manual: bool,
}

fn endpoint_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to locate app config dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app config dir: {e}"))?;
    Ok(dir.join("server-endpoint.json"))
}

pub fn normalize_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("يرجى إدخال عنوان الخادم.".to_string());
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let parsed = Url::parse(&with_scheme).map_err(|_| "عنوان الخادم غير صالح.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err("عنوان الخادم يجب أن يبدأ بـ http:// أو https://".to_string());
    }
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

#[tauri::command]
pub fn get_cached_endpoint(app: AppHandle) -> Result<Option<CachedServerEndpoint>, String> {
    let path = endpoint_config_path(&app)?;
    if !path.is_file() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let parsed = match serde_json::from_str::<CachedServerEndpoint>(&raw) {
        Ok(entry) => Some(entry),
        Err(err) => {
            tracing::warn!(path = %path.display(), error = %err, "Ignoring corrupt cached server endpoint file");
            None
        }
    };
    Ok(parsed)
}

#[tauri::command]
pub fn save_endpoint(
    app: AppHandle,
    base_url: String,
    server_name: String,
    manual: bool,
) -> Result<CachedServerEndpoint, String> {
    let normalized = normalize_base_url(&base_url)?;
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let entry = CachedServerEndpoint {
        base_url: normalized,
        server_name,
        last_verified_ms: now_ms,
        manual,
    };

    let path = endpoint_config_path(&app)?;
    let json = serde_json::to_string_pretty(&entry).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(entry)
}

#[tauri::command]
pub fn clear_cached_endpoint(app: AppHandle) -> Result<(), String> {
    let path = endpoint_config_path(&app)?;
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| format!("تعذر حذف عنوان الخادم المحفوظ: {e}"))?;
    }
    Ok(())
}

/// Checks `GET /api/v1/health` on a candidate server URL and measures round-trip latency.
#[tauri::command]
pub async fn probe_server(base_url: String) -> Result<(HealthResponse, u64), String> {
    let normalized = normalize_base_url(&base_url)?;
    let url = format!("{normalized}/api/v1/health");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| e.to_string())?;

    let started = Instant::now();
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("تعذر الوصول إلى الخادم: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("استجاب الخادم بحالة غير متوقعة: {}", resp.status()));
    }

    let health = resp
        .json::<HealthResponse>()
        .await
        .map_err(|e| format!("استجابة الخادم غير متوافقة: {e}"))?;

    if health.service != APP_TECHNICAL_NAME {
        return Err("العنوان المحدد لا يشير إلى خادم دخول وخروج المرضى.".to_string());
    }

    let latency_ms = started.elapsed().as_millis() as u64;
    Ok((health, latency_ms))
}
