use patient_adt_shared::{
    AdmissionDto, AdmissionListQuery, AdmissionStatus, CreateAdmissionRequest,
    DischargeAdmissionRequest, ErrorCode, PaginatedAdmissionsResponse, SoftDeleteRequest,
    UpdateAdmissionRequest, normalize_optional_text, normalize_required_text,
};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::repositories::{admission_repo, master_data_repo, patient_repo};
use crate::services::patient_service;

pub async fn list_admissions(
    pool: &PgPool,
    query: AdmissionListQuery,
    is_admin: bool,
) -> AppResult<PaginatedAdmissionsResponse> {
    let page = query.page.max(1);
    let page_size = query.page_size.clamp(1, 100);
    let include_archived = query.include_archived && is_admin;

    let search_pattern = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let status_filter = match query.status.as_deref().map(str::trim) {
        Some("admitted") => Some(AdmissionStatus::Admitted.as_db_str()),
        Some("discharged") => Some(AdmissionStatus::Discharged.as_db_str()),
        _ => None,
    };

    if let (Some(from_d), Some(to_d)) = (query.from_date, query.to_date)
        && from_d > to_d
    {
        return Err(AppError::validation(
            "تاريخ البداية لا يمكن أن يكون بعد تاريخ النهاية.",
        ));
    }

    let from_utc = query.from_date.map(|d| d.midnight().assume_utc());
    let to_utc_exclusive = query
        .to_date
        .and_then(|d| d.next_day())
        .map(|d| d.midnight().assume_utc());

    let ((items, total), counters) = tokio::try_join!(
        admission_repo::list_admissions(
            pool,
            search_pattern.as_deref(),
            status_filter,
            query.today_only,
            from_utc,
            to_utc_exclusive,
            include_archived,
            page,
            page_size,
        ),
        admission_repo::fetch_summary_counters(pool),
    )?;

    Ok(PaginatedAdmissionsResponse {
        items,
        total,
        page,
        page_size,
        counters,
    })
}

pub async fn get_admission(pool: &PgPool, id: Uuid, is_admin: bool) -> AppResult<AdmissionDto> {
    let admission = admission_repo::get_admission_by_id(pool, id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود."))?;

    if admission.deleted_at.is_some() && !is_admin {
        return Err(AppError::not_found("سجل الحجز غير موجود."));
    }

    Ok(admission)
}

pub fn compute_request_hash(req: &CreateAdmissionRequest) -> String {
    // Deterministic digest of admission payload fields to detect conflicting idempotency key reuse.
    // Deliberately excludes `allow_duplicate_open_admission` so confirming a warning retries cleanly.
    let canonical = format!(
        "{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}|{}",
        req.patient
            .existing_patient_id
            .map(|u| u.to_string())
            .unwrap_or_default(),
        req.patient.full_name.trim(),
        req.patient.national_id.as_deref().unwrap_or("").trim(),
        req.patient.phone.as_deref().unwrap_or("").trim(),
        req.patient
            .address_id
            .map(|u| u.to_string())
            .unwrap_or_default(),
        req.patient.address_text.as_deref().unwrap_or("").trim(),
        req.patient.gender.map(|g| g.as_db_str()).unwrap_or(""),
        req.patient
            .date_of_birth
            .map(|d| d.to_string())
            .unwrap_or_default(),
        req.patient
            .age_years
            .map(|a| a.to_string())
            .unwrap_or_default(),
        req.admission_type_id,
        req.department_id,
        req.diagnosis_id.map(|u| u.to_string()).unwrap_or_default(),
        req.notes.as_deref().unwrap_or("").trim(),
    );
    hex::encode(Sha256::digest(canonical.as_bytes()))
}

pub async fn create_admission(
    pool: &PgPool,
    actor_id: Uuid,
    idempotency_key: Uuid,
    req: CreateAdmissionRequest,
) -> AppResult<AdmissionDto> {
    let now_utc = OffsetDateTime::now_utc();
    let validated_patient = patient_service::validate_patient_input(&req.patient, now_utc.date())?;
    let notes = normalize_optional_text(&req.notes);
    let address_text = normalize_optional_text(&req.patient.address_text);
    let request_hash = compute_request_hash(&req);

    let mut tx = pool.begin().await?;

    // 1. Idempotency guard: serialize concurrent requests sharing the same key
    //    (including before the row exists) so double-submits replay cleanly instead of 409 racing.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 41))")
        .bind(idempotency_key.to_string())
        .execute(&mut *tx)
        .await?;

    if let Some(existing_key) =
        admission_repo::find_idempotency_key_tx(&mut tx, idempotency_key).await?
    {
        if existing_key.request_hash != request_hash {
            return Err(AppError::conflict(
                ErrorCode::IdempotencyKeyConflict,
                "تم استخدام مفتاح منع التكرار نفسه لبيانات مختلفة. يرجى إعادة فتح نموذج التسجيل.",
            ));
        }
        if let Some(existing_admission_id) = existing_key.admission_id {
            let existing = admission_repo::get_admission_by_id_tx(&mut tx, existing_admission_id)
                .await?
                .ok_or_else(|| AppError::not_found("السجل المرتبط بمفتاح العملية غير موجود."))?;
            tx.commit().await?;
            return Ok(existing);
        }
    }

    // 2. Resolve or quick-add address.
    let address_id = match (req.patient.address_id, address_text.as_deref()) {
        (Some(id), _) => Some(id),
        (None, Some(name)) => {
            Some(master_data_repo::find_or_create_address_tx(&mut tx, name).await?)
        }
        (None, None) => None,
    };

    // 3. Resolve existing patient or create a new sequential Medical Number.
    let patient_id = if let Some(existing_id) = req.patient.existing_patient_id {
        let updated = patient_repo::update_patient_tx(
            &mut tx,
            existing_id,
            &validated_patient.full_name,
            validated_patient.phone.as_deref(),
            address_id,
            validated_patient.national_id.as_deref(),
            validated_patient.gender,
            validated_patient.date_of_birth,
            validated_patient.age_years,
            actor_id,
        )
        .await?;
        if !updated {
            return Err(AppError::not_found("ملف المريض المحدد غير موجود."));
        }
        existing_id
    } else if let Some(ref nid) = validated_patient.national_id {
        if let Some(existing_by_nid) =
            patient_repo::find_patient_id_by_national_id_tx(&mut tx, nid).await?
        {
            patient_repo::update_patient_tx(
                &mut tx,
                existing_by_nid,
                &validated_patient.full_name,
                validated_patient.phone.as_deref(),
                address_id,
                Some(nid.as_str()),
                validated_patient.gender,
                validated_patient.date_of_birth,
                validated_patient.age_years,
                actor_id,
            )
            .await?;
            existing_by_nid
        } else {
            let new_patient_id = Uuid::new_v4();
            let mrn = patient_repo::next_medical_number_tx(&mut tx).await?;
            patient_repo::insert_patient_tx(
                &mut tx,
                new_patient_id,
                &mrn,
                &validated_patient.full_name,
                validated_patient.phone.as_deref(),
                address_id,
                Some(nid.as_str()),
                validated_patient.gender,
                validated_patient.date_of_birth,
                validated_patient.age_years,
                actor_id,
            )
            .await?;
            new_patient_id
        }
    } else {
        let new_patient_id = Uuid::new_v4();
        let mrn = patient_repo::next_medical_number_tx(&mut tx).await?;
        patient_repo::insert_patient_tx(
            &mut tx,
            new_patient_id,
            &mrn,
            &validated_patient.full_name,
            validated_patient.phone.as_deref(),
            address_id,
            None,
            validated_patient.gender,
            validated_patient.date_of_birth,
            validated_patient.age_years,
            actor_id,
        )
        .await?;
        new_patient_id
    };

    // 4. Warn if patient already has an active open admission (unless user explicitly confirmed).
    if !req.allow_duplicate_open_admission
        && let Some((open_id, open_num)) =
            admission_repo::find_open_admission_for_patient_tx(&mut tx, patient_id).await?
    {
        return Err(AppError::conflict_with_details(
            ErrorCode::DuplicateNationalIdOpenAdmission,
            format!(
                "هذا المريض لديه حجز مفتوح حاليًا برقم ({open_num}). هل تريد المتابعة وإضافة حجز جديد؟"
            ),
            json!({
                "open_admission_id": open_id,
                "open_admission_number": open_num,
            }),
        ));
    }

    // 5. Generate sequential Admission Number (YYYY + 6-digit sequence) inside the DB transaction.
    let admission_id = Uuid::new_v4();
    let admission_number =
        admission_repo::next_admission_number_tx(&mut tx, now_utc.year()).await?;

    admission_repo::insert_admission_tx(
        &mut tx,
        admission_id,
        &admission_number,
        patient_id,
        req.admission_type_id,
        req.department_id,
        req.diagnosis_id,
        notes.as_deref(),
        actor_id,
    )
    .await?;

    admission_repo::insert_idempotency_key_tx(
        &mut tx,
        idempotency_key,
        "create_admission",
        &request_hash,
        admission_id,
        actor_id,
    )
    .await?;

    let created = admission_repo::get_admission_by_id_tx(&mut tx, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("تعذر قراءة سجل الحجز بعد الحفظ."))?;

    tx.commit().await?;
    Ok(created)
}

pub async fn update_admission(
    pool: &PgPool,
    actor_id: Uuid,
    admission_id: Uuid,
    req: UpdateAdmissionRequest,
) -> AppResult<AdmissionDto> {
    let now_utc = OffsetDateTime::now_utc();
    let validated_patient = patient_service::validate_patient_input(&req.patient, now_utc.date())?;
    let notes = normalize_optional_text(&req.notes);
    let address_text = normalize_optional_text(&req.patient.address_text);

    let mut tx = pool.begin().await?;

    let patient_id = admission_repo::get_admission_patient_id_tx(&mut tx, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود أو محذوف."))?;

    let address_id = match (req.patient.address_id, address_text.as_deref()) {
        (Some(id), _) => Some(id),
        (None, Some(name)) => {
            Some(master_data_repo::find_or_create_address_tx(&mut tx, name).await?)
        }
        (None, None) => None,
    };

    patient_repo::update_patient_tx(
        &mut tx,
        patient_id,
        &validated_patient.full_name,
        validated_patient.phone.as_deref(),
        address_id,
        validated_patient.national_id.as_deref(),
        validated_patient.gender,
        validated_patient.date_of_birth,
        validated_patient.age_years,
        actor_id,
    )
    .await?;

    admission_repo::update_admission_tx(
        &mut tx,
        admission_id,
        req.admission_type_id,
        req.department_id,
        req.diagnosis_id,
        notes.as_deref(),
        actor_id,
    )
    .await?;

    let updated = admission_repo::get_admission_by_id_tx(&mut tx, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود."))?;

    tx.commit().await?;
    Ok(updated)
}

pub async fn discharge_admission(
    pool: &PgPool,
    actor_id: Uuid,
    admission_id: Uuid,
    req: DischargeAdmissionRequest,
) -> AppResult<AdmissionDto> {
    let notes = normalize_optional_text(&req.notes);
    let affected =
        admission_repo::discharge_admission(pool, admission_id, notes.as_deref(), actor_id).await?;
    if affected == 0 {
        let existing = admission_repo::get_admission_by_id(pool, admission_id).await?;
        return match existing {
            None => Err(AppError::not_found("سجل الحجز غير موجود.")),
            Some(a) if a.deleted_at.is_some() => Err(AppError::not_found("سجل الحجز مؤرشف.")),
            Some(_) => Err(AppError::conflict(
                ErrorCode::Conflict,
                "تم تسجيل خروج هذا المريض مسبقًا.",
            )),
        };
    }

    admission_repo::get_admission_by_id(pool, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود."))
}

pub async fn soft_delete_admission(
    pool: &PgPool,
    actor_id: Uuid,
    admission_id: Uuid,
    req: SoftDeleteRequest,
) -> AppResult<AdmissionDto> {
    let reason = validate_cancellation_reason(&req.reason)?;
    let affected =
        admission_repo::soft_delete_admission(pool, admission_id, &reason, actor_id).await?;
    if affected == 0 {
        return Err(AppError::not_found("سجل الحجز غير موجود أو مؤرشف بالفعل."));
    }
    admission_repo::get_admission_by_id(pool, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود."))
}

pub async fn restore_admission(
    pool: &PgPool,
    actor_id: Uuid,
    admission_id: Uuid,
) -> AppResult<AdmissionDto> {
    let affected = admission_repo::restore_admission(pool, admission_id, actor_id).await?;
    if affected == 0 {
        return Err(AppError::not_found("السجل غير مؤرشف أو غير موجود."));
    }
    admission_repo::get_admission_by_id(pool, admission_id)
        .await?
        .ok_or_else(|| AppError::not_found("سجل الحجز غير موجود."))
}

pub fn validate_cancellation_reason(raw: &str) -> AppResult<String> {
    let trimmed = normalize_required_text(raw, 400)
        .map_err(|_| AppError::validation("سبب الإلغاء / الأرشفة مطلوب."))?;
    if trimmed.chars().count() < 5 {
        return Err(AppError::validation(
            "يرجى كتابة سبب واضح للإلغاء لا يقل عن 5 أحرف.",
        ));
    }
    Ok(trimmed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use patient_adt_shared::PatientInput;

    fn sample_req(full_name: &str) -> CreateAdmissionRequest {
        CreateAdmissionRequest {
            patient: PatientInput {
                existing_patient_id: None,
                full_name: full_name.to_string(),
                phone: Some("01012345678".to_string()),
                address_id: None,
                address_text: None,
                national_id: Some("29205140101234".to_string()),
                gender: None,
                date_of_birth: None,
                age_years: None,
            },
            admission_type_id: Uuid::nil(),
            department_id: Uuid::nil(),
            diagnosis_id: None,
            notes: None,
            allow_duplicate_open_admission: false,
        }
    }

    #[test]
    fn request_hash_is_stable_and_detects_payload_change() {
        let h1 = compute_request_hash(&sample_req("سارة حسن"));
        let h2 = compute_request_hash(&sample_req("  سارة حسن  "));
        let h3 = compute_request_hash(&sample_req("سارة محمود"));
        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
    }

    #[test]
    fn soft_delete_requires_meaningful_reason() {
        assert!(validate_cancellation_reason("").is_err());
        assert!(validate_cancellation_reason("خطأ").is_err());
        assert!(validate_cancellation_reason("تم تسجيل المريض بالخطأ مرتين").is_ok());
    }
}
