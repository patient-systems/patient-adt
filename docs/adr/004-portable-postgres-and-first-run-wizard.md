# ADR 004: عزل PostgreSQL 16 المحمول ومعالج الإعداد الأولي داخل التطبيق

- **الحالة:** مقبول
- **التاريخ:** 2027-01-01
- **يبني على:** [ADR 001](./001-rust-tauri-postgres.md) و[ADR 002](./002-lan-auto-discovery.md)

## السياق

كشف الاختبار الفعلي على أجهزة Windows 10/11 عن أربع مشكلات في تجربة المستخدم عند التثبيت والتشغيل الأول:
1. مثبّت EnterpriseDB التفاعلي لـ PostgreSQL (`postgresql-16.exe --mode unattended`) يبطئ التثبيت ويُعلّق دون شريط تقدم داخل نافذة PowerShell ظاهرة، ويضيع كلمة مرور `postgres` العشوائية إذا أُغلق التثبيت قبل حفظ `.env`، فيسأل المستخدم عنها في المحاولة التالية.
2. توليد كلمة مرور عشوائية لمدير النظام وطباعتها في PowerShell يربك المستخدم غير التقني عند فتح واجهة تسجيل الدخول.
3. قواعد جدار ناري مقيّدة بـ `Private,Domain` تحجب الاكتشاف والاتصال عندما يصنّف Windows شبكة المستشفى كـ `Public`.
4. غياب `bundle.windows.nsis.installerIcon` أظهر أيقونة NSIS الافتراضية على ملف المثبّت، ووضع `webviewInstallMode.silent = true` أخفى أخطاء تثبيت WebView2 على بعض الأجهزة.

## القرار

1. **إبقاء PostgreSQL لكن كحزمة محمولة معزولة (Private Cluster):** استبدال مثبّت EDB بمقتطف الحزمة الرسمية المحمولة (`bin/` + `lib/` + `share/` فقط دون pgAdmin أو StackBuilder) مع `vc_redist.x64.exe` (يُثبّت فقط عند غياب `vcruntime140_1.dll`). يعمل الكلستر الخاص تحت `C:\ProgramData\patient-adt\pgdata` على المنفذ المعزول **`5439`** كخدمة Windows باسم `patient-adt-postgres` بصلاحيات `NETWORK SERVICE` (دون أي تعارض مع أي PostgreSQL آخر على `5432`).
2. **تثبيت صامت تمامًا دون نوافذ طرفية:** تشغيل `setup-server.ps1` عبر `runhidden` مع حفظ الأسرار داخل `ProgramData\patient-adt` (بصلاحيات `SYSTEM` و`Administrators` باستخدام SIDs متوافقة مع كل لغات Windows) قبل `initdb.exe`، وتسجيل التفاصيل في `logs\setup.log`.
3. **معالج الإعداد الأولي داخل التطبيق:** يعيد `/api/v1/health` حقل `setup_required` عند خلو جدول `users`؛ فيعرض العميل معالجًا عربيًا لاختيار اسم المستشفى وحساب مدير النظام الأول وتُحفظ البيانات عبر `POST /api/v1/setup/initialize` المحمي بقفل معاملة `pg_advisory_xact_lock` ليُقفل تلقائيًا بعد أول استخدام.
4. **شبكة ومثبّت بمستوى تجاري:** فتح قواعد الجدار الناري بـ `-RemoteAddress LocalSubnet -Profile Any`، وتطوير الاكتشاف ليشمل بث الشبكة الفرعية `/24` والاستماع السلبي للإعلانات، وتعيين `installerIcon`/`uninstallerIcon` في NSIS، وتغيير `webviewInstallMode.silent` إلى `false`.

## الآثار

ينخفض زمن تثبيت الخادم من دقائق طويلة وتعليق محتمل إلى ثوانٍ معدودة دون أي نافذة PowerShell أو أسئلة تقنية أو كلمات مرور ضائعة، مع الحفاظ الكامل على مزايا PostgreSQL وتوافق التحديثات دون إنترنت.
