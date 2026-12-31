use serde::{Deserialize, Serialize};
use time::{Date, Month};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Gender {
    Male,
    Female,
}

impl Gender {
    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::Male => "male",
            Self::Female => "female",
        }
    }

    pub fn from_db_str(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "male" => Some(Self::Male),
            "female" => Some(Self::Female),
            _ => None,
        }
    }

    pub fn label_ar(self) -> &'static str {
        match self {
            Self::Male => "ذكر",
            Self::Female => "أنثى",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ParsedEgyptianNationalId {
    pub normalized: String,
    #[serde(with = "crate::date_serde::iso_date")]
    pub date_of_birth: Date,
    pub age_years: i32,
    pub gender: Gender,
    pub governorate_code: String,
    pub governorate_name_ar: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NationalIdError {
    InvalidLength,
    NonNumeric,
    InvalidCentury,
    InvalidDateOfBirth,
    DateInFuture,
    InvalidGovernorate,
}

impl NationalIdError {
    pub fn message_ar(&self) -> &'static str {
        match self {
            Self::InvalidLength => "الرقم القومي يجب أن يتكون من 14 رقمًا.",
            Self::NonNumeric => "الرقم القومي يجب أن يحتوي على أرقام إنجليزية فقط.",
            Self::InvalidCentury => "رمز القرن في الرقم القومي غير صحيح (يجب أن يبدأ بـ 2 أو 3).",
            Self::InvalidDateOfBirth => "تاريخ الميلاد المستخرج من الرقم القومي غير صحيح.",
            Self::DateInFuture => "تاريخ الميلاد في الرقم القومي لا يمكن أن يكون في المستقبل.",
            Self::InvalidGovernorate => "رمز المحافظة في الرقم القومي غير معروف.",
        }
    }
}

/// Converts Eastern Arabic digits (`٠-٩`) to Western ASCII digits (`0-9`) and trims whitespace.
pub fn normalize_digits(input: &str) -> String {
    input
        .trim()
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            '٠' | '۰' => '0',
            '١' | '۱' => '1',
            '٢' | '۲' => '2',
            '٣' | '۳' => '3',
            '٤' | '۴' => '4',
            '٥' | '۵' => '5',
            '٦' | '۶' => '6',
            '٧' | '۷' => '7',
            '٨' | '۸' => '8',
            '٩' | '۹' => '9',
            other => other,
        })
        .collect()
}

pub fn governorate_name_ar(code: &str) -> Option<&'static str> {
    match code {
        "01" => Some("القاهرة"),
        "02" => Some("الإسكندرية"),
        "03" => Some("بورسعيد"),
        "04" => Some("السويس"),
        "11" => Some("دمياط"),
        "12" => Some("الدقهلية"),
        "13" => Some("الشرقية"),
        "14" => Some("القليوبية"),
        "15" => Some("كفر الشيخ"),
        "16" => Some("الغربية"),
        "17" => Some("المنوفية"),
        "18" => Some("البحيرة"),
        "19" => Some("الإسماعيلية"),
        "21" => Some("الجيزة"),
        "22" => Some("بني سويف"),
        "23" => Some("الفيوم"),
        "24" => Some("المنيا"),
        "25" => Some("أسيوط"),
        "26" => Some("سوهاج"),
        "27" => Some("قنا"),
        "28" => Some("أسوان"),
        "29" => Some("الأقصر"),
        "31" => Some("البحر الأحمر"),
        "32" => Some("الوادي الجديد"),
        "33" => Some("مطروح"),
        "34" => Some("شمال سيناء"),
        "35" => Some("جنوب سيناء"),
        "88" => Some("خارج الجمهورية"),
        _ => None,
    }
}

/// Calculates completed age in years relative to `today`.
pub fn calculate_age_years(dob: Date, today: Date) -> Option<i32> {
    if dob > today {
        return None;
    }
    let mut age = today.year() - dob.year();
    let birthday_passed = (today.month() as u8, today.day()) >= (dob.month() as u8, dob.day());
    if !birthday_passed {
        age -= 1;
    }
    Some(age.max(0))
}

/// Estimates date of birth from age in years (Jan 1 or same month/day shifted by age).
pub fn approximate_dob_from_age(age_years: i32, today: Date) -> Option<Date> {
    if !(0..=150).contains(&age_years) {
        return None;
    }
    let birth_year = today.year() - age_years;
    // Clamp Feb 29 to Feb 28 for non-leap target years.
    let day = if today.month() == Month::February && today.day() == 29 {
        Date::from_calendar_date(birth_year, Month::February, 29)
            .map(|_| 29)
            .unwrap_or(28)
    } else {
        today.day()
    };
    Date::from_calendar_date(birth_year, today.month(), day).ok()
}

/// Parses and validates a 14-digit Egyptian National ID.
pub fn parse_egyptian_national_id(
    raw: &str,
    today: Date,
) -> Result<ParsedEgyptianNationalId, NationalIdError> {
    let normalized = normalize_digits(raw);
    if normalized.len() != 14 {
        return Err(NationalIdError::InvalidLength);
    }
    if !normalized.bytes().all(|b| b.is_ascii_digit()) {
        return Err(NationalIdError::NonNumeric);
    }

    let century_base = match &normalized[0..1] {
        "2" => 1900,
        "3" => 2000,
        _ => return Err(NationalIdError::InvalidCentury),
    };

    let yy: i32 = normalized[1..3]
        .parse()
        .map_err(|_| NationalIdError::InvalidDateOfBirth)?;
    let mm: u8 = normalized[3..5]
        .parse()
        .map_err(|_| NationalIdError::InvalidDateOfBirth)?;
    let dd: u8 = normalized[5..7]
        .parse()
        .map_err(|_| NationalIdError::InvalidDateOfBirth)?;

    let month = Month::try_from(mm).map_err(|_| NationalIdError::InvalidDateOfBirth)?;
    let dob = Date::from_calendar_date(century_base + yy, month, dd)
        .map_err(|_| NationalIdError::InvalidDateOfBirth)?;

    if dob > today {
        return Err(NationalIdError::DateInFuture);
    }

    let gov_code = normalized[7..9].to_string();
    let gov_name = governorate_name_ar(&gov_code).ok_or(NationalIdError::InvalidGovernorate)?;

    // 13th digit (index 12): odd => male, even => female.
    let gender_digit: u8 = normalized[12..13]
        .parse()
        .map_err(|_| NationalIdError::NonNumeric)?;
    let gender = if gender_digit % 2 == 1 {
        Gender::Male
    } else {
        Gender::Female
    };

    let age_years = calculate_age_years(dob, today).ok_or(NationalIdError::DateInFuture)?;

    Ok(ParsedEgyptianNationalId {
        normalized,
        date_of_birth: dob,
        age_years,
        gender,
        governorate_code: gov_code,
        governorate_name_ar: gov_name.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> Date {
        Date::from_calendar_date(2026, Month::December, 31).unwrap()
    }

    #[test]
    fn parses_valid_1990s_male_cairo() {
        let parsed = parse_egyptian_national_id("29205140101234", today()).unwrap();
        assert_eq!(
            parsed.date_of_birth,
            Date::from_calendar_date(1992, Month::May, 14).unwrap()
        );
        assert_eq!(parsed.age_years, 34);
        assert_eq!(parsed.gender, Gender::Male);
        assert_eq!(parsed.governorate_code, "01");
        assert_eq!(parsed.governorate_name_ar, "القاهرة");
    }

    #[test]
    fn parses_valid_2000s_female_alexandria_with_arabic_digits() {
        let parsed = parse_egyptian_national_id("٣٠٥٠٨٢٢٠٢٠١٢٢١", today()).unwrap();
        assert_eq!(parsed.normalized, "30508220201221");
        assert_eq!(
            parsed.date_of_birth,
            Date::from_calendar_date(2005, Month::August, 22).unwrap()
        );
        assert_eq!(parsed.age_years, 21);
        assert_eq!(parsed.gender, Gender::Female);
        assert_eq!(parsed.governorate_name_ar, "الإسكندرية");
    }

    #[test]
    fn handles_leap_day_and_rejects_invalid_dates() {
        let leap = parse_egyptian_national_id("30002290101234", today()).unwrap();
        assert_eq!(
            leap.date_of_birth,
            Date::from_calendar_date(2000, Month::February, 29).unwrap()
        );
        assert_eq!(
            parse_egyptian_national_id("29902290101234", today()),
            Err(NationalIdError::InvalidDateOfBirth)
        );
    }

    #[test]
    fn rejects_bad_length_century_future_and_governorate() {
        assert_eq!(
            parse_egyptian_national_id("12345", today()),
            Err(NationalIdError::InvalidLength)
        );
        assert_eq!(
            parse_egyptian_national_id("19205140101234", today()),
            Err(NationalIdError::InvalidCentury)
        );
        assert_eq!(
            parse_egyptian_national_id("32901010101234", today()),
            Err(NationalIdError::DateInFuture)
        );
        assert_eq!(
            parse_egyptian_national_id("29205149901234", today()),
            Err(NationalIdError::InvalidGovernorate)
        );
    }

    #[test]
    fn age_dob_round_trip() {
        let ref_date = Date::from_calendar_date(2024, Month::February, 29).unwrap();
        let dob = approximate_dob_from_age(25, ref_date).unwrap();
        assert_eq!(
            dob,
            Date::from_calendar_date(1999, Month::February, 28).unwrap()
        );
        assert_eq!(calculate_age_years(dob, ref_date), Some(25));
    }
}
