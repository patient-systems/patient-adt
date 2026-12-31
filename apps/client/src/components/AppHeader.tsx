import { KeyRound, LogOut, User } from "lucide-react";
import type { UserSummary } from "../types/api";

interface AppHeaderProps {
  hospitalName: string;
  user: UserSummary;
  onChangePassword: () => void;
  onLogout: () => void;
}

export function AppHeader({
  hospitalName,
  user,
  onChangePassword,
  onLogout,
}: AppHeaderProps) {
  return (
    <header className="app-header no-print">
      <div className="header-brand">
        <img
          src="/app-icon.png"
          alt="دخول وخروج المرضى"
          className="header-icon"
        />
        <div>
          <h1 className="header-title">دخول وخروج المرضى</h1>
          <p className="header-subtitle">{hospitalName}</p>
        </div>
      </div>

      <div className="header-actions">
        <div className="shortcut-hints" aria-label="اختصارات لوحة المفاتيح">
          <span>
            <kbd className="kbd">F1</kbd> للحفظ
          </span>
          <span style={{ color: "var(--color-border-strong)" }}>|</span>
          <span>
            <kbd className="kbd">F5</kbd> للتحديث
          </span>
        </div>

        <div className="user-pill">
          <User size={14} />
          <span>{user.full_name}</span>
          {user.role === "admin" && (
            <span style={{ fontSize: 11, opacity: 0.8 }}>(مسؤول)</span>
          )}
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onChangePassword}
          title="تغيير كلمة المرور"
        >
          <KeyRound size={15} />
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onLogout}
          title="تسجيل الخروج"
        >
          <LogOut size={15} />
          <span>خروج</span>
        </button>
      </div>
    </header>
  );
}
