use std::time::Duration;

use sqlx::PgPool;
use tokio::sync::watch;

use crate::repositories::auth_repo;

const IDEMPOTENCY_RETENTION_DAYS: i64 = 30;
const HOUSEKEEPING_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);

/// Purges expired auth sessions and old idempotency keys (never touches patient or admission records).
pub async fn run_housekeeping_once(pool: &PgPool) {
    match auth_repo::delete_expired_sessions(pool).await {
        Ok(removed) if removed > 0 => tracing::info!(removed, "Purged expired sessions"),
        Ok(_) => {}
        Err(err) => tracing::warn!(error = %err, "Housekeeping failed to purge expired sessions"),
    }

    match sqlx::query(
        r#"
        DELETE FROM idempotency_keys
        WHERE created_at < NOW() - make_interval(days => $1::integer)
        "#,
    )
    .bind(IDEMPOTENCY_RETENTION_DAYS as i32)
    .execute(pool)
    .await
    {
        Ok(res) if res.rows_affected() > 0 => {
            tracing::info!(
                removed = res.rows_affected(),
                "Purged expired idempotency keys"
            );
        }
        Ok(_) => {}
        Err(err) => {
            tracing::warn!(error = %err, "Housekeeping failed to purge expired idempotency keys");
        }
    }
}

pub async fn run_housekeeping_loop(pool: PgPool, mut shutdown_rx: watch::Receiver<bool>) {
    let mut ticker = tokio::time::interval(HOUSEKEEPING_INTERVAL);
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    // Skip immediate first tick because startup already ran housekeeping synchronously.
    ticker.tick().await;

    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || *shutdown_rx.borrow() {
                    tracing::info!("Housekeeping loop shutting down");
                    break;
                }
            }
            _ = ticker.tick() => {
                run_housekeeping_once(&pool).await;
            }
        }
    }
}
