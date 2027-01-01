import { useState } from "react";
import { LogIn, RefreshCw, Settings, Wifi, WifiOff } from "lucide-react";
import type { ConnectionSnapshot } from "../services/connection";

interface LoginScreenProps {
  connection: ConnectionSnapshot | null;
  connecting: boolean;
  error: string | null;
  onLogin: (username: string, password: string) => Promise<void>;
  onOpenSettings: () => void;
  onRetryConnection: () => void;
}

export function LoginScreen({
  connection,
  connecting,
  error,
  onLogin,
  onOpenSettings,
  onRetryConnection,
}: LoginScreenProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      await onLogin(username.trim(), password);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <img
            src="/app-icon.png"
            alt="دخول وخروج المرضى"
            className="login-icon"
          />
          <h1 className="login-title">دخول وخروج المرضى</h1>
          {connection?.showHospitalNameOnLogin && connection.hospitalName && (
            <p className="login-hospital">{connection.hospitalName}</p>
          )}
        </div>

        {!connection && !connecting && (
          <div className="banner warning" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
            <div className="banner-content">
              <WifiOff size={16} />
              <strong>لم يتم العثور على الخادم تلقائيًا في الشبكة المحلية.</strong>
            </div>
            <ul style={{ margin: 0, paddingInlineStart: 20, fontSize: 12.5, lineHeight: 1.7 }}>
              <li>تأكد من تثبيت وتشغيل الخادم المركزي على الجهاز الرئيسي.</li>
              <li>تأكد أن الجهازين متصلان بنفس شبكة المستشفى.</li>
              <li>أو أدخل اسم/عنوان الجهاز الرئيسي يدويًا من الزر أدناه.</li>
            </ul>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onRetryConnection}
                disabled={connecting}
              >
                <RefreshCw size={13} />
                <span>إعادة البحث</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onOpenSettings}
              >
                إدخال عنوان الخادم
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="banner error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="login-username">
              اسم المستخدم
            </label>
            <input
              id="login-username"
              type="text"
              dir="ltr"
              className="input"
              autoFocus
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="أدخل اسم المستخدم"
              disabled={submitting}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="login-password">
              كلمة المرور
            </label>
            <input
              id="login-password"
              type="password"
              dir="ltr"
              className="input"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={submitting}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={submitting || !connection?.connected || !username.trim() || !password}
            style={{ marginBlockStart: 6, inlineSize: "100%" }}
          >
            <LogIn size={18} />
            <span>{submitting ? "جاري تسجيل الدخول..." : "دخول"}</span>
          </button>
        </form>

        <div className="login-footer">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {connection?.connected ? (
              <>
                <Wifi size={14} color="#059669" />
                <span>{connection.serverName}</span>
              </>
            ) : (
              <>
                <WifiOff size={14} color="#b91c1c" />
                <span>{connecting ? "جاري البحث عن الخادم..." : "غير متصل"}</span>
              </>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onRetryConnection}
              disabled={connecting}
              title="إعادة البحث عن الخادم"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onOpenSettings}
              title="إعدادات الاتصال"
            >
              <Settings size={14} />
              <span>إعدادات</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
