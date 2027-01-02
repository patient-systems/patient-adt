import { useEffect, useState } from "react";
import { Printer, Radar, Server } from "lucide-react";
import {
  discoverLanServer,
  getCustomUpdateUrl,
  probeServer,
  saveCachedEndpoint,
  setCustomUpdateUrl,
  type ConnectionSnapshot,
} from "../services/connection";
import type { PrintMode } from "../types/api";

interface ServerSettingsModalProps {
  open: boolean;
  currentConnection: ConnectionSnapshot | null;
  printMode: PrintMode;
  onChangePrintMode: (mode: PrintMode) => void;
  onConnected: (snapshot: ConnectionSnapshot) => void;
  onClose: () => void;
}

export function ServerSettingsModal({
  open,
  currentConnection,
  printMode,
  onChangePrintMode,
  onConnected,
  onClose,
}: ServerSettingsModalProps) {
  const [serverInput, setServerInput] = useState(
    currentConnection?.baseUrl ?? "",
  );
  const [updateUrl, setUpdateUrl] = useState(getCustomUpdateUrl());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "error" | "success"; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (open) {
      setServerInput(currentConnection?.baseUrl ?? "");
      setUpdateUrl(getCustomUpdateUrl());
      setStatus(null);
    }
  }, [open, currentConnection?.baseUrl]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleAutoDiscover() {
    setBusy(true);
    setStatus(null);
    try {
      const found = await discoverLanServer();
      if (!found) {
        setStatus({
          kind: "error",
          text: "لم يتم العثور على خادم عبر البث التلقائي. يمكنك إدخال اسم الجهاز أو عنوان IP يدويًا.",
        });
        return;
      }
      setServerInput(found.base_url);
      const { health, latencyMs } = await probeServer(found.base_url);
      await saveCachedEndpoint(found.base_url, health.server_name, false);
      onConnected({
        baseUrl: found.base_url,
        serverName: health.server_name,
        serverVersion: health.server_version,
        hospitalName: health.hospital_name,
        showHospitalNameOnLogin: health.show_hospital_name_on_login,
        connected: health.db_connected,
        setupRequired: Boolean(health.setup_required),
        latencyMs,
        manual: false,
      });
      setStatus({
        kind: "success",
        text: `تم الاتصال تلقائيًا بالخادم ${health.server_name} (${latencyMs}ms).`,
      });
    } catch (err) {
      setStatus({
        kind: "error",
        text: err instanceof Error ? err.message : "فشل البحث التلقائي.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveManual(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const normalized = serverInput.trim();
      const hasSchemeHttps = normalized.toLowerCase().startsWith("https://");
      const urlWithPort =
        normalized && !hasSchemeHttps && !/:(\d+)(\/|$)/.test(normalized)
          ? `${normalized.replace(/\/+$/, "")}:8080`
          : normalized;
      const { health, latencyMs } = await probeServer(urlWithPort);
      const saved = await saveCachedEndpoint(urlWithPort, health.server_name, true);
      setCustomUpdateUrl(updateUrl);
      onConnected({
        baseUrl: saved.base_url,
        serverName: health.server_name,
        serverVersion: health.server_version,
        hospitalName: health.hospital_name,
        showHospitalNameOnLogin: health.show_hospital_name_on_login,
        connected: health.db_connected,
        setupRequired: Boolean(health.setup_required),
        latencyMs,
        manual: true,
      });
      setStatus({
        kind: "success",
        text: `تم التحقق وحفظ الاتصال بالخادم ${health.server_name} (${latencyMs}ms).`,
      });
    } catch (err) {
      setStatus({
        kind: "error",
        text: err instanceof Error ? err.message : "تعذر الاتصال بعنوان الخادم المحدد.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات الاتصال والطباعة"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <h3 className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Server size={18} color="var(--color-primary)" />
          <span>إعدادات الاتصال والطباعة</span>
        </h3>

        {status && (
          <div className={`banner ${status.kind}`}>
            <span>{status.text}</span>
          </div>
        )}

        <form onSubmit={handleSaveManual} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="srv-url">
              عنوان الخادم أو اسم الجهاز (يدوي / احتياطي)
            </label>
            <input
              id="srv-url"
              type="text"
              dir="ltr"
              className="input tabular"
              placeholder="http://SERVER-PC:8080 أو 192.168.1.10:8080"
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
            />
            <span className="field-hint">
              يُستخدم فقط إذا لم يتم العثور على الجهاز الرئيسي تلقائيًا في الشبكة.
            </span>
          </div>

          <div className="field" style={{ paddingBlockStart: 6, borderBlockStart: "1px solid var(--color-border)" }}>
            <span className="field-label">
              <Printer size={15} />
              حجم ورق الطباعة على هذا الجهاز
            </span>
            <div className="filter-chips" style={{ marginBlockStart: 4 }}>
              <button
                type="button"
                className={`chip ${printMode === "a4_a5" ? "active" : ""}`}
                onClick={() => onChangePrintMode("a4_a5")}
              >
                ورق A4 / A5 (افتراضي)
              </button>
              <button
                type="button"
                className={`chip ${printMode === "thermal_80mm" ? "active" : ""}`}
                onClick={() => onChangePrintMode("thermal_80mm")}
              >
                إيصال حراري 80mm
              </button>
            </div>
          </div>

          <details style={{ fontSize: 12.5, color: "var(--color-text-secondary)" }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>
              خيارات متقدمة (لمسؤول النظام)
            </summary>
            <div className="field" style={{ marginBlockStart: 8 }}>
              <label className="field-label" htmlFor="upd-url">
                رابط تحديثات مخصص (اختياري)
              </label>
              <input
                id="upd-url"
                type="text"
                dir="ltr"
                className="input"
                placeholder="يُترك فارغًا للتحديث تلقائيًا من الخادم المحلي"
                value={updateUrl}
                onChange={(e) => setUpdateUrl(e.target.value)}
              />
            </div>
          </details>

          <div className="modal-actions" style={{ justifyContent: "space-between", marginBlockStart: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => void handleAutoDiscover()}
              disabled={busy}
            >
              <Radar size={15} />
              <span>بحث تلقائي في الشبكة</span>
            </button>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                إغلاق
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "جاري الفحص..." : "حفظ واتصال"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
