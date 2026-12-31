# دليل التشغيل والصيانة (`patient-adt`)

مرجع عملي لتشغيل النظام في بيئة المستشفى على Windows 10/11. لأسماء وتفاصيل متغيرات البيئة راجع [`.env.example`](../.env.example) كمصدر وحيد للحقيقة.

## 1. تثبيت PostgreSQL على الجهاز المركزي

1. ثبّت PostgreSQL (16 أو أحدث) على الجهاز المركزي.
2. أنشئ مستخدمًا وقاعدة بيانات مخصصة:
   ```sql
   CREATE USER patient_adt WITH PASSWORD 'STRONG_PASSWORD';
   CREATE DATABASE patient_adt OWNER patient_adt;
   ```
3. سجّل المسار الكامل لأداة `pg_dump.exe` (عادةً داخل `C:\Program Files\PostgreSQL\<version>\bin\pg_dump.exe`) لاستخدامه في `PG_DUMP_PATH` داخل `.env` إذا لم يكن ضمن `PATH`.

## 2. إعداد الخادم كخدمة Windows

1. ضع الملفات التالية في مجلد واحد على الجهاز المركزي (مثلاً `C:\patient-adt-server\`):
   - `patient-adt-server.exe`
   - `patient-adt-seed.exe`
   - `install-server-service.ps1` و`uninstall-server-service.ps1`
2. انسخ `.env.example` إلى `C:\patient-adt-server\.env` واضبط `DATABASE_URL` و`PG_DUMP_PATH` ومجلدات `LOGS_DIR` و`BACKUP_DIR` و`UPDATES_DIR`.
3. شغّل التهيئة الأولية والبيانات الأساسية مرة واحدة (مع تعيين `SEED_ADMIN_PASSWORD` عند الحاجة):
   ```powershell
   .\patient-adt-seed.exe
   ```
   سيُنشأ حساب `admin` ويُجبر النظام على تغيير كلمة المرور عند أول تسجيل دخول.
4. شغّل PowerShell بصلاحيات Administrator وثبّت الخدمة وقواعد الجدار الناري:
   ```powershell
   .\install-server-service.ps1 -ServerExe "C:\patient-adt-server\patient-adt-server.exe"
   ```
   يفعّل السكريبت إعادة التشغيل التلقائي بعد 5 ثوانٍ عند أي عطل ويفتح منافذ TCP (HTTP) وUDP (الاكتشاف التلقائي) على شبكات `Private,Domain` فقط.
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
