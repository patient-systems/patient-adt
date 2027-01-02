use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling;

pub struct LogGuard(#[allow(dead_code)] pub Mutex<Option<WorkerGuard>>);

#[tauri::command]
pub fn log_client_error(level: String, message: String, context: Option<String>) {
    let ctx = context.unwrap_or_default();
    if level.eq_ignore_ascii_case("warn") {
        tracing::warn!(source = "webview", context = %ctx, "{message}");
    } else {
        tracing::error!(source = "webview", context = %ctx, "{message}");
    }
}

pub fn init_client_logging(app: &AppHandle) -> Option<WorkerGuard> {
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
