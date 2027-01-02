use axum::Json;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::http::header::{CONTENT_LENGTH, CONTENT_TYPE, HOST, HeaderMap, HeaderValue};
use axum::response::{IntoResponse, Response};
use serde_json::Value;
use tokio_util::io::ReaderStream;

use crate::services::update_manifest_service::{is_safe_filename, rewrite_updater_manifest};
use crate::state::AppState;

/// Serves `GET /updates/latest.json` from `UPDATES_DIR`, dynamically rewriting bundle URLs
/// to point back to the server's own reachable origin derived from `Host` (or `UPDATES_PUBLIC_BASE_URL`).
pub async fn latest_manifest(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let manifest_path = state.config.updates_dir.join("latest.json");
    let Ok(raw) = tokio::fs::read_to_string(&manifest_path).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "no update manifest available" })),
        )
            .into_response();
    };

    let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
        tracing::error!(path = %manifest_path.display(), "Invalid JSON in updates/latest.json");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let base_url = match state.config.updates_public_base_url.as_deref() {
        Some(configured) => configured.to_string(),
        None => {
            let host = headers
                .get(HOST)
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|h| {
                    !h.is_empty()
                        && !h.contains(['/', '\\', '@', '?', '#'])
                        && !h.chars().any(char::is_whitespace)
                })
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("127.0.0.1:{}", state.config.port));
            format!("http://{host}")
        }
    };

    let rewritten = rewrite_updater_manifest(parsed, &base_url);
    (StatusCode::OK, Json(rewritten)).into_response()
}

/// Streams signed installer/update bundle files from `UPDATES_DIR` asynchronously
/// (constant low RAM usage regardless of installer size) with strict path traversal protection.
pub async fn download_bundle(
    State(state): State<AppState>,
    Path(filename): Path<String>,
) -> Response {
    if !is_safe_filename(&filename) {
        return StatusCode::BAD_REQUEST.into_response();
    }

    let file_path = state.config.updates_dir.join(&filename);
    let Ok(file) = tokio::fs::File::open(&file_path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(metadata) = file.metadata().await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !metadata.is_file() {
        return StatusCode::NOT_FOUND.into_response();
    }

    let content_type = if filename.ends_with(".zip") {
        "application/zip"
    } else if filename.ends_with(".msi") {
        "application/x-msi"
    } else if filename.ends_with(".exe") {
        "application/vnd.microsoft.portable-executable"
    } else if filename.ends_with(".json") {
        "application/json"
    } else {
        "application/octet-stream"
    };

    let stream = ReaderStream::with_capacity(file, 64 * 1024);
    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut()
        .insert(CONTENT_TYPE, HeaderValue::from_static(content_type));
    if let Ok(len_val) = HeaderValue::from_str(&metadata.len().to_string()) {
        resp.headers_mut().insert(CONTENT_LENGTH, len_val);
    }
    resp
}
