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
        load_env_file()?;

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

        let session_ttl_hours = parse_env_i64_range("SESSION_TTL_HOURS", 16, 1, 720)?;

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
        let backup_retention_days = parse_env_u64_range("BACKUP_RETENTION_DAYS", 30, 1, 3650)?;
        let backup_daily_hour_utc = parse_env_u64_range("BACKUP_DAILY_HOUR_UTC", 2, 0, 23)? as u8;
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

fn load_env_file() -> Result<(), String> {
    if let Ok(explicit) = std::env::var("PATIENT_ADT_ENV_FILE")
        && !explicit.trim().is_empty()
    {
        let path = explicit.trim();
        dotenvy::from_path(path)
            .map_err(|e| format!("Failed to load PATIENT_ADT_ENV_FILE '{path}': {e}"))?;
        return Ok(());
    }

    if let Err(err) = dotenvy::dotenv()
        && !err.not_found()
    {
        return Err(format!("Failed to parse .env file: {err}"));
    }

    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let beside_exe = dir.join(".env");
        if beside_exe.is_file() {
            dotenvy::from_path(&beside_exe)
                .map_err(|e| format!("Failed to parse '{}': {e}", beside_exe.display()))?;
        } else {
            #[cfg(windows)]
            if let Ok(program_data) = std::env::var("ProgramData") {
                let data_env = PathBuf::from(program_data).join("patient-adt").join(".env");
                if data_env.is_file() {
                    dotenvy::from_path(&data_env)
                        .map_err(|e| format!("Failed to parse '{}': {e}", data_env.display()))?;
                }
            }
        }
    }

    Ok(())
}

fn parse_env_i64_range(key: &str, default: i64, min: i64, max: i64) -> Result<i64, String> {
    match std::env::var(key) {
        Ok(v) if !v.trim().is_empty() => {
            let parsed = v
                .trim()
                .parse::<i64>()
                .map_err(|e| format!("Invalid {key}='{v}': {e}"))?;
            if !(min..=max).contains(&parsed) {
                return Err(format!("Invalid {key}='{v}': expected {min}..={max}"));
            }
            Ok(parsed)
        }
        _ => Ok(default),
    }
}

fn parse_env_u64_range(key: &str, default: u64, min: u64, max: u64) -> Result<u64, String> {
    match std::env::var(key) {
        Ok(v) if !v.trim().is_empty() => {
            let parsed = v
                .trim()
                .parse::<u64>()
                .map_err(|e| format!("Invalid {key}='{v}': {e}"))?;
            if !(min..=max).contains(&parsed) {
                return Err(format!("Invalid {key}='{v}': expected {min}..={max}"));
            }
            Ok(parsed)
        }
        _ => Ok(default),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_numeric_env_ranges() {
        // Use unique key names to avoid cross-test env mutation interference.
        assert_eq!(
            parse_env_i64_range("PATIENT_ADT_TEST_UNSET_I64", 16, 1, 720),
            Ok(16)
        );
        assert_eq!(
            parse_env_u64_range("PATIENT_ADT_TEST_UNSET_U64", 30, 1, 3650),
            Ok(30)
        );
    }

    #[test]
    fn dotenvy_parses_single_quoted_windows_paths_with_spaces_and_backslashes() {
        let content = concat!(
            "DATABASE_URL='postgres://patient_adt:secret@127.0.0.1:5439/patient_adt'\n",
            "LOGS_DIR='C:\\ProgramData\\patient-adt\\logs'\n",
            "UPDATES_DIR='C:\\ProgramData\\patient-adt\\updates'\n",
            "BACKUP_DIR='C:\\ProgramData\\patient-adt\\backups'\n",
            "PG_DUMP_PATH='C:\\Program Files\\patient-adt-server\\pgsql\\bin\\pg_dump.exe'\n",
        );
        let parsed: Vec<(String, String)> = dotenvy::from_read_iter(content.as_bytes())
            .collect::<Result<Vec<_>, _>>()
            .expect("single-quoted Windows paths must parse cleanly");
        assert_eq!(
            parsed
                .iter()
                .find(|(k, _)| k == "PG_DUMP_PATH")
                .map(|(_, v)| v.as_str()),
            Some(r"C:\Program Files\patient-adt-server\pgsql\bin\pg_dump.exe")
        );
        assert_eq!(
            parsed
                .iter()
                .find(|(k, _)| k == "LOGS_DIR")
                .map(|(_, v)| v.as_str()),
            Some(r"C:\ProgramData\patient-adt\logs")
        );
    }
}
