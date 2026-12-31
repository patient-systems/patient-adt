use argon2::Argon2;
use argon2::password_hash::PasswordHasher;
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();
    let database_url = std::env::var("DATABASE_URL")
        .map_err(|_| "DATABASE_URL must be set to run patient-adt-seed")?;

    let pool = PgPoolOptions::new()
        .max_connections(4)
        .connect(&database_url)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;

    // 1. Seed initial admin user (must change password on first login).
    // Never fall back to a hardcoded password literal in production code.
    let (admin_password, generated_password) = match std::env::var("SEED_ADMIN_PASSWORD") {
        Ok(raw) if !raw.trim().is_empty() => {
            if raw.chars().count() < 8 {
                return Err("SEED_ADMIN_PASSWORD must be at least 8 characters long.".into());
            }
            (raw, false)
        }
        _ => (generate_random_password(20)?, true),
    };

    let admin_exists: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM users WHERE LOWER(username) = 'admin' LIMIT 1")
            .fetch_optional(&pool)
            .await?;

    if admin_exists.is_none() {
        let hash = Argon2::default()
            .hash_password(admin_password.as_bytes())
            .map_err(|e| format!("Argon2 error: {e}"))?
            .to_string();

        sqlx::query(
            r#"
            INSERT INTO users (id, username, full_name, password_hash, role, is_active, must_change_password)
            VALUES ($1, 'admin', 'مدير النظام', $2, 'admin', TRUE, TRUE)
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(hash)
        .execute(&pool)
        .await?;
        println!(
            "Seeded default admin user: username='admin' (must change password on first login)."
        );
        if generated_password {
            println!("Generated one-time admin password (save now): {admin_password}");
        }
    } else {
        println!("Admin user already exists; skipping.");
    }

    // 2. Seed Departments (Arabic realistic hospital departments).
    let departments = [
        ("ER", "الطوارئ والاستقبال"),
        ("IM", "الباطنة العامة"),
        ("GS", "الجراحة العامة"),
        ("PED", "الأطفال"),
        ("OBG", "النساء والتوليد"),
        ("ORTH", "العظام"),
        ("CARD", "القلب والأوعية الدموية"),
        ("ICU", "العناية المركزة"),
        ("NICU", "حضانة الأطفال المبتسرين"),
        ("NEU", "المخ والأعصاب"),
        ("ENT", "الأنف والأذن والحنجرة"),
        ("OPH", "العيون"),
    ];
    for (code, name) in departments {
        sqlx::query(
            r#"
            INSERT INTO departments (id, code, name, is_active)
            VALUES ($1, $2, $3, TRUE)
            ON CONFLICT (UPPER(code)) DO NOTHING
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(code)
        .bind(name)
        .execute(&pool)
        .await?;
    }

    // 3. Seed Diagnoses (common ICD-style hospital codes + Arabic labels).
    let diagnoses = [
        ("J18", "التهاب رئوي حاد"),
        ("I10", "ارتفاع ضغط الدم"),
        ("E11", "داء السكري من النوع الثاني"),
        ("K35", "التهاب الزائدة الدودية الحاد"),
        ("I21", "احتشاء حاد بعضلة القلب"),
        ("A09", "نزلة معوية حادة"),
        ("S72", "كسر بعظمة الفخذ"),
        ("O80", "ولادة طبيعية"),
        ("O82", "ولادة قيصرية"),
        ("R10", "ألم حاد بالبطن"),
        ("R07", "ألم بالصدر"),
        ("N20", "حصوات الكلى والمسالك البولية"),
        ("J45", "ربو شعبي حاد"),
        ("S06", "إصابة بالرأس / ارتجاج"),
    ];
    for (code, name) in diagnoses {
        sqlx::query(
            r#"
            INSERT INTO diagnoses (id, code, name, is_active)
            VALUES ($1, $2, $3, TRUE)
            ON CONFLICT (UPPER(code)) DO NOTHING
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(code)
        .bind(name)
        .execute(&pool)
        .await?;
    }

    // 4. Seed Admission Types.
    let admission_types = ["طوارئ", "داخلي", "عناية مركزة", "عمليات جراحية", "ملاحظة"];
    for name in admission_types {
        sqlx::query(
            r#"
            INSERT INTO admission_types (id, name, is_active)
            VALUES ($1, $2, TRUE)
            ON CONFLICT (LOWER(name)) DO NOTHING
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(name)
        .execute(&pool)
        .await?;
    }

    // 5. Seed Addresses (sample Egyptian governorates/districts).
    let addresses = [
        "القاهرة - مدينة نصر",
        "القاهرة - مصر الجديدة",
        "القاهرة - المعادي",
        "القاهرة - شبرا",
        "الجيزة - الدقي",
        "الجيزة - المهندسين",
        "الجيزة - الهرم",
        "الإسكندرية - سيدي جابر",
        "الدقهلية - المنصورة",
        "الشرقية - الزقازيق",
        "القليوبية - بنها",
        "الغربية - طنطا",
    ];
    for name in addresses {
        sqlx::query(
            r#"
            INSERT INTO addresses (id, name, is_active)
            VALUES ($1, $2, TRUE)
            ON CONFLICT (LOWER(name)) DO NOTHING
            "#,
        )
        .bind(Uuid::new_v4())
        .bind(name)
        .execute(&pool)
        .await?;
    }

    println!("Database seed completed cleanly.");
    Ok(())
}

/// Generates a cryptographically secure random password using OS CSPRNG without modulo bias.
fn generate_random_password(length: usize) -> Result<String, Box<dyn std::error::Error>> {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
    let limit = (256 / ALPHABET.len()) * ALPHABET.len();
    let mut out = String::with_capacity(length);
    let mut buf = [0u8; 64];

    while out.len() < length {
        getrandom::fill(&mut buf).map_err(|e| format!("CSPRNG error: {e}"))?;
        for &b in &buf {
            if (b as usize) < limit {
                out.push(ALPHABET[b as usize % ALPHABET.len()] as char);
                if out.len() == length {
                    break;
                }
            }
        }
    }
    Ok(out)
}
