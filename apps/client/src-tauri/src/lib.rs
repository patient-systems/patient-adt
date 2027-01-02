use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use patient_adt_shared::{
    APP_TECHNICAL_NAME, DEFAULT_DISCOVERY_PORT, DISCOVERY_MAGIC, DISCOVERY_PROBE_MESSAGE,
    DiscoveryBeacon, HealthResponse,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;
use tokio::net::UdpSocket;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling;
use url::Url;

struct LogGuard(#[allow(dead_code)] Mutex<Option<WorkerGuard>>);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedServerEndpoint {
    pub base_url: String,
    pub server_name: String,
    pub last_verified_ms: u64,
    pub manual: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveredServer {
    pub base_url: String,
    pub server_name: String,
    pub server_version: String,
    pub hospital_name: String,
    pub http_port: u16,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub current_version: String,
}

fn endpoint_config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to locate app config dir: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app config dir: {e}"))?;
    Ok(dir.join("server-endpoint.json"))
}

fn normalize_base_url(raw: &str) -> Result<String, String> {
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
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn get_cached_endpoint(app: AppHandle) -> Result<Option<CachedServerEndpoint>, String> {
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
fn save_endpoint(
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
fn clear_cached_endpoint(app: AppHandle) -> Result<(), String> {
    let path = endpoint_config_path(&app)?;
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| format!("تعذر حذف عنوان الخادم المحفوظ: {e}"))?;
    }
    Ok(())
}

/// Checks `GET /api/v1/health` on a candidate server URL and measures round-trip latency.
#[tauri::command]
async fn probe_server(base_url: String) -> Result<(HealthResponse, u64), String> {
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

/// Collects broadcast targets (global broadcast, loopback, and local /24 subnet broadcast)
/// so discovery succeeds even on multi-NIC / Hyper-V Windows machines.
fn discovery_probe_targets(port: u16) -> Vec<SocketAddr> {
    let mut targets = vec![
        SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), port),
        SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port),
    ];

    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0")
        && sock.connect("192.0.2.1:80").is_ok()
        && let Ok(SocketAddr::V4(local_addr)) = sock.local_addr()
    {
        let octets = local_addr.ip().octets();
        if !local_addr.ip().is_loopback() {
            let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
            let target = SocketAddr::new(IpAddr::V4(subnet_bcast), port);
            if !targets.contains(&target) {
                targets.push(target);
            }
        }
    }

    targets
}

fn parse_discovery_packet(
    bytes: &[u8],
    src: SocketAddr,
    started: Instant,
) -> Option<DiscoveredServer> {
    let beacon = serde_json::from_slice::<DiscoveryBeacon>(bytes).ok()?;
    if beacon.magic != DISCOVERY_MAGIC || beacon.service != APP_TECHNICAL_NAME {
        return None;
    }
    let ip = src.ip();
    Some(DiscoveredServer {
        base_url: format!("http://{ip}:{}", beacon.http_port),
        server_name: beacon.server_name,
        server_version: beacon.server_version,
        hospital_name: beacon.hospital_name,
        http_port: beacon.http_port,
        latency_ms: started.elapsed().as_millis() as u64,
    })
}

/// Zero-config LAN UDP discovery: sends broadcast probes on global/subnet/loopback
/// AND passively listens on the discovery port (when free) to catch periodic server beacons.
#[tauri::command]
async fn discover_server(
    discovery_port: Option<u16>,
    timeout_ms: Option<u64>,
) -> Result<Option<DiscoveredServer>, String> {
    let port = discovery_port.unwrap_or(DEFAULT_DISCOVERY_PORT);
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3200).clamp(800, 10000));

    let probe_socket = UdpSocket::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0))
        .await
        .map_err(|e| format!("تعذر فتح منفذ الاكتشاف المحلي: {e}"))?;
    probe_socket
        .set_broadcast(true)
        .map_err(|e| format!("تعذر تفعيل البث المحلي: {e}"))?;

    for target in discovery_probe_targets(port) {
        if let Err(err) = probe_socket
            .send_to(DISCOVERY_PROBE_MESSAGE.as_bytes(), target)
            .await
        {
            tracing::debug!(%target, error = %err, "Discovery UDP probe send failed");
        }
    }

    // Best-effort passive beacon listener in case replies to ephemeral ports are filtered.
    let beacon_socket = match UdpSocket::bind(SocketAddr::new(
        IpAddr::V4(Ipv4Addr::UNSPECIFIED),
        port,
    ))
    .await
    {
        Ok(sock) => Some(sock),
        Err(err) => {
            tracing::debug!(port, error = %err, "Passive UDP beacon port busy (expected when running on server PC)");
            None
        }
    };

    let started = Instant::now();
    let deadline = started + timeout;
    let mut probe_buf = [0u8; 1024];
    let mut beacon_buf = [0u8; 1024];

    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if let Some(ref b_sock) = beacon_socket {
            tokio::select! {
                _ = tokio::time::sleep(remaining) => break,
                res = probe_socket.recv_from(&mut probe_buf) => {
                    if let Ok((len, src)) = res
                        && let Some(found) = parse_discovery_packet(&probe_buf[..len], src, started)
                    {
                        return Ok(Some(found));
                    }
                }
                res = b_sock.recv_from(&mut beacon_buf) => {
                    if let Ok((len, src)) = res
                        && let Some(found) = parse_discovery_packet(&beacon_buf[..len], src, started)
                    {
                        return Ok(Some(found));
                    }
                }
            }
        } else {
            match tokio::time::timeout(remaining, probe_socket.recv_from(&mut probe_buf)).await {
                Ok(Ok((len, src))) => {
                    if let Some(found) = parse_discovery_packet(&probe_buf[..len], src, started) {
                        return Ok(Some(found));
                    }
                }
                Ok(Err(_)) | Err(_) => break,
            }
        }
    }

    Ok(None)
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
async fn check_for_update(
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
async fn download_and_install_update(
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

#[tauri::command]
fn log_client_error(level: String, message: String, context: Option<String>) {
    let ctx = context.unwrap_or_default();
    if level.eq_ignore_ascii_case("warn") {
        tracing::warn!(source = "webview", context = %ctx, "{message}");
    } else {
        tracing::error!(source = "webview", context = %ctx, "{message}");
    }
}

fn init_client_logging(app: &AppHandle) -> Option<WorkerGuard> {
    let log_dir = match app.path().app_log_dir() {
        Ok(dir) => dir,
        Err(err) => {
            eprintln!("patient-adt-client: failed to resolve log dir: {err}");
            return None;
        }
    };
    if let Err(err) = std::fs::create_dir_all(&log_dir) {
        eprintln!("patient-adt-client: failed to create log dir: {err}");
        return None;
    }

    // Prune client logs older than 14 days so disk space stays bounded.
    if let Ok(entries) = std::fs::read_dir(&log_dir) {
        let max_age = Duration::from_secs(14 * 86_400);
        let now = std::time::SystemTime::now();
        for entry in entries.filter_map(Result::ok) {
            if !entry
                .file_name()
                .to_string_lossy()
                .starts_with("patient-adt-client.log")
            {
                continue;
            }
            if let Ok(meta) = entry.metadata()
                && meta.is_file()
                && let Ok(modified) = meta.modified()
                && let Ok(age) = now.duration_since(modified)
                && age > max_age
            {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    let appender = rolling::daily(log_dir, "patient-adt-client.log");
    let (non_blocking, guard) = tracing_appender::non_blocking(appender);
    if let Err(err) = tracing_subscriber::fmt()
        .json()
        .with_ansi(false)
        .with_writer(non_blocking)
        .try_init()
    {
        eprintln!("patient-adt-client: failed to init logger: {err}");
    }
    Some(guard)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let guard = init_client_logging(app.handle());
            app.manage(LogGuard(Mutex::new(guard)));

            #[cfg(desktop)]
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            get_cached_endpoint,
            save_endpoint,
            clear_cached_endpoint,
            probe_server,
            discover_server,
            check_for_update,
            download_and_install_update,
            log_client_error,
        ])
        .run(tauri::generate_context!())
        .expect("error while running patient-adt client");
}
