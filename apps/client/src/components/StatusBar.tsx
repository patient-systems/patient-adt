import { Settings } from "lucide-react";
import type { ConnectionSnapshot } from "../services/connection";
import type { PrintMode } from "../types/api";

interface StatusBarProps {
  connection: ConnectionSnapshot | null;
  clientVersion: string;
  printMode: PrintMode;
  onOpenSettings: () => void;
}

export function StatusBar({
  connection,
  clientVersion,
  printMode,
  onOpenSettings,
}: StatusBarProps) {
  const isOnline = Boolean(connection?.connected);

  return (
    <footer className="status-bar no-print">
      <div className="status-group">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span className={`status-dot ${isOnline ? "online" : "offline"}`} />
          <strong>
            {isOnline
              ? `متصل: ${connection?.serverName ?? ""}`
              : "غير متصل بالخادم"}
          </strong>
          {isOnline && connection?.latencyMs != null && (
            <span className="tabular" style={{ color: "var(--color-text-muted)" }}>
              ({connection.latencyMs}ms)
            </span>
          )}
        </span>
        <span style={{ color: "var(--color-text-muted)" }}>
          وضع الطباعة: {printMode === "thermal_80mm" ? "حراري 80mm" : "A4 / A5"}
        </span>
      </div>

      <div className="status-group">
        <span className="tabular" style={{ color: "var(--color-text-muted)" }}>
          إصدار العميل v{clientVersion}
          {connection?.serverVersion ? ` • الخادم v${connection.serverVersion}` : ""}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onOpenSettings}
          title="إعدادات الاتصال والطباعة"
        >
          <Settings size={13} />
          <span>الاتصال</span>
        </button>
      </div>
    </footer>
  );
}
