#[path = "../seed_data.rs"]
mod seed_data;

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

    // 2. Seed starter Arabic master data idempotently via the shared module.
    let mut conn = pool.acquire().await?;
    seed_data::seed_starter_master_data(&mut conn).await?;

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
