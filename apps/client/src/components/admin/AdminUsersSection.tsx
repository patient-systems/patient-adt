import { useEffect, useState } from "react";
import { Plus, Users } from "lucide-react";
import type { UserRole, UserSummary } from "../../types/api";

interface AdminUsersSectionProps {
  api: ReturnType<typeof import("../../services/api").createApiClient>;
  users: UserSummary[];
  busy: boolean;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminUsersSection({
  api,
  users,
  busy,
  setBusy,
  onReload,
  onNotify,
}: AdminUsersSectionProps) {
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("staff");
  const [newUserPassword, setNewUserPassword] = useState("");

  const [editingUser, setEditingUser] = useState<{
    id: string;
    username: string;
    full_name: string;
    role: UserRole;
    is_active: boolean;
    reset_password: string;
  } | null>(null);

  useEffect(() => {
    if (!editingUser) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        setEditingUser(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingUser, busy]);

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
      await onReload();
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
      await onReload();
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
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر تحديث المستخدم.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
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
    </>
  );
}
