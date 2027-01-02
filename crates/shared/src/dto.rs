use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use crate::national_id::Gender;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    Admin,
    Staff,
}

impl UserRole {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Staff => "staff",
        }
    }

    pub fn from_db_str(raw: &str) -> Self {
        match raw {
            "admin" => Self::Admin,
            _ => Self::Staff,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AdmissionStatus {
    Admitted,
    Discharged,
}

impl AdmissionStatus {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Admitted => "admitted",
            Self::Discharged => "discharged",
        }
    }

    pub fn from_db_str(raw: &str) -> Option<Self> {
        match raw {
            "admitted" => Some(Self::Admitted),
            "discharged" => Some(Self::Discharged),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrintMode {
    A4A5,
    Thermal80mm,
}

impl PrintMode {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::A4A5 => "a4_a5",
            Self::Thermal80mm => "thermal_80mm",
        }
    }

    pub fn from_db_str(raw: &str) -> Self {
        match raw {
            "thermal_80mm" => Self::Thermal80mm,
            _ => Self::A4A5,
        }
    }
}

// ============================================================
// Auth & Users
// ============================================================

#[derive(Debug, Clone, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FirstRunSetupRequest {
    pub hospital_name: String,
    #[serde(default = "default_true")]
    pub show_hospital_name_on_login: bool,
    pub admin_full_name: String,
    pub admin_username: String,
    pub admin_password: String,
    #[serde(default = "default_true")]
    pub load_starter_data: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserSummary {
    pub id: Uuid,
    pub username: String,
    pub full_name: String,
    pub role: UserRole,
    pub is_active: bool,
    pub must_change_password: bool,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
}

#[derive(Debug, Clone, Serialize)]
pub struct LoginResponse {
    pub token: String,
    #[serde(with = "time::serde::rfc3339")]
    pub expires_at: OffsetDateTime,
    pub user: UserSummary,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateUserRequest {
    pub username: String,
    pub full_name: String,
    pub role: UserRole,
    pub password: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateUserRequest {
    pub full_name: String,
    pub role: UserRole,
    pub is_active: bool,
    pub reset_password: Option<String>,
}

// ============================================================
// Master Data
// ============================================================

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MasterDataKind {
    Departments,
    Diagnoses,
    AdmissionTypes,
    Addresses,
}

#[derive(Debug, Clone, Serialize)]
pub struct CodedMasterItem {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NamedMasterItem {
    pub id: Uuid,
    pub name: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertCodedMasterRequest {
    pub code: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub is_active: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpsertNamedMasterRequest {
    pub name: String,
    #[serde(default = "default_true")]
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct MasterDataBundle {
    pub departments: Vec<CodedMasterItem>,
    pub diagnoses: Vec<CodedMasterItem>,
    pub admission_types: Vec<NamedMasterItem>,
    pub addresses: Vec<NamedMasterItem>,
}

fn default_true() -> bool {
    true
}

// ============================================================
// Patients
// ============================================================

#[derive(Debug, Clone, Serialize)]
pub struct PatientDto {
    pub id: Uuid,
    pub medical_number: String,
    pub full_name: String,
    pub phone: Option<String>,
    pub address_id: Option<Uuid>,
    pub address_name: Option<String>,
    pub national_id: Option<String>,
    pub gender: Option<Gender>,
    #[serde(with = "crate::date_serde::iso_date_option")]
    pub date_of_birth: Option<Date>,
    pub age_years: Option<i32>,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub updated_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub deleted_at: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DuplicateCheckResponse {
    pub existing_patient: Option<PatientDto>,
    pub open_admission_id: Option<Uuid>,
    pub open_admission_number: Option<String>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub open_admitted_at: Option<OffsetDateTime>,
    pub open_department_name: Option<String>,
}

// ============================================================
// Admissions
// ============================================================

#[derive(Debug, Clone, Serialize)]
pub struct AdmissionDto {
    pub id: Uuid,
    pub admission_number: String,
    pub patient: PatientDto,
    pub admission_type_id: Uuid,
    pub admission_type_name: String,
    pub department_id: Uuid,
    pub department_code: String,
    pub department_name: String,
    pub diagnosis_id: Option<Uuid>,
    pub diagnosis_code: Option<String>,
    pub diagnosis_name: Option<String>,
    pub notes: Option<String>,
    pub status: AdmissionStatus,
    #[serde(with = "time::serde::rfc3339")]
    pub admitted_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub discharged_at: Option<OffsetDateTime>,
    pub created_by_name: Option<String>,
    pub updated_by_name: Option<String>,
    pub discharged_by_name: Option<String>,
    pub deleted_by_name: Option<String>,
    pub deleted_reason: Option<String>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub deleted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339")]
    pub updated_at: OffsetDateTime,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatientInput {
    /// If set, links to an existing patient and updates contact fields safely.
    pub existing_patient_id: Option<Uuid>,
    pub full_name: String,
    pub phone: Option<String>,
    pub address_id: Option<Uuid>,
    pub address_text: Option<String>,
    pub national_id: Option<String>,
    pub gender: Option<Gender>,
    #[serde(default, with = "crate::date_serde::iso_date_option")]
    pub date_of_birth: Option<Date>,
    pub age_years: Option<i32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateAdmissionRequest {
    pub patient: PatientInput,
    pub admission_type_id: Uuid,
    pub department_id: Uuid,
    pub diagnosis_id: Option<Uuid>,
    pub notes: Option<String>,
    /// User confirmed saving even if National ID already has an open admission.
    #[serde(default)]
    pub allow_duplicate_open_admission: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateAdmissionRequest {
    pub patient: PatientInput,
    pub admission_type_id: Uuid,
    pub department_id: Uuid,
    pub diagnosis_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DischargeAdmissionRequest {
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SoftDeleteRequest {
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdmissionSummaryCounters {
    pub admitted_today: i64,
    pub currently_admitted: i64,
    pub discharged_today: i64,
    pub archived_count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PaginatedAdmissionsResponse {
    pub items: Vec<AdmissionDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
    pub counters: AdmissionSummaryCounters,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AdmissionListQuery {
    pub search: Option<String>,
    pub status: Option<String>,
    #[serde(default)]
    pub today_only: bool,
    #[serde(default, with = "crate::date_serde::iso_date_option")]
    pub from_date: Option<Date>,
    #[serde(default, with = "crate::date_serde::iso_date_option")]
    pub to_date: Option<Date>,
    #[serde(default)]
    pub include_archived: bool,
    #[serde(default = "default_page")]
    pub page: i64,
    #[serde(default = "default_page_size")]
    pub page_size: i64,
}

fn default_page() -> i64 {
    1
}

fn default_page_size() -> i64 {
    25
}

// ============================================================
// Settings, Server Status, Backups & Client Error Logs
// ============================================================

#[derive(Debug, Clone, Serialize)]
pub struct AppSettingsDto {
    pub hospital_name: String,
    pub show_hospital_name_on_login: bool,
    pub default_print_mode: PrintMode,
    #[serde(with = "time::serde::rfc3339")]
    pub updated_at: OffsetDateTime,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateAppSettingsRequest {
    pub hospital_name: String,
    pub show_hospital_name_on_login: bool,
    pub default_print_mode: PrintMode,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupRunDto {
    pub id: Uuid,
    pub status: String,
    pub file_path: Option<String>,
    pub file_size_bytes: Option<i64>,
    pub error_message: Option<String>,
    pub triggered_by: String,
    #[serde(with = "time::serde::rfc3339")]
    pub started_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub finished_at: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServerDiagnosticsDto {
    pub server_name: String,
    pub server_version: String,
    pub api_version: String,
    pub min_supported_client_version: String,
    pub bind_addr: String,
    pub http_port: u16,
    pub discovery_enabled: bool,
    pub discovery_port: u16,
    pub local_ips: Vec<String>,
    pub db_connected: bool,
    pub backup_enabled: bool,
    pub backup_dir: String,
    pub backup_retention_days: u64,
    pub backup_daily_hour_utc: u8,
    pub pg_dump_path: Option<String>,
    pub pg_dump_available: bool,
    pub updates_dir: String,
    pub latest_update_version: Option<String>,
    pub recent_backups: Vec<BackupRunDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ClientErrorLogRequest {
    pub level: String,
    pub message: String,
    pub context: Option<String>,
    pub client_version: Option<String>,
}
