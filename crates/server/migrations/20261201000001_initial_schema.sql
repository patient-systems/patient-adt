-- patient-adt initial PostgreSQL schema
-- All timestamps are stored as TIMESTAMPTZ in UTC.
-- No patient or admission records are permanently deleted (soft delete via deleted_at).

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,
    username TEXT NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS departments (
    id UUID PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_code_upper ON departments (UPPER(code));
CREATE INDEX IF NOT EXISTS idx_departments_name_lower ON departments (LOWER(name));

CREATE TABLE IF NOT EXISTS diagnoses (
    id UUID PRIMARY KEY,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_diagnoses_code_upper ON diagnoses (UPPER(code));
CREATE INDEX IF NOT EXISTS idx_diagnoses_name_lower ON diagnoses (LOWER(name));

CREATE TABLE IF NOT EXISTS admission_types (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_types_name_lower ON admission_types (LOWER(name));

CREATE TABLE IF NOT EXISTS addresses (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_addresses_name_lower ON addresses (LOWER(name));

CREATE TABLE IF NOT EXISTS yearly_sequences (
    seq_key TEXT PRIMARY KEY,
    last_value BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS patients (
    id UUID PRIMARY KEY,
    medical_number TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    phone TEXT,
    address_id UUID REFERENCES addresses(id),
    national_id TEXT,
    gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female')),
    date_of_birth DATE,
    age_years INTEGER CHECK (age_years IS NULL OR (age_years >= 0 AND age_years <= 150)),
    created_by UUID REFERENCES users(id),
    updated_by UUID REFERENCES users(id),
    deleted_by UUID REFERENCES users(id),
    deleted_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

-- Allow multiple NULLs for unidentified emergency or foreign patients while keeping real National IDs unique among active profiles.
CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_national_id_unique_active
    ON patients (national_id)
    WHERE national_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_patients_national_id ON patients (national_id);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients (phone);
CREATE INDEX IF NOT EXISTS idx_patients_full_name_lower ON patients (LOWER(full_name));
CREATE INDEX IF NOT EXISTS idx_patients_medical_number ON patients (medical_number);
CREATE INDEX IF NOT EXISTS idx_patients_deleted_at ON patients (deleted_at);

CREATE TABLE IF NOT EXISTS admissions (
    id UUID PRIMARY KEY,
    admission_number TEXT NOT NULL UNIQUE,
    patient_id UUID NOT NULL REFERENCES patients(id),
    admission_type_id UUID NOT NULL REFERENCES admission_types(id),
    department_id UUID NOT NULL REFERENCES departments(id),
    diagnosis_id UUID REFERENCES diagnoses(id),
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'admitted' CHECK (status IN ('admitted', 'discharged')),
    admitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    discharged_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id),
    updated_by UUID REFERENCES users(id),
    discharged_by UUID REFERENCES users(id),
    deleted_by UUID REFERENCES users(id),
    deleted_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_admissions_patient_id ON admissions (patient_id);
CREATE INDEX IF NOT EXISTS idx_admissions_admission_number ON admissions (admission_number);
CREATE INDEX IF NOT EXISTS idx_admissions_admitted_at ON admissions (admitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_admissions_status ON admissions (status);
CREATE INDEX IF NOT EXISTS idx_admissions_deleted_at ON admissions (deleted_at);
CREATE INDEX IF NOT EXISTS idx_admissions_active_status_admitted
    ON admissions (status, admitted_at DESC)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS idempotency_keys (
    idempotency_key UUID PRIMARY KEY,
    request_scope TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    admission_id UUID REFERENCES admissions(id),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at ON idempotency_keys (created_at);

CREATE TABLE IF NOT EXISTS app_settings (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    hospital_name TEXT NOT NULL DEFAULT 'المستشفى العام',
    show_hospital_name_on_login BOOLEAN NOT NULL DEFAULT TRUE,
    default_print_mode TEXT NOT NULL DEFAULT 'a4_a5' CHECK (default_print_mode IN ('a4_a5', 'thermal_80mm')),
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (id, hospital_name, show_hospital_name_on_login, default_print_mode)
VALUES (1, 'المستشفى العام', TRUE, 'a4_a5')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS backup_runs (
    id UUID PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
    file_path TEXT,
    file_size_bytes BIGINT,
    error_message TEXT,
    triggered_by TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_backup_runs_started_at ON backup_runs (started_at DESC);
