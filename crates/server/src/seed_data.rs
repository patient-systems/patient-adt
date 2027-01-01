use sqlx::PgConnection;
use uuid::Uuid;

/// Seeds realistic Arabic starter master data idempotently on an open connection or transaction.
pub async fn seed_starter_master_data(conn: &mut PgConnection) -> Result<(), sqlx::Error> {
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
        .execute(&mut *conn)
        .await?;
    }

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
        .execute(&mut *conn)
        .await?;
    }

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
        .execute(&mut *conn)
        .await?;
    }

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
        .execute(&mut *conn)
        .await?;
    }

    Ok(())
}
