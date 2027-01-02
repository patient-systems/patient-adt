import { useEffect, useState } from "react";
import { Building2, RefreshCw, Server } from "lucide-react";
import type {
  AppSettingsDto,
  PrintMode,
  ServerDiagnosticsDto,
} from "../../types/api";

interface AdminGeneralSectionProps {
  api: ReturnType<typeof import("../../services/api").createApiClient>;
  settings: AppSettingsDto | null;
  diagnostics: ServerDiagnosticsDto | null;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onSettingsUpdated: (settings: AppSettingsDto) => void;
  onReload: () => Promise<void>;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminGeneralSection({
  api,
  settings,
  diagnostics,
  busy,
  setBusy,
  onSettingsUpdated,
  onReload,
  onNotify,
}: AdminGeneralSectionProps) {
  const [hospitalName, setHospitalName] = useState(settings?.hospital_name ?? "");
  const [showOnLogin, setShowOnLogin] = useState(
    settings?.show_hospital_name_on_login ?? true,
  );
  const [defaultPrintMode, setDefaultPrintMode] = useState<PrintMode>(
    settings?.default_print_mode ?? "a4_a5",
  );

  useEffect(() => {
    if (!settings) return;
    setHospitalName(settings.hospital_name);
    setShowOnLogin(settings.show_hospital_name_on_login);
    setDefaultPrintMode(settings.default_print_mode);
  }, [settings]);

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
      onSettingsUpdated(updated);
      await onReload();
      onNotify("تم حفظ إعدادات المستشفى بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر حفظ الإعدادات.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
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
          <button type="button" className="btn btn-sm" onClick={() => void onReload()}>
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
  );
}
