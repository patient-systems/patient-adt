use crate::national_id::normalize_digits;

pub fn normalize_optional_text(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

pub fn normalize_required_text(value: &str, max_len: usize) -> Result<String, &'static str> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err("هذا الحقل مطلوب.");
    }
    if trimmed.chars().count() > max_len {
        return Err("النص المدخل أطول من الحد المسموح به.");
    }
    Ok(trimmed.to_owned())
}

/// Validates and normalizes phone numbers (allows Egyptian mobile/landline or international `+` format).
pub fn normalize_phone(raw: &str) -> Result<String, &'static str> {
    let stripped = normalize_digits(raw).replace(['-', '(', ')', '.'], "");
    if stripped.is_empty() {
        return Err("رقم الهاتف مطلوب.");
    }
    let digits_only = stripped.strip_prefix('+').unwrap_or(&stripped);
    if !digits_only.bytes().all(|b| b.is_ascii_digit()) {
        return Err("رقم الهاتف يحتوي على رموز غير صالحة.");
    }
    if !(7..=15).contains(&digits_only.len()) {
        return Err("رقم الهاتف يجب أن يتكون من 7 إلى 15 رقمًا.");
    }
    Ok(stripped)
}

pub fn validate_username(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if !(3..=40).contains(&trimmed.len()) {
        return Err("اسم المستخدم يجب أن يكون بين 3 و40 حرفًا.");
    }
    if !trimmed
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'.' | b'-'))
    {
        return Err("اسم المستخدم يجب أن يحتوي على حروف إنجليزية وأرقام فقط.");
    }
    Ok(trimmed)
}

pub fn validate_password(raw: &str) -> Result<(), &'static str> {
    if raw.chars().count() < 8 {
        return Err("كلمة المرور يجب أن لا تقل عن 8 أحرف.");
    }
    if raw.chars().count() > 128 {
        return Err("كلمة المرور طويلة جدًا.");
    }
    Ok(())
}

pub fn validate_code(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 24 {
        return Err("الكود يجب أن يكون بين 1 و24 حرفًا.");
    }
    Ok(trimmed.to_ascii_uppercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_arabic_phone_digits() {
        assert_eq!(
            normalize_phone("٠١٠-١٢٣٤-٥٦٧٨"),
            Ok("01012345678".to_string())
        );
        assert_eq!(
            normalize_phone("+201012345678"),
            Ok("+201012345678".to_string())
        );
        assert!(normalize_phone("123").is_err());
        assert!(normalize_phone("010abc12345").is_err());
    }

    #[test]
    fn validates_usernames_and_passwords() {
        assert_eq!(validate_username("Admin_01"), Ok("admin_01".to_string()));
        assert!(validate_username("ab").is_err());
        assert!(validate_username("مستخدم").is_err());
        assert!(validate_password("short").is_err());
        assert!(validate_password("Str0ngPass!").is_ok());
    }
}
