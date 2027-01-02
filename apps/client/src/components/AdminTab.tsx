import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Building2,
  DatabaseBackup,
  Plus,
  RefreshCw,
  Server,
  Users,
} from "lucide-react";
import type {
  AppSettingsDto,
  CodedMasterItem,
  MasterDataBundle,
  NamedMasterItem,
  PrintMode,
  ServerDiagnosticsDto,
  UserRole,
  UserSummary,
} from "../types/api";
import { formatBytes, formatLocalDateTime } from "../utils/format";

type AdminSection =
  | "general"
  | "departments"
  | "diagnoses"
  | "admission-types"
  | "addresses"
  | "users"
  | "backups";

interface AdminTabProps {
  api: ReturnType<typeof import("../services/api").createApiClient>;
  onSettingsUpdated: (settings: AppSettingsDto) => void;
  onMasterDataChanged: () => Promise<void>;
  onOpenArchivedView: () => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminTab({
  api,
  onSettingsUpdated,
  onMasterDataChanged,
  onOpenArchivedView,
  onNotify,
}: AdminTabProps) {
  const [section, setSection] = useState<AdminSection>("general");
  const [settings, setSettings] = useState<AppSettingsDto | null>(null);
  const [hospitalName, setHospitalName] = useState("");
  const [showOnLogin, setShowOnLogin] = useState(true);
  const [defaultPrintMode, setDefaultPrintMode] = useState<PrintMode>("a4_a5");

  const [diagnostics, setDiagnostics] = useState<ServerDiagnosticsDto | null>(null);
  const [master, setMaster] = useState<MasterDataBundle | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [busy, setBusy] = useState(false);

  // Add/Edit master forms
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("staff");
  const [newUserPassword, setNewUserPassword] = useState("");

  // Edit modals (master data & users)
  const [editingCoded, setEditingCoded] = useState<{
    kind: "departments" | "diagnoses";
    id: string;
    code: string;
    name: string;
    is_active: boolean;
  } | null>(null);
  const [editingNamed, setEditingNamed] = useState<{
    kind: "admission-types" | "addresses";
    id: string;
    name: string;
    is_active: boolean;
  } | null>(null);
  const [editingUser, setEditingUser] = useState<{
    id: string;
    username: string;
    full_name: string;
    role: UserRole;
    is_active: boolean;
    reset_password: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, d, m, u] = await Promise.all([
        api.getSettings(),
        api.getDiagnostics(),
        api.getMasterData(true),
        api.listUsers(),
      ]);
      setSettings(s);
      setHospitalName(s.hospital_name);
      setShowOnLogin(s.show_hospital_name_on_login);
      setDefaultPrintMode(s.default_print_mode);
      setDiagnostics(d);
      setMaster(m);
      setUsers(u);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر تحميل إعدادات النظام.",
        true,
      );
    }
  }, [api, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!editingCoded && !editingNamed && !editingUser) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        setEditingCoded(null);
        setEditingNamed(null);
        setEditingUser(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingCoded, editingNamed, editingUser, busy]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!hospitalName.trim()) {
      onNotify("اسم المستشفى مطلوب.", true);
      return;
    }
    setBusy(true);
    try {
      const updated = await api.updateSettings({
        hospital_name: hospitalName.trim(),
        show_hospital_name_on_login: showOnLogin,
        default_print_mode: defaultPrintMode,
      });
      setSettings(updated);
      onSettingsUpdated(updated);
      onNotify("تم حفظ إعدادات المستشفى بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر حفظ الإعدادات.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunBackup() {
    setBusy(true);
    try {
      await api.runBackupNow();
      onNotify("تم إنشاء نسخة احتياطية جديدة بنجاح.");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "فشل النسخ الاحتياطي.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCoded(kind: "departments" | "diagnoses") {
    if (!newCode.trim() || !newName.trim()) {
      onNotify("يرجى إدخال الكود والاسم معًا.", true);
      return;
    }
    setBusy(true);
    try {
      await api.createCodedMaster(kind, {
        code: newCode.trim(),
        name: newName.trim(),
        is_active: true,
      });
      setNewCode("");
      setNewName("");
      await Promise.all([loadAll(), onMasterDataChanged()]);
      onNotify("تمت إضافة العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر الإضافة.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCodedEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCoded || busy) return;
    if (!editingCoded.code.trim() || !editingCoded.name.trim()) {
      onNotify("الكود والاسم مطلوبان.", true);
      return;
    }
    setBusy(true);
    try {
      await api.updateCodedMaster(editingCoded.kind, editingCoded.id, {
        code: editingCoded.code.trim(),
        name: editingCoded.name.trim(),
        is_active: editingCoded.is_active,
      });
      setEditingCoded(null);
      await Promise.all([loadAll(), onMasterDataChanged()]);
      onNotify("تم تحديث العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleCoded(
    kind: "departments" | "diagnoses",
    item: CodedMasterItem,
  ) {
    if (busy) return;
    setBusy(true);
    try {
      await api.updateCodedMaster(kind, item.id, {
        code: item.code,
        name: item.name,
        is_active: !item.is_active,
      });
      await Promise.all([loadAll(), onMasterDataChanged()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNamed(kind: "admission-types" | "addresses") {
    if (!newName.trim()) {
      onNotify("يرجى إدخال الاسم أولًا.", true);
      return;
    }
    setBusy(true);
    try {
      await api.createNamedMaster(kind, {
        name: newName.trim(),
        is_active: true,
      });
      setNewName("");
      await Promise.all([loadAll(), onMasterDataChanged()]);
      onNotify("تمت إضافة العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر الإضافة.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNamedEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNamed || busy) return;
    if (!editingNamed.name.trim()) {
      onNotify("الاسم مطلوب.", true);
      return;
    }
    setBusy(true);
    try {
      await api.updateNamedMaster(editingNamed.kind, editingNamed.id, {
        name: editingNamed.name.trim(),
        is_active: editingNamed.is_active,
      });
      setEditingNamed(null);
      await Promise.all([loadAll(), onMasterDataChanged()]);
      onNotify("تم تحديث العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleNamed(
    kind: "admission-types" | "addresses",
    item: NamedMasterItem,
  ) {
    if (busy) return;
    setBusy(true);
    try {
      await api.updateNamedMaster(kind, item.id, {
        name: item.name,
        is_active: !item.is_active,
      });
      await Promise.all([loadAll(), onMasterDataChanged()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUsername.trim() || !newFullName.trim() || newUserPassword.length < 8) {
      onNotify("يرجى استيفاء جميع الحقول (كلمة المرور 8 أحرف على الأقل).", true);
      return;
    }
    setBusy(true);
    try {
      await api.createUser({
        username: newUsername.trim(),
        full_name: newFullName.trim(),
        role: newUserRole,
        password: newUserPassword,
      });
      setNewUsername("");
      setNewFullName("");
      setNewUserPassword("");
      setNewUserRole("staff");
      await loadAll();
      onNotify("تم إنشاء حساب المستخدم بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر إنشاء المستخدم.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveUserEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser || busy) return;
    if (!editingUser.full_name.trim()) {
      onNotify("الاسم الكامل مطلوب.", true);
      return;
    }
    if (editingUser.reset_password && editingUser.reset_password.length < 8) {
      onNotify("كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.", true);
      return;
    }
    setBusy(true);
    try {
      await api.updateUser(editingUser.id, {
        full_name: editingUser.full_name.trim(),
        role: editingUser.role,
        is_active: editingUser.is_active,
        reset_password: editingUser.reset_password || null,
      });
      setEditingUser(null);
      await loadAll();
      onNotify("تم تحديث بيانات المستخدم بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر تحديث المستخدم.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleUser(u: UserSummary) {
    if (busy) return;
    setBusy(true);
    try {
      await api.updateUser(u.id, {
        full_name: u.full_name,
        role: u.role,
        is_active: !u.is_active,
      });
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر تحديث المستخدم.", true);
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: AdminSection; label: string }[] = [
    { id: "general", label: "إعدادات المستشفى والخادم" },
    { id: "backups", label: "النسخ الاحتياطي" },
    { id: "departments", label: "الأقسام" },
    { id: "diagnoses", label: "التشخيصات" },
    { id: "admission-types", label: "أنواع الحجز" },
    { id: "addresses", label: "العناوين" },
    { id: "users", label: "المستخدمون" },
  ];

  return (
    <div>
      {diagnostics && !diagnostics.pg_dump_available && (
        <div className="banner warning">
          <div className="banner-content">
            <AlertTriangle size={18} />
            <span>
              تحذير: أداة <strong>pg_dump.exe</strong> غير موجودة على الخادم؛ النسخ
              الاحتياطي التلقائي واليدوي متوقف حتى يتم ضبط <code>PG_DUMP_PATH</code>.
            </span>
          </div>
        </div>
      )}

      <div className="admin-subtabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${section === t.id ? "active" : ""}`}
            onClick={() => {
              setSection(t.id);
              setNewCode("");
              setNewName("");
            }}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          className="chip"
          onClick={onOpenArchivedView}
          style={{ marginInlineStart: "auto" }}
        >
          <Archive size={13} style={{ marginInlineEnd: 4, verticalAlign: "middle" }} />
          عرض / استعادة السجلات المؤرشفة
        </button>
      </div>

      {section === "general" && (
        <>
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">
                <Building2 size={18} color="var(--color-primary)" />
                <span>هوية المستشفى وإعدادات الطباعة الافتراضية</span>
              </h2>
            </div>
            <form onSubmit={handleSaveSettings} className="form-grid">
              <div className="col-6 field">
                <label className="field-label" htmlFor="hosp-name">
                  اسم المستشفى
                </label>
                <input
                  id="hosp-name"
                  type="text"
                  className="input"
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  required
                />
                <span className="field-hint">
                  يظهر تلقائيًا على تذاكر الدخول المطبوعة وشاشة تسجيل الدخول عند التفعيل.
                </span>
              </div>

              <div className="col-6 field">
                <label className="field-label">الوضع الافتراضي للطباعة</label>
                <select
                  className="select"
                  value={defaultPrintMode}
                  onChange={(e) => setDefaultPrintMode(e.target.value as PrintMode)}
                >
                  <option value="a4_a5">تذكرة A4 / A5 (افتراضي)</option>
                  <option value="thermal_80mm">طابعة إيصال حراري 80mm</option>
                </select>
              </div>

              <div className="col-12" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  id="show-hosp-login"
                  type="checkbox"
                  checked={showOnLogin}
                  onChange={(e) => setShowOnLogin(e.target.checked)}
                />
                <label htmlFor="show-hosp-login">
                  عرض اسم المستشفى على شاشة تسجيل الدخول
                </label>
              </div>

              <div className="col-12" style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !settings}
                >
                  حفظ الإعدادات
                </button>
              </div>
            </form>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">
                <Server size={18} color="var(--color-primary)" />
                <span>حالة الخادم المركزي</span>
              </h2>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void loadAll()}
              >
                <RefreshCw size={14} />
                <span>تحديث</span>
              </button>
            </div>
            {diagnostics ? (
              <div className="diag-grid">
                <div className="diag-item">
                  <div className="diag-label">اسم الخادم</div>
                  <div className="diag-value">{diagnostics.server_name}</div>
                </div>
                <div className="diag-item">
                  <div className="diag-label">إصدار الخادم / أقل إصدار مدعوم</div>
                  <div className="diag-value tabular" dir="ltr">
                    {diagnostics.server_version} / {diagnostics.min_supported_client_version}
                  </div>
                </div>
                <div className="diag-item">
                  <div className="diag-label">عناوين الشبكة المحلية</div>
                  <div className="diag-value tabular" dir="ltr">
                    {diagnostics.local_ips.join(", ")}:{diagnostics.http_port}
                  </div>
                </div>
                <div className="diag-item">
                  <div className="diag-label">الاكتشاف التلقائي للأجهزة</div>
                  <div className="diag-value">
                    {diagnostics.discovery_enabled ? "مفعّل" : "معطّل"}
                  </div>
                </div>
                <div className="diag-item">
                  <div className="diag-label">حالة قاعدة البيانات</div>
                  <div className="diag-value">
                    {diagnostics.db_connected ? "متصل وسليم" : "غير متصل"}
                  </div>
                </div>
                <div className="diag-item">
                  <div className="diag-label">أحدث تحديث متوفر على الخادم</div>
                  <div className="diag-value tabular">
                    {diagnostics.latest_update_version ?? "لا يوجد تحديث مرفوع حاليًا"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="empty-state">جاري جلب بيانات الخادم...</div>
            )}
          </section>
        </>
      )}

      {section === "backups" && (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <DatabaseBackup size={18} color="var(--color-primary)" />
              <span>النسخ الاحتياطي لقاعدة البيانات</span>
            </h2>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleRunBackup()}
              disabled={busy || !diagnostics?.pg_dump_available}
            >
              <DatabaseBackup size={15} />
              <span>{busy ? "جاري النسخ..." : "نسخ احتياطي الآن"}</span>
            </button>
          </div>

          {diagnostics && (
            <div className="diag-grid" style={{ marginBlockEnd: 16 }}>
              <div className="diag-item">
                <div className="diag-label">مجلد الحفظ</div>
                <div className="diag-value" dir="ltr">
                  {diagnostics.backup_dir}
                </div>
              </div>
              <div className="diag-item">
                <div className="diag-label">مدة الاحتفاظ بالنسخ</div>
                <div className="diag-value tabular">
                  {diagnostics.backup_retention_days} يومًا
                </div>
              </div>
              <div className="diag-item">
                <div className="diag-label">موعد النسخ اليومي (UTC)</div>
                <div className="diag-value tabular">
                  {String(diagnostics.backup_daily_hour_utc).padStart(2, "0")}:00
                </div>
              </div>
              <div className="diag-item">
                <div className="diag-label">مسار pg_dump</div>
                <div className="diag-value" dir="ltr">
                  {diagnostics.pg_dump_path ?? "غير متوفر"}
                </div>
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الحالة</th>
                  <th>المصدر</th>
                  <th>وقت البدء</th>
                  <th>الحجم</th>
                  <th>الملف / التفاصيل</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics?.recent_backups.length ? (
                  diagnostics.recent_backups.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <span
                          className={`badge ${
                            b.status === "succeeded"
                              ? "admitted"
                              : b.status === "failed"
                                ? "archived"
                                : "discharged"
                          }`}
                        >
                          {b.status === "succeeded"
                            ? "ناجح"
                            : b.status === "failed"
                              ? "فشل"
                              : "جاري"}
                        </span>
                      </td>
                      <td>{b.triggered_by}</td>
                      <td className="tabular">{formatLocalDateTime(b.started_at)}</td>
                      <td className="tabular">{formatBytes(b.file_size_bytes)}</td>
                      <td dir="ltr" style={{ fontSize: 12 }}>
                        {b.file_path ?? b.error_message ?? "—"}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="empty-state">
                      لم تُسجّل عمليات نسخ احتياطي بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(section === "departments" || section === "diagnoses") && master && (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <span>{section === "departments" ? "إدارة الأقسام" : "إدارة التشخيصات"}</span>
            </h2>
          </div>

          <div className="toolbar">
            <div style={{ display: "flex", gap: 8, flex: 1, maxInlineSize: 560 }}>
              <input
                type="text"
                dir="ltr"
                className="input tabular"
                style={{ maxInlineSize: 120 }}
                placeholder="الكود"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              />
              <input
                type="text"
                className="input"
                placeholder="الاسم بالعربية"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void handleAddCoded(section)}
              >
                <Plus size={15} />
                <span>إضافة</span>
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الاسم</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {(section === "departments" ? master.departments : master.diagnoses).map(
                  (item) => (
                    <tr key={item.id}>
                      <td className="tabular" dir="ltr" style={{ fontWeight: 700 }}>
                        {item.code}
                      </td>
                      <td>{item.name}</td>
                      <td>
                        <span className={`badge ${item.is_active ? "admitted" : "archived"}`}>
                          {item.is_active ? "نشط" : "معطّل"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() =>
                              setEditingCoded({
                                kind: section,
                                id: item.id,
                                code: item.code,
                                name: item.name,
                                is_active: item.is_active,
                              })
                            }
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void handleToggleCoded(section, item)}
                          >
                            {item.is_active ? "تعطيل" : "تفعيل"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(section === "admission-types" || section === "addresses") && master && (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <span>{section === "admission-types" ? "إدارة أنواع الحجز" : "إدارة العناوين"}</span>
            </h2>
          </div>

          <div className="toolbar">
            <div style={{ display: "flex", gap: 8, flex: 1, maxInlineSize: 480 }}>
              <input
                type="text"
                className="input"
                placeholder="الاسم بالعربية"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void handleAddNamed(section)}
              >
                <Plus size={15} />
                <span>إضافة</span>
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {(section === "admission-types"
                  ? master.admission_types
                  : master.addresses
                ).map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>
                      <span className={`badge ${item.is_active ? "admitted" : "archived"}`}>
                        {item.is_active ? "نشط" : "معطّل"}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() =>
                            setEditingNamed({
                              kind: section,
                              id: item.id,
                              name: item.name,
                              is_active: item.is_active,
                            })
                          }
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => void handleToggleNamed(section, item)}
                        >
                          {item.is_active ? "تعطيل" : "تفعيل"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {section === "users" && (
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Users size={18} color="var(--color-primary)" />
              <span>إدارة المستخدمين</span>
            </h2>
          </div>

          <form onSubmit={handleCreateUser} className="form-grid" style={{ marginBlockEnd: 16 }}>
            <div className="col-3 field">
              <label className="field-label">اسم المستخدم</label>
              <input
                type="text"
                dir="ltr"
                className="input"
                placeholder="reception1"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                required
              />
            </div>
            <div className="col-3 field">
              <label className="field-label">الاسم الكامل</label>
              <input
                type="text"
                className="input"
                placeholder="أحمد محمود"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                required
              />
            </div>
            <div className="col-2 field">
              <label className="field-label">الصلاحية</label>
              <select
                className="select"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as UserRole)}
              >
                <option value="staff">موظف استقبال</option>
                <option value="admin">مسؤول نظام</option>
              </select>
            </div>
            <div className="col-2 field">
              <label className="field-label">كلمة مرور مؤقتة</label>
              <input
                type="password"
                dir="ltr"
                className="input"
                placeholder="8 أحرف فأكثر"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                required
              />
            </div>
            <div className="col-2 field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Plus size={15} />
                <span>إضافة</span>
              </button>
            </div>
          </form>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>اسم المستخدم</th>
                  <th>الاسم الكامل</th>
                  <th>الصلاحية</th>
                  <th>الحالة</th>
                  <th>تغيير كلمة المرور</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td dir="ltr" style={{ fontWeight: 600 }}>
                      {u.username}
                    </td>
                    <td>{u.full_name}</td>
                    <td>{u.role === "admin" ? "مسؤول نظام" : "موظف استقبال"}</td>
                    <td>
                      <span className={`badge ${u.is_active ? "admitted" : "archived"}`}>
                        {u.is_active ? "نشط" : "معطّل"}
                      </span>
                    </td>
                    <td>{u.must_change_password ? "مطلوب عند الدخول" : "مكتمل"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() =>
                            setEditingUser({
                              id: u.id,
                              username: u.username,
                              full_name: u.full_name,
                              role: u.role,
                              is_active: u.is_active,
                              reset_password: "",
                            })
                          }
                        >
                          تعديل / كلمة المرور
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => void handleToggleUser(u)}
                        >
                          {u.is_active ? "تعطيل" : "تفعيل"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editingCoded && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (!busy && e.target === e.currentTarget) setEditingCoded(null);
          }}
        >
          <div className="modal-card">
            <h3 className="modal-title">
              {editingCoded.kind === "departments" ? "تعديل القسم" : "تعديل التشخيص"}
            </h3>
            <form onSubmit={handleSaveCodedEdit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="field">
                <label className="field-label">الكود</label>
                <input
                  type="text"
                  dir="ltr"
                  className="input tabular"
                  value={editingCoded.code}
                  onChange={(e) =>
                    setEditingCoded({ ...editingCoded, code: e.target.value.toUpperCase() })
                  }
                  required
                />
              </div>
              <div className="field">
                <label className="field-label">الاسم بالعربية</label>
                <input
                  type="text"
                  className="input"
                  value={editingCoded.name}
                  onChange={(e) => setEditingCoded({ ...editingCoded, name: e.target.value })}
                  required
                  autoFocus
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setEditingCoded(null)} disabled={busy}>
                  إلغاء
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "جاري الحفظ..." : "حفظ التعديلات"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingNamed && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (!busy && e.target === e.currentTarget) setEditingNamed(null);
          }}
        >
          <div className="modal-card">
            <h3 className="modal-title">
              {editingNamed.kind === "admission-types" ? "تعديل نوع الحجز" : "تعديل العنوان"}
            </h3>
            <form onSubmit={handleSaveNamedEdit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="field">
                <label className="field-label">الاسم بالعربية</label>
                <input
                  type="text"
                  className="input"
                  value={editingNamed.name}
                  onChange={(e) => setEditingNamed({ ...editingNamed, name: e.target.value })}
                  required
                  autoFocus
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setEditingNamed(null)} disabled={busy}>
                  إلغاء
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "جاري الحفظ..." : "حفظ التعديلات"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingUser && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (!busy && e.target === e.currentTarget) setEditingUser(null);
          }}
        >
          <div className="modal-card">
            <h3 className="modal-title">تعديل المستخدم ({editingUser.username})</h3>
            <form onSubmit={handleSaveUserEdit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="field">
                <label className="field-label">الاسم الكامل</label>
                <input
                  type="text"
                  className="input"
                  value={editingUser.full_name}
                  onChange={(e) => setEditingUser({ ...editingUser, full_name: e.target.value })}
                  required
                  autoFocus
                />
              </div>
              <div className="field">
                <label className="field-label">الصلاحية</label>
                <select
                  className="select"
                  value={editingUser.role}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, role: e.target.value as UserRole })
                  }
                >
                  <option value="staff">موظف استقبال</option>
                  <option value="admin">مسؤول نظام</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label">كلمة مرور جديدة مؤقتة (اختياري)</label>
                <input
                  type="password"
                  dir="ltr"
                  className="input"
                  placeholder="اتركه فارغًا للإبقاء على الحالية"
                  value={editingUser.reset_password}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, reset_password: e.target.value })
                  }
                />
                <span className="field-hint">
                  عند إدخال كلمة مرور جديدة تُنهى جلسات المستخدم ويُطلب منه تغييرها عند الدخول التالي.
                </span>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setEditingUser(null)} disabled={busy}>
                  إلغاء
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "جاري الحفظ..." : "حفظ التعديلات"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
