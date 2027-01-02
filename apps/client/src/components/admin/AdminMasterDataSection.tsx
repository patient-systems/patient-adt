import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import type {
  CodedMasterItem,
  MasterDataBundle,
  NamedMasterItem,
} from "../../types/api";

type MasterSectionKind =
  | "departments"
  | "diagnoses"
  | "admission-types"
  | "addresses";

interface AdminMasterDataSectionProps {
  api: ReturnType<typeof import("../../services/api").createApiClient>;
  kind: MasterSectionKind;
  master: MasterDataBundle;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  onMasterDataChanged: () => Promise<void>;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminMasterDataSection({
  api,
  kind,
  master,
  busy,
  setBusy,
  onReload,
  onMasterDataChanged,
  onNotify,
}: AdminMasterDataSectionProps) {
  const isCoded = kind === "departments" || kind === "diagnoses";
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [editingCoded, setEditingCoded] = useState<CodedMasterItem | null>(null);
  const [editingNamed, setEditingNamed] = useState<NamedMasterItem | null>(null);

  useEffect(() => {
    setNewCode("");
    setNewName("");
    setEditingCoded(null);
    setEditingNamed(null);
  }, [kind]);

  useEffect(() => {
    if (!editingCoded && !editingNamed) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        setEditingCoded(null);
        setEditingNamed(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingCoded, editingNamed, busy]);

  async function refresh() {
    await Promise.all([onReload(), onMasterDataChanged()]);
  }

  async function handleAddCoded() {
    if (kind !== "departments" && kind !== "diagnoses") return;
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
      await refresh();
      onNotify("تمت إضافة العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر الإضافة.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCodedEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCoded || busy || (kind !== "departments" && kind !== "diagnoses")) {
      return;
    }
    if (!editingCoded.code.trim() || !editingCoded.name.trim()) {
      onNotify("الكود والاسم مطلوبان.", true);
      return;
    }
    setBusy(true);
    try {
      await api.updateCodedMaster(kind, editingCoded.id, {
        code: editingCoded.code.trim(),
        name: editingCoded.name.trim(),
        is_active: editingCoded.is_active,
      });
      setEditingCoded(null);
      await refresh();
      onNotify("تم تحديث العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleCoded(item: CodedMasterItem) {
    if (busy || (kind !== "departments" && kind !== "diagnoses")) return;
    setBusy(true);
    try {
      await api.updateCodedMaster(kind, item.id, {
        code: item.code,
        name: item.name,
        is_active: !item.is_active,
      });
      await refresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNamed() {
    if (kind !== "admission-types" && kind !== "addresses") return;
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
      await refresh();
      onNotify("تمت إضافة العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر الإضافة.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNamedEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNamed || busy || (kind !== "admission-types" && kind !== "addresses")) {
      return;
    }
    if (!editingNamed.name.trim()) {
      onNotify("الاسم مطلوب.", true);
      return;
    }
    setBusy(true);
    try {
      await api.updateNamedMaster(kind, editingNamed.id, {
        name: editingNamed.name.trim(),
        is_active: editingNamed.is_active,
      });
      setEditingNamed(null);
      await refresh();
      onNotify("تم تحديث العنصر بنجاح.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleNamed(item: NamedMasterItem) {
    if (busy || (kind !== "admission-types" && kind !== "addresses")) return;
    setBusy(true);
    try {
      await api.updateNamedMaster(kind, item.id, {
        name: item.name,
        is_active: !item.is_active,
      });
      await refresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "تعذر التحديث.", true);
    } finally {
      setBusy(false);
    }
  }

  const title =
    kind === "departments"
      ? "إدارة الأقسام"
      : kind === "diagnoses"
        ? "إدارة التشخيصات"
        : kind === "admission-types"
          ? "إدارة أنواع الحجز"
          : "إدارة العناوين";

  return (
    <>
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <span>{title}</span>
          </h2>
        </div>

        <div className="toolbar">
          <div style={{ display: "flex", gap: 8, flex: 1, maxInlineSize: isCoded ? 560 : 480 }}>
            {isCoded && (
              <input
                type="text"
                dir="ltr"
                className="input tabular"
                style={{ maxInlineSize: 120 }}
                placeholder="الكود"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              />
            )}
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
              onClick={() => void (isCoded ? handleAddCoded() : handleAddNamed())}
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
                {isCoded && <th>الكود</th>}
                <th>الاسم</th>
                <th>الحالة</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              {isCoded
                ? (kind === "departments" ? master.departments : master.diagnoses).map((item) => (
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
                            onClick={() => setEditingCoded({ ...item })}
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void handleToggleCoded(item)}
                          >
                            {item.is_active ? "تعطيل" : "تفعيل"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                : (kind === "admission-types" ? master.admission_types : master.addresses).map(
                    (item) => (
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
                              onClick={() => setEditingNamed({ ...item })}
                            >
                              تعديل
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy}
                              onClick={() => void handleToggleNamed(item)}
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
              {kind === "departments" ? "تعديل القسم" : "تعديل التشخيص"}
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
              {kind === "admission-types" ? "تعديل نوع الحجز" : "تعديل العنوان"}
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
    </>
  );
}
