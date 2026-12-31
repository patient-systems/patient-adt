use patient_adt_shared::{DuplicateCheckResponse, Gender, PatientDto};
use sqlx::{FromRow, PgPool, Postgres, Transaction};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
pub struct PatientRow {
    pub id: Uuid,
    pub medical_number: String,
    pub full_name: String,
    pub phone: Option<String>,
    pub address_id: Option<Uuid>,
    pub address_name: Option<String>,
    pub national_id: Option<String>,
    pub gender: Option<String>,
    pub date_of_birth: Option<Date>,
    pub age_years: Option<i32>,
    pub created_at: OffsetDateTime,
    pub updated_at: OffsetDateTime,
    pub deleted_at: Option<OffsetDateTime>,
}

impl PatientRow {
    pub fn to_dto(&self) -> PatientDto {
        PatientDto {
            id: self.id,
            medical_number: self.medical_number.clone(),
            full_name: self.full_name.clone(),
            phone: self.phone.clone(),
            address_id: self.address_id,
            address_name: self.address_name.clone(),
            national_id: self.national_id.clone(),
            gender: self.gender.as_deref().and_then(Gender::from_db_str),
            date_of_birth: self.date_of_birth,
            age_years: self.age_years,
            created_at: self.created_at,
            updated_at: self.updated_at,
            deleted_at: self.deleted_at,
        }
    }
}

pub async fn search_patients(
    pool: &PgPool,
    query: &str,
    limit: i64,
) -> Result<Vec<PatientDto>, sqlx::Error> {
    let pattern = format!("%{}%", query.trim());
    let rows = sqlx::query_as::<_, PatientRow>(
        r#"
        SELECT
            p.id, p.medical_number, p.full_name, p.phone, p.address_id,
            ad.name AS address_name, p.national_id, p.gender,
            p.date_of_birth, p.age_years, p.created_at, p.updated_at, p.deleted_at
        FROM patients p
        LEFT JOIN addresses ad ON ad.id = p.address_id
        WHERE p.deleted_at IS NULL
          AND (
            LOWER(p.full_name) LIKE LOWER($1)
            OR COALESCE(p.phone, '') LIKE $1
            OR COALESCE(p.national_id, '') LIKE $1
            OR p.medical_number LIKE $1
          )
        ORDER BY p.updated_at DESC
        LIMIT $2
        "#,
    )
    .bind(pattern)
    .bind(limit.clamp(1, 50))
    .fetch_all(pool)
    .await?;

    Ok(rows.iter().map(PatientRow::to_dto).collect())
}

#[derive(Debug, FromRow)]
struct OpenAdmissionSnippet {
    id: Uuid,
    admission_number: String,
    admitted_at: OffsetDateTime,
    department_name: String,
}

pub async fn check_duplicate_by_national_id(
    pool: &PgPool,
    national_id: &str,
) -> Result<DuplicateCheckResponse, sqlx::Error> {
    let patient = sqlx::query_as::<_, PatientRow>(
        r#"
        SELECT
            p.id, p.medical_number, p.full_name, p.phone, p.address_id,
            ad.name AS address_name, p.national_id, p.gender,
            p.date_of_birth, p.age_years, p.created_at, p.updated_at, p.deleted_at
        FROM patients p
        LEFT JOIN addresses ad ON ad.id = p.address_id
        WHERE p.national_id = $1 AND p.deleted_at IS NULL
        LIMIT 1
        "#,
    )
    .bind(national_id)
    .fetch_optional(pool)
    .await?;

    let Some(patient_row) = patient else {
        return Ok(DuplicateCheckResponse {
            existing_patient: None,
            open_admission_id: None,
            open_admission_number: None,
            open_admitted_at: None,
            open_department_name: None,
        });
    };

    let open = sqlx::query_as::<_, OpenAdmissionSnippet>(
        r#"
        SELECT a.id, a.admission_number, a.admitted_at, d.name AS department_name
        FROM admissions a
        INNER JOIN departments d ON d.id = a.department_id
        WHERE a.patient_id = $1 AND a.status = 'admitted' AND a.deleted_at IS NULL
        ORDER BY a.admitted_at DESC
        LIMIT 1
        "#,
    )
    .bind(patient_row.id)
    .fetch_optional(pool)
    .await?;

    Ok(DuplicateCheckResponse {
        existing_patient: Some(patient_row.to_dto()),
        open_admission_id: open.as_ref().map(|o| o.id),
        open_admission_number: open.as_ref().map(|o| o.admission_number.clone()),
        open_admitted_at: open.as_ref().map(|o| o.admitted_at),
        open_department_name: open.as_ref().map(|o| o.department_name.clone()),
    })
}

pub async fn find_patient_id_by_national_id_tx(
    tx: &mut Transaction<'_, Postgres>,
    national_id: &str,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM patients WHERE national_id = $1 AND deleted_at IS NULL LIMIT 1",
    )
    .bind(national_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn next_medical_number_tx(
    tx: &mut Transaction<'_, Postgres>,
) -> Result<String, sqlx::Error> {
    let seq = sqlx::query_scalar::<_, i64>(
        r#"
        INSERT INTO yearly_sequences (seq_key, last_value)
        VALUES ('MRN', 1)
        ON CONFLICT (seq_key) DO UPDATE SET last_value = yearly_sequences.last_value + 1
        RETURNING last_value
        "#,
    )
    .fetch_one(&mut **tx)
    .await?;

    Ok(format!("MRN-{seq:06}"))
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_patient_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    medical_number: &str,
    full_name: &str,
    phone: Option<&str>,
    address_id: Option<Uuid>,
    national_id: Option<&str>,
    gender: Option<Gender>,
    date_of_birth: Option<Date>,
    age_years: Option<i32>,
    actor_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"
        INSERT INTO patients (
            id, medical_number, full_name, phone, address_id, national_id,
            gender, date_of_birth, age_years, created_by, updated_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
        "#,
    )
    .bind(id)
    .bind(medical_number)
    .bind(full_name)
    .bind(phone)
    .bind(address_id)
    .bind(national_id)
    .bind(gender.map(Gender::as_db_str))
    .bind(date_of_birth)
    .bind(age_years)
    .bind(actor_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn update_patient_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    full_name: &str,
    phone: Option<&str>,
    address_id: Option<Uuid>,
    national_id: Option<&str>,
    gender: Option<Gender>,
    date_of_birth: Option<Date>,
    age_years: Option<i32>,
    actor_id: Uuid,
) -> Result<bool, sqlx::Error> {
    let res = sqlx::query(
        r#"
        UPDATE patients
        SET
            full_name = $2,
            phone = $3,
            address_id = $4,
            national_id = $5,
            gender = $6,
            date_of_birth = $7,
            age_years = $8,
            updated_by = $9,
            updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL
        "#,
    )
    .bind(id)
    .bind(full_name)
    .bind(phone)
    .bind(address_id)
    .bind(national_id)
    .bind(gender.map(Gender::as_db_str))
    .bind(date_of_birth)
    .bind(age_years)
    .bind(actor_id)
    .execute(&mut **tx)
    .await?;

    Ok(res.rows_affected() > 0)
}
