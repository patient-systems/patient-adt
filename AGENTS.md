# AGENTS.md — إرشادات العمل داخل `patient-adt`

- **اللغة والاتجاه:** واجهة المستخدم عربية فقط (`dir="rtl"`) باستخدام خصائص CSS المنطقية (`inline-start`/`inline-end`) والخط المحلي المدمج (`@fontsource/ibm-plex-sans-arabic`) دون CDN خارجي.
- **التسمية:** `دخول وخروج المرضى` في النصوص المرئية للمستخدم، و`patient-adt` في الملفات والحزم والخدمات وAPI.
- **مصدر الحقيقة:** لا تنسخ قوائم ملفات أو توقيعات دوال أو متغيرات بيئة داخل Markdown؛ اربط مباشرةً بالملفات القانونية (`.env.example`، `docs/RUNBOOK.md`).
- **الطبقات:** `handlers` ← `services` ← `repositories` داخل `crates/server`. العقد المشترك والأخطاء الموحّدة في `crates/shared`.
- **الثوابت الحرجة:**
  - استعلامات SQLx يجب أن تكون static `&'static str` ومعاملات مرتبطة (`$1`, `$2`) فقط — ممنوع دمج نصوص SQL خام.
  - ممنوع تسريب أخطاء SQLx/Rust الخام للعميل؛ استخدم `AppError` بعقد `ApiError` عربي.
  - جميع الأرقام التسلسلية والأختام الزمنية تُولّد على الخادم داخل Transaction بتوقيت UTC.
  - الحذف المنطقي فقط (`deleted_at`) مقيد بـ `admin` مع سبب إلغاء؛ ممنوع الحذف الفعلي للمرضى أو الحجوزات.
  - جميع الأكواد الخاصة بـ Windows تبقى خلف `#[cfg(windows)]`.
  - تبقى صلاحيات Tauri v2 في `apps/client/src-tauri/capabilities/default.json` عند الحد الأدنى.
- **أوامر التحقق قبل إنهاء أي تعديل:**
  - `cargo fmt --all --check`
  - `cargo clippy --workspace --all-targets -- -D warnings`
  - `cargo test --workspace`
  - `cd apps/client && npm run typecheck && npm run build`
