import { Settings } from "lucide-react";
import type { ConnectionSnapshot } from "../services/connection";

interface StatusBarProps {
  connection: ConnectionSnapshot | null;
  clientVersion: string;
  onOpenSettings: () => void;
}

export function StatusBar({
  connection,
  clientVersion,
  onOpenSettings,
}: StatusBarProps) {
  const isOnline = Boolean(connection?.connected);

  return (
    <footer className="status-bar no-print">
      <div className="status-group">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <span className={`status-dot ${isOnline ? "online" : "offline"}`} />
          <span>
            {isOnline
              ? `متصل بالخادم (${connection?.serverName ?? ""})`
              : "غير متصل بالخادم"}
          </span>
        </span>
      </div>

      <div className="status-group">
        <span className="tabular" style={{ color: "var(--color-text-muted)" }}>
          الإصدار {clientVersion}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onOpenSettings}
          title="إعدادات الاتصال والطباعة"
        >
          <Settings size={13} />
          <span>الإعدادات</span>
        </button>
      </div>
    </footer>
  );
}
