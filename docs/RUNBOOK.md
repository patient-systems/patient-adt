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
5. تحقق من صحة الخادم:
   ```powershell
   Invoke-RestMethod http://127.0.0.1:8080/api/v1/health
   ```

## 3. مفاتيح توقيع التحديثات وإصدار نسخة جديدة

1. لمرة واحدة فقط: ولّد زوج مفاتيح Tauri للتوقيع:
   ```bash
   cd apps/client
   npx tauri signer generate -w ~/.tauri/patient-adt.key
   ```
   - ضع المفتاح العام داخل `plugins.updater.pubkey` في `apps/client/src-tauri/tauri.conf.json`.
   - أضف المفتاح الخاص وكلمة مروره كـ GitHub Secrets باسم `TAURI_SIGNING_PRIVATE_KEY` و`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
2. ارفع رقم الإصدار في `Cargo.toml` و`apps/client/package.json` و`apps/client/src-tauri/tauri.conf.json`.
3. ادفع وسمًا يبدأ بـ `v` (مثل `git tag v0.2.0 && git push origin v0.2.0`).
4. ينتج سير العمل `.github/workflows/release.yml` إصدار Draft يحتوي على ثنائيات الخادم والعميل الموقّعة وملف `latest.json`.
5. للنشر داخل المستشفى دون إنترنت:
   - انسخ `latest.json` وملفات التحديث الموقّعة (`.zip`/`.sig`) إلى مجلد `UPDATES_DIR` على الجهاز المركزي.
   - إذا تغيّر إصدار الخادم نفسه: أوقف خدمة `patient-adt-server`، استبدل `patient-adt-server.exe`، ثم شغّل الخدمة (تُنفَّذ هجرات قاعدة البيانات تلقائيًا عند الإقلاع).
   - إذا كان التحديث كاسرًا للتوافق: حدّث `MIN_SUPPORTED_CLIENT_VERSION` في `.env` قبل إعادة تشغيل الخادم.

## 4. استعادة نسخة احتياطية (`pg_dump`)

1. أوقف خدمة الخادم مؤقتًا: `Stop-Service patient-adt-server`.
2. استعد الملف (Custom format `.dump`):
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
     --clean --if-exists --no-owner --no-privileges `
     --host 127.0.0.1 --port 5432 --username patient_adt --dbname patient_adt `
     "C:\patient-adt-server\backups\patient-adt_YYYYMMDD_HHMMSSZ.dump"
   ```
3. أعد تشغيل الخدمة: `Start-Service patient-adt-server` ثم تحقق من `/api/v1/health`.

## 5. فحص السجلات واستكشاف الأعطال

- **سجلات الخادم:** ملفات JSON متداورة يوميًا داخل `LOGS_DIR` باسم `patient-adt-server.log.*`.
- **سجلات العميل:** داخل مجلد سجلات التطبيق (`%LOCALAPPDATA%\com.hospital.patient-adt\logs\`) إضافةً إلى الأخطاء المُرسلة إلى الخادم.
- **حالة الخدمة:** `Get-Service patient-adt-server` وEvent Viewer عند فشل الإقلاع.
