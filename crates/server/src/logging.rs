use std::path::Path;

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, fmt};

/// Initializes daily rotating structured JSON logs plus console logs (when not running headless).
/// Returns a `WorkerGuard` that must stay alive until server shutdown to flush buffered logs.
pub fn init_logging(logs_dir: &Path, with_stdout: bool) -> Result<WorkerGuard, String> {
    std::fs::create_dir_all(logs_dir).map_err(|e| {
        format!(
            "Failed to create logs directory '{}': {e}",
            logs_dir.display()
        )
    })?;

    let file_appender = rolling::daily(logs_dir, "patient-adt-server.log");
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
            .init();
    } else {
        tracing_subscriber::registry()
            .with(env_filter)
            .with(file_layer)
            .init();
    }

    Ok(guard)
}
