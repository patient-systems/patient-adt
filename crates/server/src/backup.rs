use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime};

use patient_adt_shared::BackupRunDto;
use time::OffsetDateTime;
use time::macros::format_description;
use tokio::process::Command;
use tokio::sync::watch;
use url::Url;
use uuid::Uuid;

use crate::config::Config;
use crate::error::{AppError, AppResult};
use crate::repositories::backup_repo;
use crate::state::AppState;

const BACKUP_FILE_TIME_FMT: &[time::format_description::FormatItem<'static>] =
    format_description!("[year][month][day]_[hour][minute][second]Z");

/// Resolves the `pg_dump` executable path from explicit config, `PATH`, or common Windows install locations.
pub fn resolve_pg_dump(configured: Option<&Path>) -> Option<PathBuf> {
    if let Some(path) = configured {
        return path.is_file().then(|| path.to_path_buf());
    }

    let bin_name = if cfg!(windows) {
        "pg_dump.exe"
    } else {
        "pg_dump"
    };

    // Prefer the bundled private portable PostgreSQL shipped alongside the server executable.
    if let Ok(exe) = std::env::current_exe()
        && let Some(exe_dir) = exe.parent()
    {
        let bundled = exe_dir.join("pgsql").join("bin").join(bin_name);
        if bundled.is_file() {
            return Some(bundled);
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    #[cfg(windows)]
    {
        for base in [
            r"C:\Program Files\PostgreSQL",
            r"C:\Program Files (x86)\PostgreSQL",
        ] {
            let root = Path::new(base);
            if let Ok(entries) = std::fs::read_dir(root) {
                let mut versions: Vec<PathBuf> = entries
                    .filter_map(Result::ok)
                    .map(|e| e.path().join("bin").join("pg_dump.exe"))
                    .filter(|p| p.is_file())
                    .collect();
                versions.sort();
                if let Some(latest) = versions.pop() {
                    return Some(latest);
                }
            }
        }
    }

    None
}

/// Runs a single PostgreSQL custom-format backup via `pg_dump`, records history, and rotates old files.
pub async fn run_backup_now(state: &AppState, triggered_by: &str) -> AppResult<BackupRunDto> {
    let _guard = state.backup_lock.lock().await;

    let Some(pg_dump) = resolve_pg_dump(state.config.pg_dump_path.as_deref()) else {
        let msg = "لم يتم العثور على أداة pg_dump. يرجى ضبط متغير PG_DUMP_PATH على الخادم.";
        tracing::warn!("{msg}");
        return Err(AppError::backup_unavailable(msg));
    };

    std::fs::create_dir_all(&state.config.backup_dir)
        .map_err(|e| AppError::internal("create_backup_dir", e))?;

    let run_id = Uuid::new_v4();
    backup_repo::insert_running_backup(&state.pool, run_id, triggered_by).await?;

    let timestamp = OffsetDateTime::now_utc()
        .format(BACKUP_FILE_TIME_FMT)
        .unwrap_or_else(|_| run_id.simple().to_string());
    let file_path = state
        .config
        .backup_dir
        .join(format!("patient-adt_{timestamp}.dump"));

    match execute_pg_dump(&pg_dump, &state.config.database_url, &file_path).await {
        Ok(size_bytes) => {
            let path_str = file_path.to_string_lossy().to_string();
            backup_repo::mark_backup_succeeded(&state.pool, run_id, &path_str, size_bytes).await?;
            rotate_old_backups(&state.config.backup_dir, state.config.backup_retention_days);
            tracing::info!(file = %path_str, size_bytes, triggered_by, "Database backup completed");
        }
        Err(err_msg) => {
            if let Err(rm_err) = std::fs::remove_file(&file_path)
                && rm_err.kind() != std::io::ErrorKind::NotFound
            {
                tracing::warn!(file = %file_path.display(), error = %rm_err, "Failed to remove partial backup file");
            }
            if let Err(db_err) =
                backup_repo::mark_backup_failed(&state.pool, run_id, &err_msg).await
            {
                tracing::error!(backup_run_id = %run_id, error = %db_err, "Failed to record failed backup status in database");
            }
            tracing::error!(error = %err_msg, triggered_by, "Database backup failed");
            return Err(AppError::backup_failed(
                "فشل تنفيذ النسخ الاحتياطي لقاعدة البيانات. يرجى مراجعة سجلات الخادم.",
            ));
        }
    }

    backup_repo::list_recent_backups(&state.pool, 1)
        .await?
        .into_iter()
        .next()
        .ok_or_else(|| AppError::internal("read_backup_run", "missing inserted backup record"))
}

async fn execute_pg_dump(
    pg_dump: &Path,
    database_url: &str,
    output_file: &Path,
) -> Result<i64, String> {
    let parsed = Url::parse(database_url).map_err(|e| format!("Invalid DATABASE_URL: {e}"))?;
    let host = parsed
        .host_str()
        .unwrap_or("127.0.0.1")
        .trim_start_matches('[')
        .trim_end_matches(']');
    let port = parsed.port().unwrap_or(5432).to_string();
    let user = parsed.username();
    let db_name = parsed.path().trim_start_matches('/');
    if db_name.is_empty() {
        return Err("DATABASE_URL is missing database name".to_string());
    }

    let mut cmd = Command::new(pg_dump);
    cmd.arg("--format=custom")
        .arg("--no-owner")
        .arg("--no-privileges")
        .arg("--host")
        .arg(host)
        .arg("--port")
        .arg(port)
        .arg("--dbname")
        .arg(db_name)
        .arg("--file")
        .arg(output_file)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    if !user.is_empty() {
        cmd.arg("--username").arg(percent_decode(user));
    }
    // Pass password via environment variable so it is never exposed in process command line arguments.
    if let Some(password) = parsed.password() {
        cmd.env("PGPASSWORD", percent_decode(password));
    }

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn pg_dump: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "pg_dump exited with status {}: {}",
            output.status,
            stderr.trim()
        ));
    }

    let meta = std::fs::metadata(output_file)
        .map_err(|e| format!("Failed to read backup file metadata: {e}"))?;
    Ok(meta.len() as i64)
}

fn rotate_old_backups(backup_dir: &Path, retention_days: u64) {
    let max_age = Duration::from_secs(retention_days.saturating_mul(86_400));
    let now = SystemTime::now();

    let Ok(entries) = std::fs::read_dir(backup_dir) else {
        return;
    };

    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("dump") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified)
            && age > max_age
        {
            if let Err(err) = std::fs::remove_file(&path) {
                tracing::warn!(file = %path.display(), error = %err, "Failed to rotate old backup file");
            } else {
                tracing::info!(file = %path.display(), "Rotated expired backup file");
            }
        }
    }
}

/// Daily scheduled backup task running at `config.backup_daily_hour_utc` UTC.
pub async fn run_backup_scheduler(state: AppState, mut shutdown_rx: watch::Receiver<bool>) {
    if !state.config.backup_enabled {
        tracing::info!("Automated daily backups disabled by configuration");
        return;
    }

    let mut last_backup_date: Option<time::Date> = None;
    let mut ticker = tokio::time::interval(Duration::from_secs(60));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || *shutdown_rx.borrow() {
                    tracing::info!("Backup scheduler shutting down");
                    break;
                }
            }
            _ = ticker.tick() => {
                let now = OffsetDateTime::now_utc();
                if now.hour() == state.config.backup_daily_hour_utc
                    && last_backup_date != Some(now.date())
                {
                    last_backup_date = Some(now.date());
                    if let Err(err) = run_backup_now(&state, "scheduled").await {
                        tracing::error!(error = %err.into_debug_message(), "Scheduled daily backup did not succeed");
                    }
                }
            }
        }
    }
}

trait ErrorDebugExt {
    fn into_debug_message(self) -> String;
}

impl ErrorDebugExt for AppError {
    fn into_debug_message(self) -> String {
        format!("{self:?}")
    }
}

pub fn backup_config_summary(config: &Config) -> (Option<String>, bool) {
    let resolved = resolve_pg_dump(config.pg_dump_path.as_deref());
    let available = resolved.is_some();
    (resolved.map(|p| p.to_string_lossy().to_string()), available)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
