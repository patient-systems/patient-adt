export type UserRole = "admin" | "staff";
export type Gender = "male" | "female";
export type AdmissionStatus = "admitted" | "discharged";
export type PrintMode = "a4_a5" | "thermal_80mm";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "PASSWORD_CHANGE_REQUIRED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "DUPLICATE_NATIONAL_ID_OPEN_ADMISSION"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "UPGRADE_REQUIRED"
  | "BACKUP_UNAVAILABLE"
  | "BACKUP_FAILED"
  | "RATE_LIMITED"
  | "DATABASE_ERROR"
  | "INTERNAL_ERROR";

export interface ApiError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface HealthResponse {
  status: string;
  service: string;
  display_name: string;
  server_name: string;
  server_version: string;
  api_version: string;
  min_supported_client_version: string;
  hospital_name: string;
  show_hospital_name_on_login: boolean;
  db_connected: boolean;
  setup_required?: boolean;
  server_time_utc: string;
}

export interface CachedServerEndpoint {
  base_url: string;
  server_name: string;
  last_verified_ms: number;
  manual: boolean;
}

export interface DiscoveredServer {
  base_url: string;
  server_name: string;
  server_version: string;
  hospital_name: string;
  http_port: number;
  latency_ms: number;
}

export interface UpdateCheckResult {
  available: boolean;
  version: string | null;
  notes: string | null;
  current_version: string;
}

export interface UserSummary {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface FirstRunSetupRequest {
  hospital_name: string;
  show_hospital_name_on_login: boolean;
  admin_full_name: string;
  admin_username: string;
  admin_password: string;
  load_starter_data: boolean;
}

export interface LoginResponse {
  token: string;
  expires_at: string;
  user: UserSummary;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface CreateUserRequest {
  username: string;
  full_name: string;
  role: UserRole;
  password: string;
}

export interface UpdateUserRequest {
  full_name: string;
  role: UserRole;
  is_active: boolean;
  reset_password?: string | null;
}

export interface CodedMasterItem {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
}

export interface NamedMasterItem {
  id: string;
  name: string;
  is_active: boolean;
}

export interface MasterDataBundle {
  departments: CodedMasterItem[];
  diagnoses: CodedMasterItem[];
  admission_types: NamedMasterItem[];
  addresses: NamedMasterItem[];
}

export interface PatientDto {
  id: string;
  medical_number: string;
  full_name: string;
  phone: string | null;
  address_id: string | null;
  address_name: string | null;
  national_id: string | null;
  gender: Gender | null;
  date_of_birth: string | null;
  age_years: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DuplicateCheckResponse {
  existing_patient: PatientDto | null;
  open_admission_id: string | null;
  open_admission_number: string | null;
  open_admitted_at: string | null;
  open_department_name: string | null;
}

export interface AdmissionDto {
  id: string;
  admission_number: string;
  patient: PatientDto;
  admission_type_id: string;
  admission_type_name: string;
  department_id: string;
  department_code: string;
  department_name: string;
  diagnosis_id: string | null;
  diagnosis_code: string | null;
  diagnosis_name: string | null;
  notes: string | null;
  status: AdmissionStatus;
  admitted_at: string;
  discharged_at: string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
  discharged_by_name: string | null;
  deleted_by_name: string | null;
  deleted_reason: string | null;
  deleted_at: string | null;
  updated_at: string;
}

export interface PatientInput {
  existing_patient_id: string | null;
  full_name: string;
  phone: string | null;
  address_id: string | null;
  address_text: string | null;
  national_id: string | null;
  gender: Gender | null;
  date_of_birth: string | null;
  age_years: number | null;
}

export interface CreateAdmissionRequest {
  patient: PatientInput;
  admission_type_id: string;
  department_id: string;
  diagnosis_id: string | null;
  notes: string | null;
  allow_duplicate_open_admission: boolean;
}

export interface UpdateAdmissionRequest {
  patient: PatientInput;
  admission_type_id: string;
  department_id: string;
  diagnosis_id: string | null;
  notes: string | null;
}

export interface AdmissionSummaryCounters {
  admitted_today: number;
  currently_admitted: number;
  discharged_today: number;
  archived_count: number;
}

export interface PaginatedAdmissionsResponse {
  items: AdmissionDto[];
  total: number;
  page: number;
  page_size: number;
  counters: AdmissionSummaryCounters;
}

export interface AppSettingsDto {
  hospital_name: string;
  show_hospital_name_on_login: boolean;
  default_print_mode: PrintMode;
  updated_at: string;
}

export interface UpdateAppSettingsRequest {
  hospital_name: string;
  show_hospital_name_on_login: boolean;
  default_print_mode: PrintMode;
}

export interface BackupRunDto {
  id: string;
  status: string;
  file_path: string | null;
  file_size_bytes: number | null;
  error_message: string | null;
  triggered_by: string;
  started_at: string;
  finished_at: string | null;
}

export interface ServerDiagnosticsDto {
  server_name: string;
  server_version: string;
  api_version: string;
  min_supported_client_version: string;
  bind_addr: string;
  http_port: number;
  discovery_enabled: boolean;
  discovery_port: number;
  local_ips: string[];
  db_connected: boolean;
  backup_enabled: boolean;
  backup_dir: string;
  backup_retention_days: number;
  backup_daily_hour_utc: number;
  pg_dump_path: string | null;
  pg_dump_available: boolean;
  updates_dir: string;
  latest_update_version: string | null;
  recent_backups: BackupRunDto[];
}
