use tokio::sync::watch;

/// Service identifier registered with Windows Service Control Manager (SCM).
#[allow(dead_code)]
pub const WINDOWS_SERVICE_NAME: &str = "patient-adt-server";

#[cfg(not(windows))]
pub fn maybe_run_windows_service<F>(is_service_mode: bool, _runner: F) -> Result<bool, String>
where
    F: FnOnce(watch::Receiver<bool>) -> Result<(), String> + Send + 'static,
{
    if is_service_mode {
        tracing::warn!("--service flag is Windows-only; running as console process instead");
    }
    Ok(false)
}

#[cfg(windows)]
pub fn maybe_run_windows_service<F>(is_service_mode: bool, runner: F) -> Result<bool, String>
where
    F: FnOnce(watch::Receiver<bool>) -> Result<(), String> + Send + 'static,
{
    if !is_service_mode {
        return Ok(false);
    }
    win_impl::start(runner)?;
    Ok(true)
}

/// Waits for Ctrl+C (and SIGTERM on Unix) for graceful shutdown in console mode.
pub async fn wait_for_console_shutdown() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[cfg(windows)]
mod win_impl {
    use std::ffi::OsString;
    use std::sync::Mutex;
    use std::time::Duration;

    use tokio::sync::watch;
    use windows_service::service::{
        ServiceControl, ServiceControlAccept, ServiceExitCode, ServiceState, ServiceStatus,
        ServiceType,
    };
    use windows_service::service_control_handler::{self, ServiceControlHandlerResult};
    use windows_service::{define_windows_service, service_dispatcher};

    use super::WINDOWS_SERVICE_NAME;

    type BoxedRunner =
        Box<dyn FnOnce(watch::Receiver<bool>) -> Result<(), String> + Send + 'static>;
    static PENDING_RUNNER: Mutex<Option<BoxedRunner>> = Mutex::new(None);

    define_windows_service!(ffi_service_main, service_main);

    pub fn start<F>(runner: F) -> Result<(), String>
    where
        F: FnOnce(watch::Receiver<bool>) -> Result<(), String> + Send + 'static,
    {
        if let Ok(mut slot) = PENDING_RUNNER.lock() {
            *slot = Some(Box::new(runner));
        }
        service_dispatcher::start(WINDOWS_SERVICE_NAME, ffi_service_main)
            .map_err(|e| format!("Failed to start Windows service dispatcher: {e}"))
    }

    fn service_main(_arguments: Vec<OsString>) {
        if let Err(err) = run_service() {
            tracing::error!(error = %err, "patient-adt-server Windows service exited with error");
            eprintln!("patient-adt-server Windows service exited with error: {err}");
        }
    }

    fn run_service() -> Result<(), String> {
        let (shutdown_tx, shutdown_rx) = watch::channel(false);

        let status_handle =
            service_control_handler::register(WINDOWS_SERVICE_NAME, move |control_event| {
                match control_event {
                    ServiceControl::Stop | ServiceControl::Shutdown => {
                        let _ = shutdown_tx.send(true);
                        ServiceControlHandlerResult::NoError
                    }
                    ServiceControl::Interrogate => ServiceControlHandlerResult::NoError,
                    _ => ServiceControlHandlerResult::NotImplemented,
                }
            })
            .map_err(|e| format!("Failed to register service control handler: {e}"))?;

        status_handle
            .set_service_status(ServiceStatus {
                service_type: ServiceType::OWN_PROCESS,
                current_state: ServiceState::Running,
                controls_accepted: ServiceControlAccept::STOP | ServiceControlAccept::SHUTDOWN,
                exit_code: ServiceExitCode::Win32(0),
                checkpoint: 0,
                wait_hint: Duration::from_secs(10),
                process_id: None,
            })
            .map_err(|e| format!("Failed to set Running status: {e}"))?;

        let runner = PENDING_RUNNER.lock().ok().and_then(|mut slot| slot.take());

        let result = match runner {
            Some(f) => f(shutdown_rx),
            None => Err("Windows service runner was not initialized".to_string()),
        };

        let exit_code = if result.is_ok() {
            ServiceExitCode::Win32(0)
        } else {
            ServiceExitCode::Win32(1)
        };

        if let Err(err) = status_handle.set_service_status(ServiceStatus {
            service_type: ServiceType::OWN_PROCESS,
            current_state: ServiceState::Stopped,
            controls_accepted: ServiceControlAccept::empty(),
            exit_code,
            checkpoint: 0,
            wait_hint: Duration::default(),
            process_id: None,
        }) {
            tracing::warn!(error = %err, "Failed to report Stopped status to Windows SCM");
        }

        result
    }
}
