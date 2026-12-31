import { AlertTriangle, Download, RotateCcw } from "lucide-react";

interface UpdateBannerProps {
  availableVersion: string | null;
  mandatoryMessage: string | null;
  downloading: boolean;
  readyToRestart: boolean;
  error: string | null;
  onDownload: () => void;
  onRestart: () => void;
}

export function UpdateBanner({
  availableVersion,
  mandatoryMessage,
  downloading,
  readyToRestart,
  error,
  onDownload,
  onRestart,
}: UpdateBannerProps) {
  if (mandatoryMessage) {
    return (
      <div className="modal-backdrop" role="alertdialog" aria-modal="true">
        <div className="modal-card">
          <h3 className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--color-danger)" }}>
            <AlertTriangle size={20} />
            <span>تحديث إلزامي مطلوب</span>
          </h3>
          <p className="modal-body">{mandatoryMessage}</p>
          {error && (
            <div className="banner error">
              <span>{error}</span>
            </div>
          )}
          <div className="modal-actions">
            {readyToRestart ? (
              <button type="button" className="btn btn-primary" onClick={onRestart}>
                <RotateCcw size={16} />
                <span>إعادة التشغيل الآن</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={onDownload}
                disabled={downloading}
              >
                <Download size={16} />
                <span>{downloading ? "جاري تنزيل التحديث..." : "تنزيل وتثبيت التحديث"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!availableVersion && !readyToRestart) return null;

  return (
    <div className="banner info no-print" style={{ margin: "10px 20px 0" }}>
      <div className="banner-content">
        <Download size={16} />
        {readyToRestart ? (
          <span>تم تثبيت التحديث الجديد بنجاح. أعد التشغيل لتفعيل النسخة الجديدة.</span>
        ) : (
          <span>
            يتوفر تحديث جديد للتطبيق ({availableVersion}). يمكنك العمل بشكل طبيعي أو التحديث الآن.
          </span>
        )}
      </div>
      {readyToRestart ? (
        <button type="button" className="btn btn-primary btn-sm" onClick={onRestart}>
          <RotateCcw size={14} />
          <span>إعادة التشغيل الآن</span>
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onDownload}
          disabled={downloading}
        >
          {downloading ? "جاري التنزيل..." : "تنزيل التحديث"}
        </button>
      )}
    </div>
  );
}
