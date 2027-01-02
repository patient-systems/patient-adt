import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";

interface ChangePasswordModalProps {
  open: boolean;
  forced: boolean;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
  onCancel?: () => void;
}

export function ChangePasswordModal({
  open,
  forced,
  onSubmit,
  onCancel,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || forced || !onCancel) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onCancel?.();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, forced, busy, onCancel]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("تأكيد كلمة المرور غير مطابق.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تغيير كلمة المرور.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (!forced && !busy && onCancel && e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="modal-card">
        <h3 className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <KeyRound size={18} color="var(--color-primary)" />
          <span>{forced ? "تغيير كلمة المرور الافتراضية" : "تغيير كلمة المرور"}</span>
        </h3>
        {forced && (
          <p className="modal-body">
            حفاظًا على أمان بيانات المرضى، يرجى تغيير كلمة المرور الافتراضية قبل البدء باستخدام النظام.
          </p>
        )}

        {error && (
          <div className="banner error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="field">
            <label className="field-label" htmlFor="cp-current">
              كلمة المرور الحالية
            </label>
            <input
              id="cp-current"
              type="password"
              dir="ltr"
              className="input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="cp-new">
              كلمة المرور الجديدة
            </label>
            <input
              id="cp-new"
              type="password"
              dir="ltr"
              className="input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="cp-confirm">
              تأكيد كلمة المرور الجديدة
            </label>
            <input
              id="cp-confirm"
              type="password"
              dir="ltr"
              className="input"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <div className="modal-actions" style={{ marginBlockStart: 10 }}>
            {!forced && onCancel && (
              <button type="button" className="btn" onClick={onCancel} disabled={busy}>
                إلغاء
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "جاري الحفظ..." : "حفظ كلمة المرور"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
