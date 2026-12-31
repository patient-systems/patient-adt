use patient_adt_shared::{AppSettingsDto, PrintMode};
use sqlx::{FromRow, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
struct SettingsRow {
    hospital_name: String,
    show_hospital_name_on_login: bool,
    default_print_mode: String,
    updated_at: OffsetDateTime,
}

impl SettingsRow {
    fn to_dto(&self) -> AppSettingsDto {
        AppSettingsDto {
            hospital_name: self.hospital_name.clone(),
            show_hospital_name_on_login: self.show_hospital_name_on_login,
            default_print_mode: PrintMode::from_db_str(&self.default_print_mode),
            updated_at: self.updated_at,
        }
    }
}

pub async fn get_settings(pool: &PgPool) -> Result<AppSettingsDto, sqlx::Error> {
    let row = sqlx::query_as::<_, SettingsRow>(
        r#"
        SELECT hospital_name, show_hospital_name_on_login, default_print_mode, updated_at
        FROM app_settings
        WHERE id = 1
        "#,
    )
    .fetch_one(pool)
    .await?;
    Ok(row.to_dto())
}

pub async fn update_settings(
    pool: &PgPool,
    hospital_name: &str,
    show_hospital_name_on_login: bool,
    default_print_mode: PrintMode,
    actor_id: Uuid,
) -> Result<AppSettingsDto, sqlx::Error> {
    let row = sqlx::query_as::<_, SettingsRow>(
        r#"
        UPDATE app_settings
        SET
            hospital_name = $1,
            show_hospital_name_on_login = $2,
            default_print_mode = $3,
            updated_by = $4,
            updated_at = NOW()
        WHERE id = 1
        RETURNING hospital_name, show_hospital_name_on_login, default_print_mode, updated_at
        "#,
    )
    .bind(hospital_name)
    .bind(show_hospital_name_on_login)
    .bind(default_print_mode.as_db_str())
    .bind(actor_id)
    .fetch_one(pool)
    .await?;
    Ok(row.to_dto())
}
