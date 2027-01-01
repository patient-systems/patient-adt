import { useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import type { FirstRunSetupRequest } from "../types/api";

interface FirstRunSetupScreenProps {
  serverName: string;
  onComplete: (payload: FirstRunSetupRequest) => Promise<void>;
}

export function FirstRunSetupScreen({
  serverName,
  onComplete,
}: FirstRunSetupScreenProps) {
  const [hospitalName, setHospitalName] = useState("");
  const [showOnLogin, setShowOnLogin] = useState(true);
  const [adminFullName, setAdminFullName] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loadStarterData, setLoadStarterData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!hospitalName.trim()) {
      setError("يرجى إدخال اسم المستشفى.");
      return;
    }
    if (!adminFullName.trim()) {
      setError("يرجى إدخال الاسم الكامل لمدير النظام.");
      return;
    }
    const cleanUser = adminUsername.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,40}$/.test(cleanUser)) {
      setError("اسم المستخدم يجب أن يكون بالإنجليزية (3 أحرف على الأقل، بدون مسافات).");
      return;
    }
    if (adminPassword.length < 8) {
      setError("كلمة المرور يجب أن لا تقل عن 8 أحرف.");
      return;
    }
    if (adminPassword !== confirmPassword) {
      setError("تأكيد كلمة المرور غير مطابق.");
      return;
    }

    setSubmitting(true);
    try {
      await onComplete({
        hospital_name: hospitalName.trim(),
        show_hospital_name_on_login: showOnLogin,
        admin_full_name: adminFullName.trim(),
        admin_username: cleanUser,
        admin_password: adminPassword,
        load_starter_data: loadStarterData,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إتمام إعداد النظام.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card" style={{ maxInlineSize: 520 }}>
        <div className="login-brand" style={{ marginBlockEnd: 18 }}>
          <img
            src="/app-icon.png"
            alt="دخول وخروج المرضى"
            className="login-icon"
          />
          <h1 className="login-title">إعداد النظام لأول مرة</h1>
          <p className="login-hospital">
            مرحبًا بك في «دخول وخروج المرضى» — تم الاتصال بالخادم ({serverName}) بنجاح
          </p>
        </div>

        {error && (
          <div className="banner error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-grid" style={{ gap: 12 }}>
          <div className="col-12 field">
            <label className="field-label" htmlFor="setup-hospital">
              <span>اسم المستشفى</span>
              <span className="required-mark">*</span>
            </label>
            <input
              id="setup-hospital"
              type="text"
              className="input"
              placeholder="مثال: مستشفى الشفاء التخصصي"
              value={hospitalName}
              onChange={(e) => setHospitalName(e.target.value)}
              autoFocus
              disabled={submitting}
            />
          </div>

          <div className="col-12" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              id="setup-show-login"
              type="checkbox"
              checked={showOnLogin}
              onChange={(e) => setShowOnLogin(e.target.checked)}
              disabled={submitting}
            />
            <label htmlFor="setup-show-login" style={{ fontSize: 13 }}>
              إظهار اسم المستشفى على شاشة تسجيل الدخول وتذاكر الطباعة
            </label>
          </div>

          <div
            className="col-12"
            style={{
              paddingBlockStart: 10,
              borderBlockStart: "1px solid var(--color-border)",
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontWeight: 700,
              fontSize: 14,
              color: "var(--color-brand-mid)",
            }}
          >
            <ShieldCheck size={17} />
            <span>حساب مدير النظام الرئيسي</span>
          </div>

          <div className="col-6 field">
            <label className="field-label" htmlFor="setup-fullname">
              <span>الاسم الكامل</span>
              <span className="required-mark">*</span>
            </label>
            <input
              id="setup-fullname"
              type="text"
              className="input"
              placeholder="مثال: د. محمد علي"
              value={adminFullName}
              onChange={(e) => setAdminFullName(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="col-6 field">
            <label className="field-label" htmlFor="setup-username">
              <span>اسم المستخدم (إنجليزي)</span>
              <span className="required-mark">*</span>
            </label>
            <input
              id="setup-username"
              type="text"
              dir="ltr"
              className="input"
              placeholder="admin"
              value={adminUsername}
              onChange={(e) => setAdminUsername(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="col-6 field">
            <label className="field-label" htmlFor="setup-pw">
              <span>كلمة المرور</span>
              <span className="required-mark">*</span>
            </label>
            <input
              id="setup-pw"
              type="password"
              dir="ltr"
              className="input"
              placeholder="8 أحرف على الأقل"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="col-6 field">
            <label className="field-label" htmlFor="setup-pw-confirm">
              <span>تأكيد كلمة المرور</span>
              <span className="required-mark">*</span>
            </label>
            <input
              id="setup-pw-confirm"
              type="password"
              dir="ltr"
              className="input"
              placeholder="أعد كتابة كلمة المرور"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="col-12" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              id="setup-starter"
              type="checkbox"
              checked={loadStarterData}
              onChange={(e) => setLoadStarterData(e.target.checked)}
              disabled={submitting}
            />
            <label htmlFor="setup-starter" style={{ fontSize: 13 }}>
              تحميل قوائم جاهزة للأقسام والتشخيصات وأنواع الحجز (يمكن تعديلها لاحقًا)
            </label>
          </div>

          <div className="col-12" style={{ marginBlockStart: 8 }}>
            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{ inlineSize: "100%" }}
              disabled={submitting}
            >
              <CheckCircle2 size={18} />
              <span>{submitting ? "جاري حفظ الإعدادات..." : "إتمام الإعداد وبدء الاستخدام"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
