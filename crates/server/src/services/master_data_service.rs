use patient_adt_shared::{
    CodedMasterItem, ErrorCode, MasterDataBundle, MasterDataKind, NamedMasterItem,
    UpsertCodedMasterRequest, UpsertNamedMasterRequest, normalize_required_text, validate_code,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::repositories::master_data_repo;

pub async fn get_bundle(pool: &PgPool, include_inactive: bool) -> AppResult<MasterDataBundle> {
    let (departments, diagnoses, admission_types, addresses) = tokio::try_join!(
        master_data_repo::list_coded(pool, MasterDataKind::Departments, include_inactive),
        master_data_repo::list_coded(pool, MasterDataKind::Diagnoses, include_inactive),
        master_data_repo::list_named(pool, MasterDataKind::AdmissionTypes, include_inactive),
        master_data_repo::list_named(pool, MasterDataKind::Addresses, include_inactive),
    )?;

    Ok(MasterDataBundle {
        departments,
        diagnoses,
        admission_types,
        addresses,
    })
}

pub async fn create_coded(
    pool: &PgPool,
    kind: MasterDataKind,
    req: UpsertCodedMasterRequest,
) -> AppResult<CodedMasterItem> {
    let code = validate_code(&req.code).map_err(AppError::validation)?;
    let name = normalize_required_text(&req.name, 160).map_err(AppError::validation)?;
    Ok(
        master_data_repo::create_coded(pool, kind, Uuid::new_v4(), &code, &name, req.is_active)
            .await?,
    )
}

pub async fn update_coded(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    req: UpsertCodedMasterRequest,
) -> AppResult<CodedMasterItem> {
    let code = validate_code(&req.code).map_err(AppError::validation)?;
    let name = normalize_required_text(&req.name, 160).map_err(AppError::validation)?;
    master_data_repo::update_coded(pool, kind, id, &code, &name, req.is_active)
        .await?
        .ok_or_else(|| AppError::not_found("العنصر المطلوب غير موجود."))
}

pub async fn create_named(
    pool: &PgPool,
    kind: MasterDataKind,
    req: UpsertNamedMasterRequest,
) -> AppResult<NamedMasterItem> {
    let name = normalize_required_text(&req.name, 160).map_err(AppError::validation)?;
    Ok(master_data_repo::create_named(pool, kind, Uuid::new_v4(), &name, req.is_active).await?)
}

/// Idempotent quick-add for reception staff: returns an existing active address instead of failing,
/// while refusing to silently reactivate an address an admin intentionally deactivated.
pub async fn quick_add_address(
    pool: &PgPool,
    req: UpsertNamedMasterRequest,
) -> AppResult<(NamedMasterItem, bool)> {
    let name = normalize_required_text(&req.name, 160).map_err(AppError::validation)?;
    if let Some(existing) = master_data_repo::find_address_by_name(pool, &name).await? {
        if existing.is_active {
            return Ok((existing, false));
        }
        return Err(AppError::conflict(
            ErrorCode::Conflict,
            "هذا العنوان موجود مسبقًا لكنه معطّل. يرجى مراجعة مسؤول النظام لتفعيله.",
        ));
    }

    match master_data_repo::create_named(
        pool,
        MasterDataKind::Addresses,
        Uuid::new_v4(),
        &name,
        true,
    )
    .await
    {
        Ok(created) => Ok((created, true)),
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            if let Some(existing) = master_data_repo::find_address_by_name(pool, &name).await?
                && existing.is_active
            {
                return Ok((existing, false));
            }
            Err(AppError::conflict(
                ErrorCode::Conflict,
                "هذا العنوان مسجل بالفعل.",
            ))
        }
        Err(err) => Err(err.into()),
    }
}

pub async fn update_named(
    pool: &PgPool,
    kind: MasterDataKind,
    id: Uuid,
    req: UpsertNamedMasterRequest,
) -> AppResult<NamedMasterItem> {
    let name = normalize_required_text(&req.name, 160).map_err(AppError::validation)?;
    master_data_repo::update_named(pool, kind, id, &name, req.is_active)
        .await?
        .ok_or_else(|| AppError::not_found("العنصر المطلوب غير موجود."))
}
