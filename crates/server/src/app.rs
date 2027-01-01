use axum::Router;
use axum::http::Method;
use axum::middleware;
use axum::routing::{get, post, put};
use patient_adt_shared::{
    HEADER_CLIENT_VERSION, HEADER_IDEMPOTENCY_KEY, HEADER_LATEST_SERVER_VERSION,
    HEADER_MIN_CLIENT_VERSION, HEADER_UPDATE_AVAILABLE, HEADER_UPGRADE_REQUIRED,
};
use tower_http::cors::{Any, CorsLayer};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::trace::TraceLayer;

use crate::handlers::{
    admin_handler, admission_handler, auth_handler, health_handler, master_data_handler,
    patient_handler, update_handler,
};
use crate::middleware::client_version_guard;
use crate::state::AppState;

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            axum::http::header::CONTENT_TYPE,
            axum::http::header::AUTHORIZATION,
            axum::http::HeaderName::from_static(HEADER_CLIENT_VERSION),
            axum::http::HeaderName::from_static(HEADER_IDEMPOTENCY_KEY),
        ])
        .expose_headers([
            axum::http::HeaderName::from_static(HEADER_LATEST_SERVER_VERSION),
            axum::http::HeaderName::from_static(HEADER_MIN_CLIENT_VERSION),
            axum::http::HeaderName::from_static(HEADER_UPGRADE_REQUIRED),
            axum::http::HeaderName::from_static(HEADER_UPDATE_AVAILABLE),
        ]);

    let versioned_api = Router::new()
        // First-Run Setup (one-time only; permanently locked once an admin exists)
        .route("/setup/initialize", post(auth_handler::first_run_setup))
        // Auth & Users
        .route("/auth/login", post(auth_handler::login))
        .route("/auth/logout", post(auth_handler::logout))
        .route("/auth/me", get(auth_handler::me))
        .route("/auth/change-password", post(auth_handler::change_password))
        .route(
            "/admin/users",
            get(auth_handler::list_users).post(auth_handler::create_user),
        )
        .route("/admin/users/{id}", put(auth_handler::update_user))
        // Patients
        .route("/patients/search", get(patient_handler::search))
        .route(
            "/patients/check-national-id",
            get(patient_handler::check_national_id),
        )
        // Admissions
        .route(
            "/admissions",
            get(admission_handler::list).post(admission_handler::create),
        )
        .route(
            "/admissions/{id}",
            get(admission_handler::get_by_id)
                .put(admission_handler::update)
                .delete(admission_handler::soft_delete),
        )
        .route(
            "/admissions/{id}/discharge",
            post(admission_handler::discharge),
        )
        .route("/admissions/{id}/restore", post(admission_handler::restore))
        // Master Data
        .route("/master-data", get(master_data_handler::get_bundle))
        .route(
            "/master-data/addresses/quick",
            post(master_data_handler::quick_add_address),
        )
        .route(
            "/admin/master-data/departments",
            post(master_data_handler::create_department),
        )
        .route(
            "/admin/master-data/departments/{id}",
            put(master_data_handler::update_department),
        )
        .route(
            "/admin/master-data/diagnoses",
            post(master_data_handler::create_diagnosis),
        )
        .route(
            "/admin/master-data/diagnoses/{id}",
            put(master_data_handler::update_diagnosis),
        )
        .route(
            "/admin/master-data/admission-types",
            post(master_data_handler::create_admission_type),
        )
        .route(
            "/admin/master-data/admission-types/{id}",
            put(master_data_handler::update_admission_type),
        )
        .route(
            "/admin/master-data/addresses",
            post(master_data_handler::create_address),
        )
        .route(
            "/admin/master-data/addresses/{id}",
            put(master_data_handler::update_address),
        )
        // Settings, Diagnostics & Backups
        .route("/settings", get(admin_handler::get_settings))
        .route("/admin/settings", put(admin_handler::update_settings))
        .route("/admin/diagnostics", get(admin_handler::diagnostics))
        .route("/admin/backups/run", post(admin_handler::trigger_backup))
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            client_version_guard,
        ));

    let public_routes = Router::new()
        .route("/api/v1/health", get(health_handler::health))
        .route(
            "/api/v1/client-errors",
            post(admin_handler::log_client_error),
        )
        .route("/updates/latest.json", get(update_handler::latest_manifest))
        .route(
            "/updates/files/{filename}",
            get(update_handler::download_bundle),
        );

    public_routes
        .nest("/api/v1", versioned_api)
        .layer(RequestBodyLimitLayer::new(2 * 1024 * 1024))
        .layer(TraceLayer::new_for_http())
        .layer(cors)
        .with_state(state)
}
