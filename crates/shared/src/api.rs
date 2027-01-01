use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

pub const APP_DISPLAY_NAME_AR: &str = "دخول وخروج المرضى";
pub const APP_TECHNICAL_NAME: &str = "patient-adt";
pub const API_PREFIX_V1: &str = "/api/v1";

pub const HEADER_CLIENT_VERSION: &str = "x-client-version";
pub const HEADER_IDEMPOTENCY_KEY: &str = "idempotency-key";
pub const HEADER_UPGRADE_REQUIRED: &str = "x-upgrade-required";
pub const HEADER_UPDATE_AVAILABLE: &str = "x-update-available";
pub const HEADER_MIN_CLIENT_VERSION: &str = "x-min-client-version";
pub const HEADER_LATEST_SERVER_VERSION: &str = "x-server-version";

pub const DEFAULT_HTTP_PORT: u16 = 8080;
pub const DEFAULT_DISCOVERY_PORT: u16 = 47821;
pub const DISCOVERY_MAGIC: &str = "patient-adt:v1";
pub const DISCOVERY_PROBE_MESSAGE: &str = "patient-adt:discover:v1";

/// UDP broadcast beacon / probe response payload advertised by the central server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiscoveryBeacon {
    pub magic: String,
    pub service: String,
    pub server_name: String,
    pub http_port: u16,
    pub api_version: String,
    pub server_version: String,
    pub hospital_name: String,
}

/// Public health response from `GET /api/v1/health`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
    pub display_name: String,
    pub server_name: String,
    pub server_version: String,
    pub api_version: String,
    pub min_supported_client_version: String,
    pub hospital_name: String,
    pub show_hospital_name_on_login: bool,
    pub db_connected: bool,
    /// True when the database has zero user accounts and the first-run setup wizard should appear.
    #[serde(default)]
    pub setup_required: bool,
    #[serde(with = "time::serde::rfc3339")]
    pub server_time_utc: OffsetDateTime,
}
