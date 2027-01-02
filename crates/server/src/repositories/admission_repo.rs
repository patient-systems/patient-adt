use patient_adt_shared::{
    AdmissionDto, AdmissionStatus, AdmissionSummaryCounters, Gender, PatientDto,
};
use sqlx::{FromRow, PgPool, Postgres, Transaction};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
struct AdmissionJoinRow {
    id: Uuid,
    admission_number: String,
    patient_id: Uuid,
    medical_number: String,
    patient_full_name: String,
    patient_phone: Option<String>,
    patient_address_id: Option<Uuid>,
    patient_address_name: Option<String>,
    patient_national_id: Option<String>,
    patient_gender: Option<String>,
    patient_dob: Option<Date>,
    patient_age_years: Option<i32>,
    patient_created_at: OffsetDateTime,
    patient_updated_at: OffsetDateTime,
    patient_deleted_at: Option<OffsetDateTime>,
    admission_type_id: Uuid,
    admission_type_name: String,
    department_id: Uuid,
    department_code: String,
    department_name: String,
    diagnosis_id: Option<Uuid>,
    diagnosis_code: Option<String>,
    diagnosis_name: Option<String>,
    notes: Option<String>,
    status: String,
    admitted_at: OffsetDateTime,
    discharged_at: Option<OffsetDateTime>,
    created_by_name: Option<String>,
    updated_by_name: Option<String>,
    discharged_by_name: Option<String>,
    deleted_by_name: Option<String>,
    deleted_reason: Option<String>,
    deleted_at: Option<OffsetDateTime>,
    updated_at: OffsetDateTime,
}

impl AdmissionJoinRow {
    fn to_dto(&self) -> AdmissionDto {
        AdmissionDto {
            id: self.id,
            admission_number: self.admission_number.clone(),
            patient: PatientDto {
                id: self.patient_id,
                medical_number: self.medical_number.clone(),
                full_name: self.patient_full_name.clone(),
                phone: self.patient_phone.clone(),
                address_id: self.patient_address_id,
                address_name: self.patient_address_name.clone(),
                national_id: self.patient_national_id.clone(),
                gender: self.patient_gender.as_deref().and_then(Gender::from_db_str),
                date_of_birth: self.patient_dob,
                age_years: self.patient_age_years,
                created_at: self.patient_created_at,
                updated_at: self.patient_updated_at,
                deleted_at: self.patient_deleted_at,
            },
            admission_type_id: self.admission_type_id,
            admission_type_name: self.admission_type_name.clone(),
            department_id: self.department_id,
            department_code: self.department_code.clone(),
            department_name: self.department_name.clone(),
            diagnosis_id: self.diagnosis_id,
            diagnosis_code: self.diagnosis_code.clone(),
            diagnosis_name: self.diagnosis_name.clone(),
            notes: self.notes.clone(),
            status: AdmissionStatus::from_db_str(&self.status).unwrap_or(AdmissionStatus::Admitted),
            admitted_at: self.admitted_at,
            discharged_at: self.discharged_at,
            created_by_name: self.created_by_name.clone(),
            updated_by_name: self.updated_by_name.clone(),
            discharged_by_name: self.discharged_by_name.clone(),
            deleted_by_name: self.deleted_by_name.clone(),
            deleted_reason: self.deleted_reason.clone(),
            deleted_at: self.deleted_at,
            updated_at: self.updated_at,
        }
    }
}

const SELECT_ADMISSION_BY_ID: &str = r#"
SELECT
    a.id, a.admission_number,
    p.id AS patient_id, p.medical_number, p.full_name AS patient_full_name,
    p.phone AS patient_phone, p.address_id AS patient_address_id,
    ad.name AS patient_address_name, p.national_id AS patient_national_id,
    p.gender AS patient_gender, p.date_of_birth AS patient_dob,
    p.age_years AS patient_age_years, p.created_at AS patient_created_at,
    p.updated_at AS patient_updated_at, p.deleted_at AS patient_deleted_at,
    a.admission_type_id, atp.name AS admission_type_name,
    a.department_id, d.code AS department_code, d.name AS department_name,
    a.diagnosis_id, dg.code AS diagnosis_code, dg.name AS diagnosis_name,
    a.notes, a.status, a.admitted_at, a.discharged_at,
    uc.full_name AS created_by_name, uu.full_name AS updated_by_name,
    ud.full_name AS discharged_by_name, udel.full_name AS deleted_by_name,
    a.deleted_reason, a.deleted_at, a.updated_at
FROM admissions a
INNER JOIN patients p ON p.id = a.patient_id
LEFT JOIN addresses ad ON ad.id = p.address_id
INNER JOIN admission_types atp ON atp.id = a.admission_type_id
INNER JOIN departments d ON d.id = a.department_id
LEFT JOIN diagnoses dg ON dg.id = a.diagnosis_id
LEFT JOIN users uc ON uc.id = a.created_by
LEFT JOIN users uu ON uu.id = a.updated_by
LEFT JOIN users ud ON ud.id = a.discharged_by
LEFT JOIN users udel ON udel.id = a.deleted_by
WHERE a.id = $1
"#;

pub async fn get_admission_by_id(
    pool: &PgPool,
    id: Uuid,
) -> Result<Option<AdmissionDto>, sqlx::Error> {
    sqlx::query_as::<_, AdmissionJoinRow>(SELECT_ADMISSION_BY_ID)
        .bind(id)
        .fetch_optional(pool)
        .await
        .map(|opt| opt.map(|r| r.to_dto()))
}

pub async fn get_admission_by_id_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
) -> Result<Option<AdmissionDto>, sqlx::Error> {
    sqlx::query_as::<_, AdmissionJoinRow>(SELECT_ADMISSION_BY_ID)
        .bind(id)
        .fetch_optional(&mut **tx)
        .await
        .map(|opt| opt.map(|r| r.to_dto()))
}

#[allow(clippy::too_many_arguments)]
pub async fn list_admissions(
    pool: &PgPool,
    search_pattern: Option<&str>,
    status_filter: Option<&str>,
    today_only: bool,
    from_utc: Option<OffsetDateTime>,
    to_utc_exclusive: Option<OffsetDateTime>,
    include_archived: bool,
    page: i64,
    page_size: i64,
) -> Result<(Vec<AdmissionDto>, i64), sqlx::Error> {
    let offset = (page.max(1) - 1) * page_size;

    let total = sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*)
        FROM admissions a
        INNER JOIN patients p ON p.id = a.patient_id
        INNER JOIN departments d ON d.id = a.department_id
        LEFT JOIN diagnoses dg ON dg.id = a.diagnosis_id
        WHERE ($1::boolean OR a.deleted_at IS NULL)
          AND ($2::text IS NULL OR a.status = $2)
          AND (NOT $3::boolean OR a.admitted_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
          AND ($4::timestamptz IS NULL OR a.admitted_at >= $4)
          AND ($5::timestamptz IS NULL OR a.admitted_at < $5)
          AND (
            $6::text IS NULL
            OR LOWER(p.full_name) LIKE LOWER($6)
            OR COALESCE(p.national_id, '') LIKE $6
            OR COALESCE(p.phone, '') LIKE $6
            OR p.medical_number LIKE $6
            OR a.admission_number LIKE $6
            OR LOWER(d.name) LIKE LOWER($6)
            OR UPPER(d.code) LIKE UPPER($6)
            OR LOWER(COALESCE(dg.name, '')) LIKE LOWER($6)
          )
        "#,
    )
    .bind(include_archived)
    .bind(status_filter)
    .bind(today_only)
    .bind(from_utc)
    .bind(to_utc_exclusive)
    .bind(search_pattern)
    .fetch_one(pool)
    .await?;

    let rows = sqlx::query_as::<_, AdmissionJoinRow>(
        r#"
        SELECT
            a.id, a.admission_number,
            p.id AS patient_id, p.medical_number, p.full_name AS patient_full_name,
            p.phone AS patient_phone, p.address_id AS patient_address_id,
            ad.name AS patient_address_name, p.national_id AS patient_national_id,
            p.gender AS patient_gender, p.date_of_birth AS patient_dob,
            p.age_years AS patient_age_years, p.created_at AS patient_created_at,
            p.updated_at AS patient_updated_at, p.deleted_at AS patient_deleted_at,
            a.admission_type_id, atp.name AS admission_type_name,
            a.department_id, d.code AS department_code, d.name AS department_name,
            a.diagnosis_id, dg.code AS diagnosis_code, dg.name AS diagnosis_name,
            a.notes, a.status, a.admitted_at, a.discharged_at,
            uc.full_name AS created_by_name, uu.full_name AS updated_by_name,
            ud.full_name AS discharged_by_name, udel.full_name AS deleted_by_name,
            a.deleted_reason, a.deleted_at, a.updated_at
        FROM admissions a
        INNER JOIN patients p ON p.id = a.patient_id
        LEFT JOIN addresses ad ON ad.id = p.address_id
        INNER JOIN admission_types atp ON atp.id = a.admission_type_id
        INNER JOIN departments d ON d.id = a.department_id
        LEFT JOIN diagnoses dg ON dg.id = a.diagnosis_id
        LEFT JOIN users uc ON uc.id = a.created_by
        LEFT JOIN users uu ON uu.id = a.updated_by
        LEFT JOIN users ud ON ud.id = a.discharged_by
        LEFT JOIN users udel ON udel.id = a.deleted_by
        WHERE ($1::boolean OR a.deleted_at IS NULL)
          AND ($2::text IS NULL OR a.status = $2)
          AND (NOT $3::boolean OR a.admitted_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
          AND ($4::timestamptz IS NULL OR a.admitted_at >= $4)
          AND ($5::timestamptz IS NULL OR a.admitted_at < $5)
          AND (
            $6::text IS NULL
            OR LOWER(p.full_name) LIKE LOWER($6)
            OR COALESCE(p.national_id, '') LIKE $6
            OR COALESCE(p.phone, '') LIKE $6
            OR p.medical_number LIKE $6
            OR a.admission_number LIKE $6
            OR LOWER(d.name) LIKE LOWER($6)
            OR UPPER(d.code) LIKE UPPER($6)
            OR LOWER(COALESCE(dg.name, '')) LIKE LOWER($6)
          )
        ORDER BY a.admitted_at DESC
        LIMIT $7 OFFSET $8
        "#,
    )
    .bind(include_archived)
    .bind(status_filter)
    .bind(today_only)
    .bind(from_utc)
    .bind(to_utc_exclusive)
    .bind(search_pattern)
    .bind(page_size)
    .bind(offset)
    .fetch_all(pool)
    .await?;

    Ok((rows.iter().map(AdmissionJoinRow::to_dto).collect(), total))
}

#[derive(Debug, FromRow)]
struct CountersRow {
    admitted_today: i64,
    currently_admitted: i64,
    discharged_today: i64,
    archived_count: i64,
}

pub async fn fetch_summary_counters(
    pool: &PgPool,
) -> Result<AdmissionSummaryCounters, sqlx::Error> {
    let row = sqlx::query_as::<_, CountersRow>(
        r#"
        SELECT
            COUNT(*) FILTER (
                WHERE deleted_at IS NULL
                  AND admitted_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
            ) AS admitted_today,
            COUNT(*) FILTER (
                WHERE deleted_at IS NULL AND status = 'admitted'
            ) AS currently_admitted,
            COUNT(*) FILTER (
                WHERE deleted_at IS NULL
                  AND status = 'discharged'
                  AND discharged_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
            ) AS discharged_today,
            COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) AS archived_count
        FROM admissions
        "#,
    )
    .fetch_one(pool)
    .await?;

    Ok(AdmissionSummaryCounters {
        admitted_today: row.admitted_today,
        currently_admitted: row.currently_admitted,
        discharged_today: row.discharged_today,
        archived_count: row.archived_count,
    })
}

/// Generates a sequential server-side admission number (`YYYY` + 6-digit sequence)
/// atomically inside the caller's PostgreSQL transaction.
pub async fn next_admission_number_tx(
    tx: &mut Transaction<'_, Postgres>,
    year: i32,
) -> Result<String, sqlx::Error> {
    let seq_key = format!("ADM-{year}");
    let seq = sqlx::query_scalar::<_, i64>(
        r#"
        INSERT INTO yearly_sequences (seq_key, last_value)
        VALUES ($1, 1)
        ON CONFLICT (seq_key) DO UPDATE SET last_value = yearly_sequences.last_value + 1
        RETURNING last_value
        "#,
    )
    .bind(seq_key)
    .fetch_one(&mut **tx)
    .await?;

    Ok(format!("{year}{seq:06}"))
}

pub async fn find_open_admission_for_patient_tx(
    tx: &mut Transaction<'_, Postgres>,
    patient_id: Uuid,
) -> Result<Option<(Uuid, String)>, sqlx::Error> {
    sqlx::query_as::<_, (Uuid, String)>(
        r#"
        SELECT id, admission_number
        FROM admissions
        WHERE patient_id = $1 AND status = 'admitted' AND deleted_at IS NULL
        ORDER BY admitted_at DESC
        LIMIT 1
        "#,
    )
    .bind(patient_id)
    .fetch_optional(&mut **tx)
    .await
}

#[derive(Debug, FromRow)]
pub struct IdempotencyRecord {
    pub request_hash: String,
    pub admission_id: Option<Uuid>,
}

pub async fn find_idempotency_key_tx(
    tx: &mut Transaction<'_, Postgres>,
    key: Uuid,
) -> Result<Option<IdempotencyRecord>, sqlx::Error> {
    sqlx::query_as::<_, IdempotencyRecord>(
        "SELECT request_hash, admission_id FROM idempotency_keys WHERE idempotency_key = $1 FOR UPDATE",
    )
    .bind(key)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn insert_idempotency_key_tx(
    tx: &mut Transaction<'_, Postgres>,
    key: Uuid,
    request_scope: &str,
    request_hash: &str,
    admission_id: Uuid,
    created_by: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO idempotency_keys (idempotency_key, request_scope, request_hash, admission_id, created_by)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(key)
    .bind(request_scope)
    .bind(request_hash)
    .bind(admission_id)
    .bind(created_by)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_admission_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    admission_number: &str,
    patient_id: Uuid,
    admission_type_id: Uuid,
    department_id: Uuid,
    diagnosis_id: Option<Uuid>,
    notes: Option<&str>,
    actor_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO admissions (
            id, admission_number, patient_id, admission_type_id,
            department_id, diagnosis_id, notes, status, admitted_at,
            created_by, updated_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'admitted', NOW(), $8, $8)
        "#,
    )
    .bind(id)
    .bind(admission_number)
    .bind(patient_id)
    .bind(admission_type_id)
    .bind(department_id)
    .bind(diagnosis_id)
    .bind(notes)
    .bind(actor_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn get_admission_patient_id_tx(
    tx: &mut Transaction<'_, Postgres>,
    admission_id: Uuid,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT patient_id FROM admissions WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(admission_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn update_admission_tx(
    tx: &mut Transaction<'_, Postgres>,
    admission_id: Uuid,
    admission_type_id: Uuid,
    department_id: Uuid,
    diagnosis_id: Option<Uuid>,
    notes: Option<&str>,
    actor_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        UPDATE admissions
        SET
            admission_type_id = $2,
            department_id = $3,
            diagnosis_id = $4,
            notes = $5,
            updated_by = $6,
            updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(admission_id)
    .bind(admission_type_id)
    .bind(department_id)
    .bind(diagnosis_id)
    .bind(notes)
    .bind(actor_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn discharge_admission(
    pool: &PgPool,
    admission_id: Uuid,
    notes: Option<&str>,
    actor_id: Uuid,
) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        r#"
        UPDATE admissions
        SET
            status = 'discharged',
            discharged_at = NOW(),
            discharged_by = $2,
            updated_by = $2,
            notes = COALESCE($3, notes),
            updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL AND status = 'admitted'
        "#,
    )
    .bind(admission_id)
    .bind(actor_id)
    .bind(notes)
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

pub async fn soft_delete_admission(
    pool: &PgPool,
    admission_id: Uuid,
    reason: &str,
    actor_id: Uuid,
) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        r#"
        UPDATE admissions
        SET
            deleted_at = NOW(),
            deleted_by = $2,
            deleted_reason = $3,
            updated_by = $2,
            updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(admission_id)
    .bind(actor_id)
    .bind(reason)
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

pub async fn restore_admission(
    pool: &PgPool,
    admission_id: Uuid,
    actor_id: Uuid,
) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        r#"
        UPDATE admissions
        SET
            deleted_at = NULL,
            deleted_by = NULL,
            deleted_reason = NULL,
            updated_by = $2,
            updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NOT NULL
        "#,
    )
    .bind(admission_id)
    .bind(actor_id)
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}
