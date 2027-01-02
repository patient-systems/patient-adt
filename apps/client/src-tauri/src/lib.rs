mod client_logging;
mod endpoint_store;
mod lan_discovery;
mod updater;

use std::sync::Mutex;

use tauri::Manager;

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

pub fn run() {
    // Share the ring crypto provider already required by tauri-plugin-updater (avoids compiling aws-lc-sys/cmake too).
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let guard = client_logging::init_client_logging(app.handle());
            app.manage(client_logging::LogGuard(Mutex::new(guard)));

            #[cfg(desktop)]
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            endpoint_store::get_cached_endpoint,
            endpoint_store::save_endpoint,
            endpoint_store::clear_cached_endpoint,
            endpoint_store::probe_server,
            lan_discovery::discover_server,
            updater::check_for_update,
            updater::download_and_install_update,
            client_logging::log_client_error,
        ])
        .run(tauri::generate_context!())
        .expect("error while running patient-adt client");
}
