# دليل التشغيل والصيانة (`patient-adt`)

مرجع عملي لتشغيل النظام في بيئة المستشفى على Windows 10/11. لأسماء وتفاصيل متغيرات البيئة راجع [`.env.example`](../.env.example) كمصدر وحيد للحقيقة.

## 1. تثبيت الخادم لأول مرة (دون إنترنت بالكامل وبلا نوافذ PowerShell)

الطريقة الموصى بها لمعظم المستشفيات والعيادات:

1. حمّل **`patient-adt-server-setup.exe`** من إصدار GitHub على الجهاز المركزي وشغّله بنقرة مزدوجة (بصلاحيات Administrator).
2. يتولى المعالج بصمت تام (دون فتح أي نافذة PowerShell أو طلب كلمة مرور قاعدة بيانات):
   - تثبيت مكتبة Visual C++ Runtime فقط إذا كانت مفقودة.
   - تهيئة عنقود **PostgreSQL 16 محمول ومعزول** داخل `C:\ProgramData\patient-adt\pgdata` على المنفذ **`5439`** كخدمة `patient-adt-postgres` (لا يتعارض مع أي PostgreSQL آخر على `5432`).
   - حفظ الإعدادات والأسرار داخل `C:\ProgramData\patient-adt\.env` (محمية لـ `SYSTEM` و`Administrators` دون الكتابة فوقها عند الترقية).
   - تسجيل خدمة `patient-adt-server` مع إعادة التشغيل التلقائي (معتمدة على خدمة قاعدة البيانات) وفتح قواعد الجدار الناري للشبكة المحلية (`LocalSubnet`) على جميع تصنيفات الشبكة (`Private`/`Domain`/`Public`)، وفحص `/api/v1/health`.
3. بعد اكتمال التثبيت، افتح تطبيق **«دخول وخروج المرضى»** على الجهاز نفسه أو أي جهاز استقبال؛ سيظهر **معالج الإعداد الأولي** تلقائيًا لاختيار **اسم المستشفى** وإنشاء **حساب مدير النظام الأول** بكلمة المرور التي تختارها.

### العمل دون إنترنت (Offline)
- **الخادم (`patient-adt-server-setup.exe`):** يتضمن حزمة PostgreSQL 16 المحمولة الرسمية و`vc_redist.x64.exe` داخل الحزمة، ولا يحتاج إنترنت أثناء التثبيت أو التشغيل.
- **العميل (مثبّت Windows EXE):** يتضمن الخطوط العربية و**Edge WebView2 Offline Installer** (بوضع عرض التقدم/الأخطاء إن احتاج النظام لتثبيته)، ولا يحتاج إنترنت حتى على أجهزة Windows 10 القديمة.
- عند إزالة تثبيت الخادم، تُحذف الخدمات وقواعد الجدار الناري فقط بينما تبقى بيانات PostgreSQL و`.env` والنسخ الاحتياطية محفوظةً داخل `C:\ProgramData\patient-adt\`.

## 2. التثبيت اليدوي أو عبر سكريبت (للبيئات المدارة)

للبيئات التي تدير PostgreSQL مركزيًا أو للترقية دون إعادة تنزيل حزمة PostgreSQL:

1. ضع الملفات المنفصلة للخادم في مجلد واحد، انسخ [`.env.example`](../.env.example) إلى `.env` واضبط `DATABASE_URL` و`PG_DUMP_PATH`.
2. شغّل `patient-adt-seed.exe` عند الحاجة (أو استخدم معالج الإعداد الأولي من تطبيق العميل)، ثم سجّل الخدمة عبر `install-server-service.ps1`.
3. تحقق من صحة الخادم (باستبدال المنفذ بقيمة `PORT` في `.env`):
   ```powershell
   Invoke-RestMethod http://127.0.0.1:<PORT>/api/v1/health
   ```

## 3. قواعد الإصدارات والتحديثات الموقّعة

مصدر الحقيقة الوحيد لخطوات البناء والتوقيع والمخرجات هو [`.github/workflows/release.yml`](../.github/workflows/release.yml)، وسجل التغييرات هو [`CHANGELOG.md`](../CHANGELOG.md). القواعد الثابتة عند قطع أي إصدار جديد:

1. **مفاتيح التوقيع (مرة واحدة فقط):** يُولّد زوج مفاتيح Tauri خارج المستودع (`npx tauri signer generate`)؛ يُحفظ المفتاح العام فقط في إعدادات المُحدِّث بالعميل، وتُخزَّن المفاتيح السرية في GitHub Actions Secrets دون إضافتها إلى Git أبدًا. احتفظ بنسخة احتياطية آمنة للمفتاح الخاص وكلمة مروره لأن فقدانهما يمنع الأجهزة المثبتة من قبول أي تحديثات لاحقة.
2. **توحيد رقم الإصدار:** يجب أن يتطابق رقم الإصدار عبر جميع ملفات الإصدار (`Cargo.toml`، `apps/client/package.json`، و`apps/client/src-tauri/tauri.conf.json`) مع وسم Git بصيغة `vX.Y.Z` (يفشل سير عمل الإصدار تلقائيًا عند أي اختلاف).
3. **إطلاق الإصدار:** ادفع الوسم `vX.Y.Z` إلى GitHub (أو شغّل Workflow الإصدار يدويًا عبر `workflow_dispatch`) ليُبنى ويُوقَّع الإصدار ويُنشر تلقائيًا فور اكتمال رفع جميع الملفات وتحديث روابط `latest.json`، ثم تُحدَّث صفحة التحميل الرسمية (`gh-pages`) وتُنشر تلقائيًا دون أي تعديل يدوي. أضف ملخص التغييرات الثابتة في [`CHANGELOG.md`](../CHANGELOG.md).
4. **النشر دون إنترنت داخل المستشفى:**
   - انسخ `latest.json` وحزم التحديث الموقّعة إلى `UPDATES_DIR` على الجهاز المركزي (يعيد الخادم كتابة الروابط ديناميكيًا).
   - إذا تغيّر إصدار الخادم: أوقف الخدمة، تحقّق من بصمات SHA-256، استبدل الثنائي، ثم شغّل الخدمة (تعمل الهجرات تلقائيًا عند الإقلاع).
   - عند وجود تغيير كاسر للتوافق فقط: ارفع `MIN_SUPPORTED_CLIENT_VERSION` في `.env` قبل إعادة تشغيل الخادم.

## 4. استعادة نسخة احتياطية (`pg_dump`)

1. أوقف خدمة الخادم مؤقتًا: `Stop-Service patient-adt-server`.
2. استعد الملف (Custom format `.dump`):
   ```powershell
   & "C:\Program Files\patient-adt-server\pgsql\bin\pg_restore.exe" `
     --clean --if-exists --no-owner --no-privileges `
     --host 127.0.0.1 --port 5439 --username patient_adt --dbname patient_adt `
     "C:\ProgramData\patient-adt\backups\patient-adt_YYYYMMDD_HHMMSSZ.dump"
   ```
   *(استخدم منفذ `5432` ومسار PostgreSQL الخارجي إذا كنت لا تستخدم العنقود المضمّن.)*
3. أعد تشغيل الخدمة: `Start-Service patient-adt-server` ثم تحقق من `/api/v1/health`.

## 5. فحص السجلات واستكشاف الأعطال

- **سجل تثبيت الخادم:** `C:\ProgramData\patient-adt\logs\setup.log`.
- **سجلات الخادم:** ملفات JSON متداورة يوميًا داخل `LOGS_DIR` (افتراضيًا `C:\ProgramData\patient-adt\logs\`) باسم `patient-adt-server.log.*`.
- **سجلات العميل:** داخل مجلد سجلات التطبيق (`%LOCALAPPDATA%\com.hospital.patient-adt\logs\`) إضافةً إلى الأخطاء المُرسلة إلى الخادم.
- **حالة الخدمة:** `Get-Service patient-adt-server` وEvent Viewer عند فشل الإقلاع.
