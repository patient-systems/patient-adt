# دليل التشغيل والصيانة (`patient-adt`)

مرجع عملي لتشغيل النظام في بيئة المستشفى على Windows 10/11. لأسماء وتفاصيل متغيرات البيئة راجع [`.env.example`](../.env.example) كمصدر وحيد للحقيقة.

## 1. تثبيت الخادم لأول مرة (الطريقة الموصى بها)

ضع ملفات إصدار الخادم (`patient-adt-server.exe`، `patient-adt-seed.exe`، `setup-server.ps1`، `install-server-service.ps1`، و`uninstall-server-service.ps1`) في مجلد واحد على الجهاز المركزي (مثلاً `C:\patient-adt-server\`).

- **للتثبيت دون إنترنت بالكامل:** ضع أيضًا مثبّت PostgreSQL الرسمي لويندوز (`postgresql-*.exe`) في نفس المجلد قبل التشغيل.
- شغّل PowerShell بصلاحيات Administrator ثم نفّذ:
  ```powershell
  .\setup-server.ps1
  ```
- يتولى السكريبت تلقائيًا: العثور على PostgreSQL (أو تثبيته بصمت من الملف المرفق)، إنشاء المستخدم وقاعدة البيانات بكلمة مرور عشوائية قوية، توليد `.env` (دون الكتابة فوق ملف موجود)، تشغيل `patient-adt-seed.exe`، تسجيل خدمة Windows مع إعادة التشغيل التلقائي وقواعد الجدار الناري (`Private,Domain`)، وفحص `/api/v1/health`.
- احفظ كلمة مرور حساب `admin` الأولية التي تظهر **مرة واحدة** عند انتهاء الإعداد؛ يُجبر النظام على تغييرها عند أول دخول.

### ملاحظات العمل دون إنترنت (Offline)
- واجهة العميل والخطوط العربية والخادم وتحديثات LAN تعمل دون إنترنت بالكامل.
- **PostgreSQL** يُثبَّت منفصلًا أو يُوضع مثبّته بجانب `setup-server.ps1` (ليس مدمجًا داخل ثنائي Rust).
- **WebView2** متوفر افتراضيًا في Windows 11 ونسخ Windows 10 المحدّثة؛ أما أجهزة Windows 10 القديمة جدًا دون WebView2 فقد تتطلب إنترنت وقت أول تثبيت للعميل ما لم يُغيّر وضع `webviewInstallMode` إلى `offlineInstaller` (يزيد حجم المثبّت بنحو 127 MB).

## 2. التثبيت اليدوي للخادم (للبيئات التي تدير PostgreSQL مركزيًا)

إذا كانت لديك قاعدة بيانات PostgreSQL مدارة مسبقًا ولا تريد استخدام `setup-server.ps1`:

1. أنشئ المستخدم وقاعدة البيانات (`patient_adt`) في PostgreSQL.
2. انسخ [`.env.example`](../.env.example) إلى `.env` واضبط `DATABASE_URL` و`PG_DUMP_PATH` ومجلدات `LOGS_DIR` و`BACKUP_DIR` و`UPDATES_DIR`.
3. شغّل `.\patient-adt-seed.exe` مرة واحدة (مع `SEED_ADMIN_PASSWORD` عند الحاجة).
4. شغّل `.\install-server-service.ps1 -ServerExe "C:\patient-adt-server\patient-adt-server.exe"` بصلاحيات Administrator.
5. تحقق من صحة الخادم (باستبدال المنفذ بقيمة `PORT` في `.env`):
   ```powershell
   Invoke-RestMethod http://127.0.0.1:<PORT>/api/v1/health
   ```

## 3. قواعد الإصدارات والتحديثات الموقّعة

مصدر الحقيقة الوحيد لخطوات البناء والتوقيع والمخرجات هو [`.github/workflows/release.yml`](../.github/workflows/release.yml)، وسجل التغييرات هو [`CHANGELOG.md`](../CHANGELOG.md). القواعد الثابتة عند قطع أي إصدار جديد:

1. **مفاتيح التوقيع (مرة واحدة فقط):** يُولّد زوج مفاتيح Tauri خارج المستودع (`npx tauri signer generate`)؛ يُحفظ المفتاح العام فقط في إعدادات المُحدِّث بالعميل، وتُخزَّن المفاتيح السرية في GitHub Actions Secrets دون إضافتها إلى Git أبدًا. احتفظ بنسخة احتياطية آمنة للمفتاح الخاص وكلمة مروره لأن فقدانهما يمنع الأجهزة المثبتة من قبول أي تحديثات لاحقة.
2. **توحيد رقم الإصدار:** يجب أن يتطابق رقم الإصدار عبر جميع ملفات الإصدار (`Cargo.toml`، `apps/client/package.json`، و`apps/client/src-tauri/tauri.conf.json`) مع وسم Git بصيغة `vX.Y.Z` (يفشل سير عمل الإصدار تلقائيًا عند أي اختلاف).
3. **إطلاق الإصدار:** ادفع الوسم `vX.Y.Z` إلى GitHub (أو شغّل Workflow الإصدار يدويًا عبر `workflow_dispatch`) لإنتاج إصدار **Draft** موقّع للويندوز. أضف ملخص التغييرات الثابتة في [`CHANGELOG.md`](../CHANGELOG.md).
4. **النشر دون إنترنت داخل المستشفى:**
   - انسخ `latest.json` وحزم التحديث الموقّعة إلى `UPDATES_DIR` على الجهاز المركزي (يعيد الخادم كتابة الروابط ديناميكيًا).
   - إذا تغيّر إصدار الخادم: أوقف الخدمة، تحقّق من بصمات SHA-256، استبدل الثنائي، ثم شغّل الخدمة (تعمل الهجرات تلقائيًا عند الإقلاع).
   - عند وجود تغيير كاسر للتوافق فقط: ارفع `MIN_SUPPORTED_CLIENT_VERSION` في `.env` قبل إعادة تشغيل الخادم.

## 4. استعادة نسخة احتياطية (`pg_dump`)

1. أوقف خدمة الخادم مؤقتًا: `Stop-Service patient-adt-server`.
2. استعد الملف (Custom format `.dump`):
   ```powershell
   & "C:\Program Files\PostgreSQL\<version>\bin\pg_restore.exe" `
     --clean --if-exists --no-owner --no-privileges `
     --host 127.0.0.1 --port 5432 --username patient_adt --dbname patient_adt `
     "C:\patient-adt-server\backups\patient-adt_YYYYMMDD_HHMMSSZ.dump"
   ```
3. أعد تشغيل الخدمة: `Start-Service patient-adt-server` ثم تحقق من `/api/v1/health`.

## 5. فحص السجلات واستكشاف الأعطال

- **سجلات الخادم:** ملفات JSON متداورة يوميًا داخل `LOGS_DIR` باسم `patient-adt-server.log.*`.
- **سجلات العميل:** داخل مجلد سجلات التطبيق (`%LOCALAPPDATA%\com.hospital.patient-adt\logs\`) إضافةً إلى الأخطاء المُرسلة إلى الخادم.
- **حالة الخدمة:** `Get-Service patient-adt-server` وEvent Viewer عند فشل الإقلاع.
