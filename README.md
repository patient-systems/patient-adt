# دخول وخروج المرضى (`patient-adt`)

نظام سطح مكتب عربي بالكامل (RTL) لإدارة دخول وخروج المرضى في المستشفيات عبر الشبكة المحلية (LAN)، مبني كـ **Cargo Workspace** يضم خادم Rust مركزي (Axum + SQLx + PostgreSQL) وتطبيق عميل Tauri v2 (React + TypeScript).

- **الاسم الظاهر للمستخدم:** `دخول وخروج المرضى`
- **الاسم التقني الداخلي:** `patient-adt`
- **صفحة التحميل الرسمية:** [patient-systems.github.io/patient-adt](https://patient-systems.github.io/patient-adt/)
- **الوثائق التشغيلية والمعمارية:** راجع [ARCHITECTURE.md](./ARCHITECTURE.md) و[دليل التشغيل](./docs/RUNBOOK.md) و[سجل الإصدارات](./CHANGELOG.md) و[AGENTS.md](./AGENTS.md).

## المتطلبات المحلية للتطوير

- Rust المثبّت في [`rust-toolchain.toml`](./rust-toolchain.toml)
- Node.js المثبّت في [`.nvmrc`](./.nvmrc) مع `npm`
- PostgreSQL (للتشغيل الفعلي فقط؛ لا يلزم وجود قاعدة بيانات حية وقت التجميع)
- على Linux لبناء Tauri: حزم `webkit2gtk-4.1` و`libappindicator3` و`librsvg2`

## الإعداد والتشغيل المحلي

1. انسخ [`.env.example`](./.env.example) إلى `.env` واضبط `DATABASE_URL` (وتعرّف على بقية المتغيرات عبر التعليقات داخل الملف نفسه).
2. شغّل سكريبت التهيئة والبيانات التجريبية المنفصل مرة واحدة:
   ```bash
   cargo run -p patient-adt-server --bin patient-adt-seed
   ```
3. شغّل الخادم المركزي محليًا (يعمل كعملية طرفية تلقائيًا على macOS/Linux وWindows بدون `--service`):
   ```bash
   cargo run -p patient-adt-server --bin patient-adt-server
   ```
4. شغّل واجهة العميل:
   ```bash
   cd apps/client
   npm ci
   npm run tauri dev
   ```
   أو لمعاينة الواجهة فقط داخل المتصفح:
   ```bash
   cd apps/client
   npm run dev
   ```

## أوامر التحقق والاختبارات

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

cd apps/client
npm run typecheck
npm run build
```

## الإنتاج والنشر

لخطوات تثبيت PostgreSQL، تسجيل `patient-adt-server.exe` كخدمة Windows، قواعد الجدار الناري، استعادة نسخ `pg_dump`، وإصدار التحديثات الموقّعة، راجع [docs/RUNBOOK.md](./docs/RUNBOOK.md).
