use patient_adt_shared::{
    DuplicateCheckResponse, Gender, PatientDto, PatientInput, approximate_dob_from_age,
    calculate_age_years, normalize_optional_text, normalize_phone, normalize_required_text,
    parse_egyptian_national_id,
};
use sqlx::PgPool;
use time::{Date, OffsetDateTime};

use crate::error::{AppError, AppResult};
use crate::repositories::patient_repo;

#[derive(Debug, Clone)]
pub struct ValidatedPatientData {
    pub full_name: String,
    pub phone: Option<String>,
    pub national_id: Option<String>,
    pub gender: Option<Gender>,
    pub date_of_birth: Option<Date>,
    pub age_years: Option<i32>,
}

pub async fn search_patients(pool: &PgPool, query: &str) -> AppResult<Vec<PatientDto>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    Ok(patient_repo::search_patients(pool, trimmed, 20).await?)
}

pub async fn check_duplicate_national_id(
    pool: &PgPool,
    raw_national_id: &str,
) -> AppResult<DuplicateCheckResponse> {
    let today = OffsetDateTime::now_utc().date();
    let parsed = parse_egyptian_national_id(raw_national_id, today)
        .map_err(|e| AppError::validation(e.message_ar()))?;

    Ok(patient_repo::check_duplicate_by_national_id(pool, &parsed.normalized).await?)
}

pub fn validate_patient_input(
    input: &PatientInput,
    today: Date,
) -> AppResult<ValidatedPatientData> {
    let full_name = normalize_required_text(&input.full_name, 160)
        .map_err(|_| AppError::validation("اسم المريض مطلوب (بحد أقصى 160 حرفًا)."))?;

    let phone = match normalize_optional_text(&input.phone) {
        Some(raw) => Some(normalize_phone(&raw).map_err(AppError::validation)?),
        None => None,
    };

    let mut gender = input.gender;
    let mut date_of_birth = input.date_of_birth;
    let mut age_years = input.age_years;

    let national_id = match normalize_optional_text(&input.national_id) {
        Some(raw) => {
            let parsed = parse_egyptian_national_id(&raw, today)
                .map_err(|e| AppError::validation(e.message_ar()))?;
            // Fill missing fields from Egyptian National ID while preserving explicit overrides.
            if gender.is_none() {
                gender = Some(parsed.gender);
            }
            if date_of_birth.is_none() {
                date_of_birth = Some(parsed.date_of_birth);
            }
            if age_years.is_none() {
                age_years = Some(parsed.age_years);
            }
            Some(parsed.normalized)
        }
        None => None,
    };

    // Keep Age and Date of Birth strictly synchronized.
    match (date_of_birth, age_years) {
        (Some(dob), _) => {
            let computed = calculate_age_years(dob, today)
                .ok_or_else(|| AppError::validation("تاريخ الميلاد لا يمكن أن يكون في المستقبل."))?;
            age_years = Some(computed);
        }
        (None, Some(age)) => {
            let dob = approximate_dob_from_age(age, today).ok_or_else(|| {
                AppError::validation("العمر المدخل غير منطقي (يجب أن يكون بين 0 و150).")
            })?;
            date_of_birth = Some(dob);
        }
        (None, None) => {}
    }

    Ok(ValidatedPatientData {
        full_name,
        phone,
        national_id,
        gender,
        date_of_birth,
        age_years,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::Month;

    fn today() -> Date {
        Date::from_calendar_date(2026, Month::December, 31).unwrap()
    }

    #[test]
    fn extracts_demographics_from_national_id_when_omitted() {
        let input = PatientInput {
            existing_patient_id: None,
            full_name: "أحمد محمد علي".to_string(),
            phone: Some("٠١٠١٢٣٤٥٦٧٨".to_string()),
            address_id: None,
            address_text: None,
            national_id: Some("29205140101234".to_string()),
            gender: None,
            date_of_birth: None,
            age_years: None,
        };

        let validated = validate_patient_input(&input, today()).unwrap();
        assert_eq!(validated.phone.as_deref(), Some("01012345678"));
        assert_eq!(validated.gender, Some(Gender::Male));
        assert_eq!(validated.age_years, Some(34));
        assert_eq!(
            validated.date_of_birth,
            Some(Date::from_calendar_date(1992, Month::May, 14).unwrap())
        );
    }

    #[test]
    fn allows_blank_national_id_for_unidentified_emergency_patient() {
        let input = PatientInput {
            existing_patient_id: None,
            full_name: "مجهول الهوية - طوارئ".to_string(),
            phone: None,
            address_id: None,
            address_text: None,
            national_id: None,
            gender: Some(Gender::Male),
            date_of_birth: None,
            age_years: Some(40),
        };

        let validated = validate_patient_input(&input, today()).unwrap();
        assert!(validated.national_id.is_none());
        assert_eq!(validated.age_years, Some(40));
        assert_eq!(validated.date_of_birth.map(|d| d.year()), Some(1986));
    }
}
