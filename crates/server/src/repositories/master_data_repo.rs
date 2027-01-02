use patient_adt_shared::{CodedMasterItem, MasterDataKind, NamedMasterItem};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
struct CodedRow {
    id: Uuid,
    code: String,
    name: String,
    is_active: bool,
}

impl From<CodedRow> for CodedMasterItem {
    fn from(r: CodedRow) -> Self {
        Self {
            id: r.id,
            code: r.code,
            name: r.name,
            is_active: r.is_active,
        }
    }
}

#[derive(Debug, Clone, FromRow)]
struct NamedRow {
    id: Uuid,
    name: String,
    is_active: bool,
}

impl From<NamedRow> for NamedMasterItem {
    fn from(r: NamedRow) -> Self {
        Self {
            id: r.id,
            name: r.name,
            is_active: r.is_active,
        }
    }
}

pub async fn list_coded(
    pool: &PgPool,
    kind: MasterDataKind,
    include_inactive: bool,
) -> Result<Vec<CodedMasterItem>, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::Departments => {
            "SELECT id, code, name, is_active FROM departments WHERE ($1::boolean OR is_active = TRUE) ORDER BY code ASC"
        }
        MasterDataKind::Diagnoses => {
            "SELECT id, code, name, is_active FROM diagnoses WHERE ($1::boolean OR is_active = TRUE) ORDER BY code ASC"
        }
        _ => return Ok(Vec::new()),
    };

    let rows = sqlx::query_as::<_, CodedRow>(sql)
        .bind(include_inactive)
        .fetch_all(pool)
        .await?;
    Ok(rows.into_iter().map(Into::into).collect())
}

pub async fn create_coded(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    code: &str,
    name: &str,
    is_active: bool,
) -> Result<CodedMasterItem, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::Departments => {
            "INSERT INTO departments (id, code, name, is_active) VALUES ($1, $2, $3, $4) RETURNING id, code, name, is_active"
        }
        MasterDataKind::Diagnoses => {
            "INSERT INTO diagnoses (id, code, name, is_active) VALUES ($1, $2, $3, $4) RETURNING id, code, name, is_active"
        }
        _ => return Err(sqlx::Error::RowNotFound),
    };

    sqlx::query_as::<_, CodedRow>(sql)
        .bind(id)
        .bind(code)
        .bind(name)
        .bind(is_active)
        .fetch_one(pool)
        .await
        .map(Into::into)
}

pub async fn update_coded(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    code: &str,
    name: &str,
    is_active: bool,
) -> Result<Option<CodedMasterItem>, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::Departments => {
            "UPDATE departments SET code = $2, name = $3, is_active = $4, updated_at = NOW() WHERE id = $1 RETURNING id, code, name, is_active"
        }
        MasterDataKind::Diagnoses => {
            "UPDATE diagnoses SET code = $2, name = $3, is_active = $4, updated_at = NOW() WHERE id = $1 RETURNING id, code, name, is_active"
        }
        _ => return Ok(None),
    };

    sqlx::query_as::<_, CodedRow>(sql)
        .bind(id)
        .bind(code)
        .bind(name)
        .bind(is_active)
        .fetch_optional(pool)
        .await
        .map(|opt| opt.map(Into::into))
}

pub async fn list_named(
    pool: &PgPool,
    kind: MasterDataKind,
    include_inactive: bool,
) -> Result<Vec<NamedMasterItem>, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::AdmissionTypes => {
            "SELECT id, name, is_active FROM admission_types WHERE ($1::boolean OR is_active = TRUE) ORDER BY name ASC"
        }
        MasterDataKind::Addresses => {
            "SELECT id, name, is_active FROM addresses WHERE ($1::boolean OR is_active = TRUE) ORDER BY name ASC"
        }
        _ => return Ok(Vec::new()),
    };

    let rows = sqlx::query_as::<_, NamedRow>(sql)
        .bind(include_inactive)
        .fetch_all(pool)
        .await?;
    Ok(rows.into_iter().map(Into::into).collect())
}

pub async fn create_named(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    name: &str,
    is_active: bool,
) -> Result<NamedMasterItem, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::AdmissionTypes => {
            "INSERT INTO admission_types (id, name, is_active) VALUES ($1, $2, $3) RETURNING id, name, is_active"
        }
        MasterDataKind::Addresses => {
            "INSERT INTO addresses (id, name, is_active) VALUES ($1, $2, $3) RETURNING id, name, is_active"
        }
        _ => return Err(sqlx::Error::RowNotFound),
    };

    sqlx::query_as::<_, NamedRow>(sql)
        .bind(id)
        .bind(name)
        .bind(is_active)
        .fetch_one(pool)
        .await
        .map(Into::into)
}

pub async fn update_named(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    name: &str,
    is_active: bool,
) -> Result<Option<NamedMasterItem>, sqlx::Error> {
    let sql = match kind {
        MasterDataKind::AdmissionTypes => {
            "UPDATE admission_types SET name = $2, is_active = $3, updated_at = NOW() WHERE id = $1 RETURNING id, name, is_active"
        }
        MasterDataKind::Addresses => {
            "UPDATE addresses SET name = $2, is_active = $3, updated_at = NOW() WHERE id = $1 RETURNING id, name, is_active"
        }
        _ => return Ok(None),
    };

    sqlx::query_as::<_, NamedRow>(sql)
        .bind(id)
        .bind(name)
        .bind(is_active)
        .fetch_optional(pool)
        .await
        .map(|opt| opt.map(Into::into))
}

pub async fn find_address_by_name(
    pool: &PgPool,
    name: &str,
) -> Result<Option<NamedMasterItem>, sqlx::Error> {
    sqlx::query_as::<_, NamedRow>(
        "SELECT id, name, is_active FROM addresses WHERE LOWER(name) = LOWER($1) LIMIT 1",
    )
    .bind(name)
    .fetch_optional(pool)
    .await
    .map(|opt| opt.map(Into::into))
}

pub async fn find_or_create_address_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    name: &str,
) -> Result<Uuid, sqlx::Error> {
    if let Some(id) = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM addresses WHERE LOWER(name) = LOWER($1) LIMIT 1",
    )
    .bind(name)
    .fetch_optional(&mut **tx)
    .await?
    {
        return Ok(id);
    }

    let id = Uuid::new_v4();
    let inserted = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO addresses (id, name, is_active)
        VALUES ($1, $2, TRUE)
        ON CONFLICT (LOWER(name)) DO UPDATE SET is_active = TRUE
        RETURNING id
        "#,
    )
    .bind(id)
    .bind(name)
    .fetch_one(&mut **tx)
    .await?;

    Ok(inserted)
}
