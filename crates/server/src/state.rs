use std::sync::Arc;

use sqlx::PgPool;
use tokio::sync::RwLock;

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    /// Cached hospital name for fast UDP discovery beacons without querying DB every 3s.
    pub hospital_name_cache: Arc<RwLock<String>>,
    /// Prevents overlapping manual/scheduled backup jobs.
    pub backup_lock: Arc<tokio::sync::Mutex<()>>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config, initial_hospital_name: String) -> Self {
        Self {
            pool,
            config: Arc::new(config),
            hospital_name_cache: Arc::new(RwLock::new(initial_hospital_name)),
            backup_lock: Arc::new(tokio::sync::Mutex::new(())),
        }
    }
}
