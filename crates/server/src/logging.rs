use std::path::Path;
use std::time::{Duration, SystemTime};

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, fmt};

const LOG_RETENTION_DAYS: u64 = 30;
const LOG_FILE_PREFIX: &str = "patient-adt-server.log";

/// Initializes daily rotating structured JSON logs plus console logs (when not running headless),
/// pruning log files older than `LOG_RETENTION_DAYS` on startup so disk space stays bounded.
/// Returns a `WorkerGuard` that must stay alive until server shutdown to flush buffered logs.
pub fn init_logging(logs_dir: &Path, with_stdout: bool) -> Result<WorkerGuard, String> {
    std::fs::create_dir_all(logs_dir).map_err(|e| {
        format!(
            "Failed to create logs directory '{}': {e}",
            logs_dir.display()
        )
    })?;

    prune_old_logs(logs_dir, LOG_FILE_PREFIX, LOG_RETENTION_DAYS);

    let file_appender = rolling::daily(logs_dir, LOG_FILE_PREFIX);
    let (non_blocking, guard) = tracing_appender::non_blocking(file_appender);

    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("patient_adt_server=info,tower_http=info"));

    let file_layer = fmt::layer()
        .json()
        .with_ansi(false)
        .with_writer(non_blocking);

    if with_stdout {
        let stdout_layer = fmt::layer().compact().with_target(false);
        tracing_subscriber::registry()
            .with(env_filter)
            .with(file_layer)
            .with(stdout_layer)
            .try_init()
            .map_err(|e| format!("Failed to initialize logging subscriber: {e}"))?;
    } else {
        tracing_subscriber::registry()
            .with(env_filter)
            .with(file_layer)
            .try_init()
            .map_err(|e| format!("Failed to initialize logging subscriber: {e}"))?;
    }

    Ok(guard)
}

fn prune_old_logs(logs_dir: &Path, prefix: &str, retention_days: u64) {
    let max_age = Duration::from_secs(retention_days.saturating_mul(86_400));
    let now = SystemTime::now();
    let Ok(entries) = std::fs::read_dir(logs_dir) else {
        return;
    };

    for entry in entries.filter_map(Result::ok) {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with(prefix) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified)
            && age > max_age
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}
