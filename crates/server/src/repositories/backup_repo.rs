use patient_adt_shared::BackupRunDto;
use sqlx::{FromRow, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
struct BackupRunRow {
    id: Uuid,
    status: String,
    file_path: Option<String>,
    file_size_bytes: Option<i64>,
    error_message: Option<String>,
    triggered_by: String,
    started_at: OffsetDateTime,
    finished_at: Option<OffsetDateTime>,
}

impl From<BackupRunRow> for BackupRunDto {
    fn from(r: BackupRunRow) -> Self {
        Self {
            id: r.id,
            status: r.status,
            file_path: r.file_path,
            file_size_bytes: r.file_size_bytes,
            error_message: r.error_message,
            triggered_by: r.triggered_by,
            started_at: r.started_at,
            finished_at: r.finished_at,
        }
    }
}

pub async fn insert_running_backup(
    pool: &PgPool,
    id: Uuid,
    triggered_by: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO backup_runs (id, status, triggered_by, started_at)
        VALUES ($1, 'running', $2, NOW())
        "#,
    )
    .bind(id)
    .bind(triggered_by)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn mark_backup_succeeded(
    pool: &PgPool,
    id: Uuid,
    file_path: &str,
    file_size_bytes: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        UPDATE backup_runs
        SET status = 'succeeded', file_path = $2, file_size_bytes = $3, finished_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(file_path)
    .bind(file_size_bytes)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn mark_backup_failed(
    pool: &PgPool,
    id: Uuid,
    error_message: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        UPDATE backup_runs
        SET status = 'failed', error_message = $2, finished_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(error_message)
    .execute(pool)
    .await?;
    Ok(())
}

/// Marks any backup rows left stuck in `'running'` after an unexpected crash/restart as `'failed'`.
pub async fn mark_stale_running_backups_failed(pool: &PgPool) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        r#"
        UPDATE backup_runs
        SET status = 'failed',
            error_message = 'توقف النسخ الاحتياطي بسبب إعادة تشغيل الخادم.',
            finished_at = NOW()
        WHERE status = 'running'
        "#,
    )
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

pub async fn list_recent_backups(
    pool: &PgPool,
    limit: i64,
) -> Result<Vec<BackupRunDto>, sqlx::Error> {
    let rows = sqlx::query_as::<_, BackupRunRow>(
        r#"
        SELECT id, status, file_path, file_size_bytes, error_message, triggered_by, started_at, finished_at
        FROM backup_runs
        ORDER BY started_at DESC
        LIMIT $1
        "#,
    )
    .bind(limit.clamp(1, 50))
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(Into::into).collect())
}
