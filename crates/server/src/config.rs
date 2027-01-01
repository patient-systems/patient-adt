use std::net::IpAddr;
use std::path::PathBuf;

use patient_adt_shared::{DEFAULT_DISCOVERY_PORT, DEFAULT_HTTP_PORT};
use semver::Version;

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: IpAddr,
    pub port: u16,
    pub server_display_name: String,
    pub discovery_enabled: bool,
    pub discovery_port: u16,
    pub min_supported_client_version: Version,
    pub session_ttl_hours: i64,
    pub logs_dir: PathBuf,
    pub updates_dir: PathBuf,
    pub updates_public_base_url: Option<String>,
    pub backup_enabled: bool,
    pub backup_dir: PathBuf,
    pub backup_retention_days: u64,
    pub backup_daily_hour_utc: u8,
    pub pg_dump_path: Option<PathBuf>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        load_env_file();

        let database_url = std::env::var("DATABASE_URL")
            .map_err(|_| "DATABASE_URL is required (see .env.example)".to_string())?;

        let bind_addr = std::env::var("BIND_ADDR")
            .unwrap_or_else(|_| "0.0.0.0".to_string())
            .parse::<IpAddr>()
            .map_err(|e| format!("Invalid BIND_ADDR: {e}"))?;

        let port = parse_env_u16("PORT", DEFAULT_HTTP_PORT)?;
        let discovery_port = parse_env_u16("DISCOVERY_PORT", DEFAULT_DISCOVERY_PORT)?;
        let discovery_enabled = parse_env_bool("DISCOVERY_ENABLED", true);

        let server_display_name = std::env::var("SERVER_DISPLAY_NAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                hostname::get()
                    .ok()
                    .and_then(|h| h.into_string().ok())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "patient-adt-server".to_string())
            });

        let min_ver_raw = std::env::var("MIN_SUPPORTED_CLIENT_VERSION")
            .unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_string());
        let min_supported_client_version = Version::parse(min_ver_raw.trim())
            .map_err(|e| format!("Invalid MIN_SUPPORTED_CLIENT_VERSION '{min_ver_raw}': {e}"))?;

        let session_ttl_hours = std::env::var("SESSION_TTL_HOURS")
            .ok()
            .and_then(|v| v.parse::<i64>().ok())
            .filter(|&v| (1..=720).contains(&v))
            .unwrap_or(16);

        let logs_dir =
            PathBuf::from(std::env::var("LOGS_DIR").unwrap_or_else(|_| "./logs".to_string()));
        let updates_dir =
            PathBuf::from(std::env::var("UPDATES_DIR").unwrap_or_else(|_| "./updates".to_string()));
        let updates_public_base_url = std::env::var("UPDATES_PUBLIC_BASE_URL")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());

        let backup_enabled = parse_env_bool("BACKUP_ENABLED", true);
        let backup_dir =
            PathBuf::from(std::env::var("BACKUP_DIR").unwrap_or_else(|_| "./backups".to_string()));
        let backup_retention_days = std::env::var("BACKUP_RETENTION_DAYS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|&v| v >= 1)
            .unwrap_or(30);
        let backup_daily_hour_utc = std::env::var("BACKUP_DAILY_HOUR_UTC")
            .ok()
            .and_then(|v| v.parse::<u8>().ok())
            .filter(|&v| v <= 23)
            .unwrap_or(2);
        let pg_dump_path = std::env::var("PG_DUMP_PATH")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        Ok(Self {
            database_url,
            bind_addr,
            port,
            server_display_name,
            discovery_enabled,
            discovery_port,
            min_supported_client_version,
            session_ttl_hours,
            logs_dir,
            updates_dir,
            updates_public_base_url,
            backup_enabled,
            backup_dir,
            backup_retention_days,
            backup_daily_hour_utc,
            pg_dump_path,
        })
    }
}

fn load_env_file() {
    if let Ok(explicit) = std::env::var("PATIENT_ADT_ENV_FILE")
        && !explicit.trim().is_empty()
    {
        let _ = dotenvy::from_path(explicit.trim());
        return;
    }

    if dotenvy::dotenv().is_ok() {
        return;
    }

    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let beside_exe = dir.join(".env");
        if beside_exe.is_file() {
            let _ = dotenvy::from_path(beside_exe);
        } else {
            #[cfg(windows)]
            if let Ok(program_data) = std::env::var("ProgramData") {
                let data_env = PathBuf::from(program_data).join("patient-adt").join(".env");
                if data_env.is_file() {
                    let _ = dotenvy::from_path(data_env);
                }
            }
        }
    }
}

fn parse_env_u16(key: &str, default: u16) -> Result<u16, String> {
    match std::env::var(key) {
        Ok(v) if !v.trim().is_empty() => v
            .trim()
            .parse::<u16>()
            .map_err(|e| format!("Invalid {key}='{v}': {e}")),
        _ => Ok(default),
    }
}

fn parse_env_bool(key: &str, default: bool) -> bool {
    match std::env::var(key) {
        Ok(v) => matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ),
        Err(_) => default,
    }
}
