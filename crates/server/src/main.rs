mod app;
mod backup;
mod config;
mod discovery;
mod error;
mod handlers;
mod housekeeping;
mod logging;
mod middleware;
mod rate_limit;
mod repositories;
mod seed_data;
mod service;
mod services;
mod state;

use std::net::SocketAddr;
use std::time::Duration;

use sqlx::postgres::PgPoolOptions;
use tokio::sync::watch;

use crate::config::Config;
use crate::repositories::{backup_repo, settings_repo};
use crate::state::AppState;

fn write_startup_error_log(err: &str) {
    use std::io::Write;

    let candidate_dirs: Vec<std::path::PathBuf> = [
        std::env::var_os("LOGS_DIR").map(std::path::PathBuf::from),
        #[cfg(windows)]
        std::env::var_os("ProgramData")
            .map(|p| std::path::PathBuf::from(p).join("patient-adt").join("logs")),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("logs"))),
    ]
    .into_iter()
    .flatten()
    .collect();

    let ts = time::OffsetDateTime::now_utc();
    for dir in candidate_dirs {
        if std::fs::create_dir_all(&dir).is_err() {
            continue;
        }
        let log_path = dir.join("startup-error.log");
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_path)
        {
            let _ = writeln!(file, "[{ts}] {err}");
            return;
        }
    }
}

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let is_service_mode = args.iter().any(|a| a == "--service");

    let config = match Config::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            write_startup_error_log(&err);
            return Err(err);
        }
    };
    let _log_guard = match logging::init_logging(&config.logs_dir, !is_service_mode) {
        Ok(guard) => guard,
        Err(err) => {
            write_startup_error_log(&err);
            return Err(err);
        }
    };

    let config_for_service = config.clone();
    if service::maybe_run_windows_service(is_service_mode, move |shutdown_rx| {
        run_tokio_server(config_for_service, shutdown_rx)
    })? {
        return Ok(());
    }

    let (shutdown_tx, shutdown_rx) = watch::channel(false);

    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("Failed to build Tokio runtime: {e}"))?;

    rt.block_on(async move {
        let signal_tx = shutdown_tx.clone();
        tokio::spawn(async move {
            service::wait_for_console_shutdown().await;
            tracing::info!(
                "Shutdown signal received; draining in-flight requests and DB connections"
            );
            let _ = signal_tx.send(true);
        });

        run_server_async(config, shutdown_rx).await
    })
}

#[allow(dead_code)]
fn run_tokio_server(config: Config, shutdown_rx: watch::Receiver<bool>) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("Failed to build Tokio runtime: {e}"))?;

    rt.block_on(run_server_async(config, shutdown_rx))
}

async fn run_server_async(
    config: Config,
    mut shutdown_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        server_name = %config.server_display_name,
        bind = %config.bind_addr,
        port = config.port,
        "Starting patient-adt-server"
    );

    let pool = PgPoolOptions::new()
        .min_connections(2)
        .max_connections(20)
        .acquire_timeout(Duration::from_secs(10))
        .after_connect(|conn, _meta| {
            Box::pin(async move {
                // Enforce UTC timezone for every session.
                sqlx::query("SET TIME ZONE 'UTC'").execute(conn).await?;
                Ok(())
            })
        })
        .connect(&config.database_url)
        .await
        .map_err(|e| format!("Failed to connect to PostgreSQL: {e}"))?;

    // Run embedded migrations on startup so upgrades preserve existing data.
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .map_err(|e| format!("Failed to run database migrations: {e}"))?;
    tracing::info!("Database migrations are up to date");

    // Purge expired sessions/idempotency keys and mark any interrupted backups on boot.
    housekeeping::run_housekeeping_once(&pool).await;
    match backup_repo::mark_stale_running_backups_failed(&pool).await {
        Ok(fixed) if fixed > 0 => tracing::warn!(fixed, "Marked interrupted backup runs as failed"),
        Ok(_) => {}
        Err(err) => {
            tracing::warn!(error = %err, "Failed to reset interrupted backup runs on startup")
        }
    }

    let initial_hospital_name = match settings_repo::get_settings(&pool).await {
        Ok(s) => s.hospital_name,
        Err(err) => {
            tracing::warn!(error = %err, "Failed to read initial hospital name; using fallback");
            "المستشفى العام".to_string()
        }
    };

    let state = AppState::new(pool.clone(), config.clone(), initial_hospital_name);

    // Spawn background UDP LAN discovery, daily pg_dump backup scheduler, and DB housekeeping.
    let discovery_handle = tokio::spawn(discovery::run_discovery_loop(
        state.clone(),
        shutdown_rx.clone(),
    ));
    let backup_handle = tokio::spawn(backup::run_backup_scheduler(
        state.clone(),
        shutdown_rx.clone(),
    ));
    let housekeeping_handle = tokio::spawn(housekeeping::run_housekeeping_loop(
        pool.clone(),
        shutdown_rx.clone(),
    ));

    let addr = SocketAddr::new(config.bind_addr, config.port);
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind HTTP listener on {addr}: {e}"))?;

    tracing::info!(%addr, "HTTP API listening");

    let router = app::build_router(state).into_make_service_with_connect_info::<SocketAddr>();
    let serve_res = axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            while !*shutdown_rx.borrow() {
                if shutdown_rx.changed().await.is_err() {
                    break;
                }
            }
        })
        .await
        .map_err(|e| format!("HTTP server error: {e}"));

    let _ = discovery_handle.await;
    let _ = backup_handle.await;
    let _ = housekeeping_handle.await;

    // Drain and close PostgreSQL pool cleanly.
    pool.close().await;
    tracing::info!("patient-adt-server stopped cleanly");

    serve_res
}
