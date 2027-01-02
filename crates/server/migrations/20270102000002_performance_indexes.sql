-- Performance indexes for fast substring/fuzzy search and summary counters as records grow.
-- Standard B-tree indexes cannot accelerate leading-wildcard LIKE '%...%' queries;
-- pg_trgm GIN indexes eliminate sequential scans on reception search fields.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_patients_full_name_trgm
    ON patients USING gin (LOWER(full_name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_patients_national_id_trgm
    ON patients USING gin (national_id gin_trgm_ops)
    WHERE national_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_phone_trgm
    ON patients USING gin (phone gin_trgm_ops)
    WHERE phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patients_medical_number_trgm
    ON patients USING gin (medical_number gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_admissions_admission_number_trgm
    ON admissions USING gin (admission_number gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_departments_name_trgm
    ON departments USING gin (LOWER(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_diagnoses_name_trgm
    ON diagnoses USING gin (LOWER(name) gin_trgm_ops);

-- Fast duplicate open-admission lookup per patient.
CREATE INDEX IF NOT EXISTS idx_admissions_open_patient
    ON admissions (patient_id, admitted_at DESC)
    WHERE status = 'admitted' AND deleted_at IS NULL;

-- Fast discharged-today counter aggregation.
CREATE INDEX IF NOT EXISTS idx_admissions_discharged_at_active
    ON admissions (discharged_at DESC)
    WHERE status = 'discharged' AND deleted_at IS NULL;
