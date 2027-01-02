use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MAX_FAILED_ATTEMPTS: usize = 8;
const WINDOW: Duration = Duration::from_secs(5 * 60);

/// Pure-Rust in-memory sliding-window login rate limiter to prevent brute-force attempts.
/// Keys combine normalized username and client IP so one workstation cannot lock out others.
#[derive(Debug, Default)]
pub struct LoginRateLimiter {
    attempts: Mutex<HashMap<String, Vec<Instant>>>,
}

impl LoginRateLimiter {
    pub fn check_allowed(&self, key: &str) -> Result<(), u64> {
        let now = Instant::now();
        let Ok(mut map) = self.attempts.lock() else {
            return Ok(());
        };

        let Some(times) = map.get_mut(key) else {
            return Ok(());
        };
        times.retain(|&t| now.duration_since(t) < WINDOW);
        if times.is_empty() {
            map.remove(key);
            return Ok(());
        }

        if times.len() >= MAX_FAILED_ATTEMPTS {
            let oldest = times[0];
            let retry_after = WINDOW
                .saturating_sub(now.duration_since(oldest))
                .as_secs()
                .max(1);
            return Err(retry_after);
        }
        Ok(())
    }

    pub fn record_failure(&self, key: &str) {
        let now = Instant::now();
        let Ok(mut map) = self.attempts.lock() else {
            return;
        };

        // Keep memory bounded even under synthetic username floods.
        if map.len() > 2000 {
            map.retain(|_, list| {
                list.retain(|&t| now.duration_since(t) < WINDOW);
                !list.is_empty()
            });
        }

        let entry = map.entry(key.to_string()).or_default();
        entry.retain(|&t| now.duration_since(t) < WINDOW);
        entry.push(now);
    }

    pub fn clear_key(&self, key: &str) {
        if let Ok(mut map) = self.attempts.lock() {
            map.remove(key);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_after_max_failures_and_clears_on_success() {
        let limiter = LoginRateLimiter::default();
        let key = "admin|192.168.1.5";
        for _ in 0..MAX_FAILED_ATTEMPTS {
            assert!(limiter.check_allowed(key).is_ok());
            limiter.record_failure(key);
        }
        assert!(limiter.check_allowed(key).is_err());
        assert!(limiter.check_allowed("admin|192.168.1.6").is_ok());

        limiter.clear_key(key);
        assert!(limiter.check_allowed(key).is_ok());
    }
}
