import { DatabaseBackup } from "lucide-react";
import type { ServerDiagnosticsDto } from "../../types/api";
import { formatBytes, formatLocalDateTime } from "../../utils/format";

interface AdminBackupsSectionProps {
  api: ReturnType<typeof import("../../services/api").createApiClient>;
  diagnostics: ServerDiagnosticsDto | null;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminBackupsSection({
  api,
  diagnostics,
  busy,
  setBusy,
  onReload,
  onNotify,
}: AdminBackupsSectionProps) {
  async function handleRunBackup() {
    setBusy(true);
    try {
      await api.runBackupNow();
      onNotify("تم إنشاء نسخة احتياطية جديدة بنجاح.");
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "فشل النسخ الاحتياطي.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-header">
        <h2 className="card-title">
          <DatabaseBackup size={18} color="var(--color-primary)" />
          <span>النسخ الاحتياطي لقاعدة البيانات</span>
        </h2>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleRunBackup()}
          disabled={busy || !diagnostics?.pg_dump_available}
        >
          <DatabaseBackup size={15} />
          <span>{busy ? "جاري النسخ..." : "نسخ احتياطي الآن"}</span>
        </button>
      </div>

      {diagnostics && (
        <div className="diag-grid" style={{ marginBlockEnd: 16 }}>
          <div className="diag-item">
            <div className="diag-label">مجلد الحفظ</div>
            <div className="diag-value" dir="ltr">
              {diagnostics.backup_dir}
            </div>
          </div>
          <div className="diag-item">
            <div className="diag-label">مدة الاحتفاظ بالنسخ</div>
            <div className="diag-value tabular">
              {diagnostics.backup_retention_days} يومًا
            </div>
          </div>
          <div className="diag-item">
            <div className="diag-label">موعد النسخ اليومي (UTC)</div>
            <div className="diag-value tabular">
              {String(diagnostics.backup_daily_hour_utc).padStart(2, "0")}:00
            </div>
          </div>
          <div className="diag-item">
            <div className="diag-label">مسار pg_dump</div>
            <div className="diag-value" dir="ltr">
              {diagnostics.pg_dump_path ?? "غير متوفر"}
            </div>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>الحالة</th>
              <th>المصدر</th>
              <th>وقت البدء</th>
              <th>الحجم</th>
              <th>الملف / التفاصيل</th>
            </tr>
          </thead>
          <tbody>
            {diagnostics?.recent_backups.length ? (
              diagnostics.recent_backups.map((b) => (
                <tr key={b.id}>
                  <td>
                    <span
                      className={`badge ${
                        b.status === "succeeded"
                          ? "admitted"
                          : b.status === "failed"
                            ? "archived"
                            : "discharged"
                      }`}
                    >
                      {b.status === "succeeded"
                        ? "ناجح"
                        : b.status === "failed"
                          ? "فشل"
                          : "جاري"}
                    </span>
                  </td>
                  <td>{b.triggered_by}</td>
                  <td className="tabular">{formatLocalDateTime(b.started_at)}</td>
                  <td className="tabular">{formatBytes(b.file_size_bytes)}</td>
                  <td dir="ltr" style={{ fontSize: 12 }}>
                    {b.file_path ?? b.error_message ?? "—"}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="empty-state">
                  لم تُسجّل عمليات نسخ احتياطي بعد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
