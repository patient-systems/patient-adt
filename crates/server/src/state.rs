use std::sync::Arc;

use sqlx::PgPool;
use tokio::sync::RwLock;

use crate::config::Config;
use crate::rate_limit::LoginRateLimiter;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    /// Cached hospital name for fast UDP discovery beacons without querying DB every 2s.
    pub hospital_name_cache: Arc<RwLock<String>>,
    /// Prevents overlapping manual/scheduled backup jobs.
    pub backup_lock: Arc<tokio::sync::Mutex<()>>,
    /// Pure-Rust sliding-window brute-force protection for `/auth/login`.
    pub login_rate_limiter: Arc<LoginRateLimiter>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config, initial_hospital_name: String) -> Self {
        Self {
            pool,
            config: Arc::new(config),
            hospital_name_cache: Arc::new(RwLock::new(initial_hospital_name)),
            backup_lock: Arc::new(tokio::sync::Mutex::new(())),
            login_rate_limiter: Arc::new(LoginRateLimiter::default()),
        }
    }
}
