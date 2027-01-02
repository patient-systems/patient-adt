use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Stable machine-readable error codes shared between server and client.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    ValidationError,
    InvalidCredentials,
    Unauthorized,
    Forbidden,
    PasswordChangeRequired,
    NotFound,
    Conflict,
    DuplicateNationalIdOpenAdmission,
    IdempotencyKeyConflict,
    UpgradeRequired,
    BackupUnavailable,
    BackupFailed,
    RateLimited,
    DatabaseError,
    InternalError,
}

/// Unified API error contract. Never carries raw SQLx/Rust error text to the UI.
#[derive(Debug, Clone, Serialize, Deserialize, Error)]
#[error("{message}")]
pub struct ApiError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

impl ApiError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with_details(
        code: ErrorCode,
        message: impl Into<String>,
        details: serde_json::Value,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            details: Some(details),
        }
    }
}
