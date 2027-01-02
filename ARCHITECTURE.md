# المعمارية والثوابت الأساسية (`patient-adt`)

## حدود النظام

يتكوّن النظام من ثلاثة أجزاء داخل Cargo Workspace واحد (Modular Monolith بدون Microservices أو Docker إلزامي):

```text
[Tauri v2 Client(s): React + TS]
       │  HTTP JSON (/api/v1/*) + X-Client-Version + Idempotency-Key
       │  UDP LAN Broadcast / Probe (auto-discovery)
       │  HTTP Signed Updates (/updates/latest.json + /updates/files/*)
       ▼
[patient-adt-server: Axum + SQLx]  (headless Windows Service on central LAN PC)
       │  Parameterized runtime-bound SQLx queries (UTC session timezone)
       ▼
[PostgreSQL]  (embedded migrations on startup, automated pg_dump backups)
```

داخل الخادم، تُفرض طبقية: `handlers` (HTTP فقط) ← `services` (قواعد العمل والتحقق) ← `repositories` (SQLx وقاعدة البيانات). تُشارك العقود والأنواع و`ApiError` الموحّد عبر `crates/shared`.

## الثوابت المعمارية (Invariants)

1. **توليد المعرّفات والأختام الزمنية على الخادم داخل Transaction:** يُولَّد الرقم الطبي ورقم الدخول تسلسليًا داخل معاملة PostgreSQL لمنع التكرار تحت الطلبات المتزامنة.
2. **التوقيت العالمي UTC للتخزين:** تُحفظ جميع الطوابع الزمنية كـ `TIMESTAMPTZ` مع فرض `SET TIME ZONE 'UTC'` لكل اتصال، ويُحوّل التوقيت للمنطقة المحلية عند العرض أو الطباعة فقط.
3. **منع الحفظ المكرر (Idempotency):** يرسل العميل ترويسة `Idempotency-Key` (UUID) فريدة لكل جلسة نموذج تسجيل؛ يقفل الخادم المفتاح داخل المعاملة ويتحقق من بصمة الطلب ويعيد السجل نفسه بدل إنشاء حجز مكرر.
4. **الحذف المنطقي فقط (Soft Delete):** لا تُحذف سجلات المرضى أو الحجوزات فعليًا؛ تُؤرشف عبر `deleted_at` للمسؤولين فقط مع إلزامية ذكر سبب الإلغاء.
5. **عقد أخطاء موحّد:** لا تُسرّب أخطاء SQLx أو Rust الخام إلى واجهة المستخدم؛ تُسجّل التفاصيل داخليًا وتُعاد رسالة عربية آمنة مع `code`.
6. **PostgreSQL على الجهاز المركزي:** لا يدعم النظام مشاركة ملفات SQLite عبر الشبكة (SMB). في مثبّت Windows الموحّد تُحزم نسخة محمولة معزولة من PostgreSQL؛ راجع [ADR 004](./docs/adr/004-portable-postgres-and-first-run-wizard.md) و[دليل التشغيل](./docs/RUNBOOK.md).
7. **إعداد أولي آمن داخل التطبيق:** عند خلو جدول `users` يعلن `/api/v1/health` عن `setup_required: true` ويعرض العميل معالج الإعداد الأولي (محمي بـ `pg_advisory_xact_lock` ويُقفل بعد إنشاء أول مستخدم).
8. **توافق الإصدارات:** تمر مسارات `/api/v1/*` المحمية عبر حارس `X-Client-Version`. العملاء الأقدم من `MIN_SUPPORTED_CLIENT_VERSION` (في [`.env.example`](./.env.example)) يتلقون `426 Upgrade Required`، والعملاء المدعومون الأقدم من إصدار الخادم يتلقون إشعار تحديث غير مُعطّل.
9. **حماية تسجيل الدخول والصيانة الدورية:** يخضع `/api/v1/auth/login` لتقييد معدل المحاولات الفاشلة لكل مستخدم وعنوان عميل (`429`)، وتعمل مهمة صيانة دورية لتنظيف الجلسات المنتهية ومفاتيح `idempotency_keys` القديمة دون المساس بسجلات المرضى أو الحجوزات، كما تُدوَّر ملفات السجلات وتُحذف القديمة تلقائيًا.

## الاكتشاف الذاتي على الشبكة المحلية

1. **المسار السريع:** يتصل العميل بآخر نقطة نهاية مخزّنة محليًا.
2. **الاكتشاف التلقائي:** عند غياب أو تعطل العنوان المخزّن، يرسل العميل طلب UDP broadcast/probe ويستمع لإعلان الخادم ويحدّث العنوان تلقائيًا في الخلفية.
3. **الإدخال اليدوي الاحتياطي:** يتيح مربع إعدادات الاتصال إدخال اسم الجهاز أو عنوان IP يدويًا للشبكات المقسّمة (VLAN) التي تحجب البث.

## التحديثات الموقّعة دون إنترنت (Offline LAN)

يعتمد العميل على `tauri-plugin-updater` بتوقيعات رقمية (Ed25519) مع تفعيل `dangerousInsecureTransportProtocol` لدعم HTTP داخل الشبكة المحلية. يقرأ الخادم ملف `updates/latest.json` ويعيد كتابة روابط التحميل ديناميكيًا لتشير إلى عنوان الخادم نفسه (من `Host` أو `UPDATES_PUBLIC_BASE_URL`) قبل بث الملفات للعميل.
