use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use patient_adt_shared::{ApiError, ErrorCode};
use serde_json::json;

/// Internal server error wrapper that maps cleanly to the unified `ApiError` JSON contract
/// without ever leaking raw SQLx/Rust error details to end users.
#[derive(Debug)]
pub struct AppError {
    status: StatusCode,
    api_error: ApiError,
}

impl AppError {
    pub fn validation(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            api_error: ApiError::new(ErrorCode::ValidationError, message),
        }
    }

    pub fn invalid_credentials() -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            api_error: ApiError::new(
                ErrorCode::InvalidCredentials,
                "اسم المستخدم أو كلمة المرور غير صحيحة.",
            ),
        }
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            api_error: ApiError::new(ErrorCode::Unauthorized, message),
        }
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            api_error: ApiError::new(ErrorCode::Forbidden, message),
        }
    }

    pub fn password_change_required() -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            api_error: ApiError::new(
                ErrorCode::PasswordChangeRequired,
                "يجب تغيير كلمة المرور الافتراضية قبل المتابعة.",
            ),
        }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            api_error: ApiError::new(ErrorCode::NotFound, message),
        }
    }

    pub fn conflict(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            api_error: ApiError::new(code, message),
        }
    }

    pub fn conflict_with_details(
        code: ErrorCode,
        message: impl Into<String>,
        details: serde_json::Value,
    ) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            api_error: ApiError::with_details(code, message, details),
        }
    }

    pub fn upgrade_required(current_version: &str, min_version: &str) -> Self {
        Self {
            status: StatusCode::UPGRADE_REQUIRED,
            api_error: ApiError::with_details(
                ErrorCode::UpgradeRequired,
                format!(
                    "هذا الإصدار ({current_version}) لم يعد مدعومًا. يرجى إعادة تشغيل التطبيق وتثبيت التحديث الإلزامي ({min_version} أو أحدث)."
                ),
                json!({
                    "client_version": current_version,
                    "min_supported_client_version": min_version,
                }),
            ),
        }
    }

    pub fn backup_unavailable(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::SERVICE_UNAVAILABLE,
            api_error: ApiError::new(ErrorCode::BackupUnavailable, message),
        }
    }

    pub fn backup_failed(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            api_error: ApiError::new(ErrorCode::BackupFailed, message),
        }
    }

    pub fn too_many_requests(retry_after_secs: u64) -> Self {
        Self {
            status: StatusCode::TOO_MANY_REQUESTS,
            api_error: ApiError::with_details(
                ErrorCode::RateLimited,
                format!(
                    "تم تجاوز عدد محاولات تسجيل الدخول المسموح بها. يرجى الانتظار {retry_after_secs} ثانية ثم المحاولة مرة أخرى."
                ),
                json!({ "retry_after_seconds": retry_after_secs }),
            ),
        }
    }

    pub fn internal(context: &str, err: impl std::fmt::Display) -> Self {
        tracing::error!(error_context = context, error = %err, "Internal server error");
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            api_error: ApiError::new(
                ErrorCode::InternalError,
                "حدث خطأ داخلي في الخادم. يرجى المحاولة مرة أخرى أو مراجعة مسؤول النظام.",
            ),
        }
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        if let sqlx::Error::Database(db_err) = &err {
            match db_err.code().as_deref() {
                Some("23505") => {
                    tracing::warn!(pg_code = "23505", error = %err, "Database unique constraint violation");
                    return Self::conflict(
                        ErrorCode::Conflict,
                        "هذه البيانات مسجلة بالفعل ولا يمكن تكرارها.",
                    );
                }
                Some("23503") => {
                    tracing::warn!(pg_code = "23503", error = %err, "Database foreign key violation");
                    return Self::validation("العنصر المرجعي المحدد غير موجود أو لم يعد صالحًا.");
                }
                _ => {}
            }
        }
        if matches!(err, sqlx::Error::RowNotFound) {
            return Self::not_found("السجل المطلوب غير موجود.");
        }
        tracing::error!(error = %err, "Database error");
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            api_error: ApiError::new(
                ErrorCode::DatabaseError,
                "تعذر إتمام العملية على قاعدة البيانات. يرجى المحاولة مرة أخرى.",
            ),
        }
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        (self.status, Json(self.api_error)).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;
