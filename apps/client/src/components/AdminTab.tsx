import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Archive } from "lucide-react";
import type {
  AppSettingsDto,
  MasterDataBundle,
  ServerDiagnosticsDto,
  UserSummary,
} from "../types/api";
import { AdminBackupsSection } from "./admin/AdminBackupsSection";
import { AdminGeneralSection } from "./admin/AdminGeneralSection";
import { AdminMasterDataSection } from "./admin/AdminMasterDataSection";
import { AdminUsersSection } from "./admin/AdminUsersSection";

type AdminSection =
  | "general"
  | "departments"
  | "diagnoses"
  | "admission-types"
  | "addresses"
  | "users"
  | "backups";

interface AdminTabProps {
  api: ReturnType<typeof import("../services/api").createApiClient>;
  onSettingsUpdated: (settings: AppSettingsDto) => void;
  onMasterDataChanged: () => Promise<void>;
  onOpenArchivedView: () => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export function AdminTab({
  api,
  onSettingsUpdated,
  onMasterDataChanged,
  onOpenArchivedView,
  onNotify,
}: AdminTabProps) {
  const [section, setSection] = useState<AdminSection>("general");
  const [settings, setSettings] = useState<AppSettingsDto | null>(null);
  const [diagnostics, setDiagnostics] = useState<ServerDiagnosticsDto | null>(null);
  const [master, setMaster] = useState<MasterDataBundle | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [s, d, m, u] = await Promise.all([
        api.getSettings(),
        api.getDiagnostics(),
        api.getMasterData(true),
        api.listUsers(),
      ]);
      setSettings(s);
      setDiagnostics(d);
      setMaster(m);
      setUsers(u);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "تعذر تحميل إعدادات النظام.",
        true,
      );
    }
  }, [api, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const tabs: { id: AdminSection; label: string }[] = [
    { id: "general", label: "إعدادات المستشفى والخادم" },
    { id: "backups", label: "النسخ الاحتياطي" },
    { id: "departments", label: "الأقسام" },
    { id: "diagnoses", label: "التشخيصات" },
    { id: "admission-types", label: "أنواع الحجز" },
    { id: "addresses", label: "العناوين" },
    { id: "users", label: "المستخدمون" },
  ];

  return (
    <div>
      {diagnostics && !diagnostics.pg_dump_available && (
        <div className="banner warning">
          <div className="banner-content">
            <AlertTriangle size={18} />
            <span>
              تحذير: أداة <strong>pg_dump.exe</strong> غير موجودة على الخادم؛ النسخ
              الاحتياطي التلقائي واليدوي متوقف حتى يتم ضبط <code>PG_DUMP_PATH</code>.
            </span>
          </div>
        </div>
      )}

      <div className="admin-subtabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${section === t.id ? "active" : ""}`}
            onClick={() => setSection(t.id)}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          className="chip"
          onClick={onOpenArchivedView}
          style={{ marginInlineStart: "auto" }}
        >
          <Archive size={13} style={{ marginInlineEnd: 4, verticalAlign: "middle" }} />
          عرض / استعادة السجلات المؤرشفة
        </button>
      </div>

      {section === "general" && (
        <AdminGeneralSection
          api={api}
          settings={settings}
          diagnostics={diagnostics}
          busy={busy}
          setBusy={setBusy}
          onSettingsUpdated={onSettingsUpdated}
          onReload={loadAll}
          onNotify={onNotify}
        />
      )}

      {section === "backups" && (
        <AdminBackupsSection
          api={api}
          diagnostics={diagnostics}
          busy={busy}
          setBusy={setBusy}
          onReload={loadAll}
          onNotify={onNotify}
        />
      )}

      {(section === "departments" ||
        section === "diagnoses" ||
        section === "admission-types" ||
        section === "addresses") &&
        master && (
          <AdminMasterDataSection
            api={api}
            kind={section}
            master={master}
            busy={busy}
            setBusy={setBusy}
            onReload={loadAll}
            onMasterDataChanged={onMasterDataChanged}
            onNotify={onNotify}
          />
        )}

      {section === "users" && (
        <AdminUsersSection
          api={api}
          users={users}
          busy={busy}
          setBusy={setBusy}
          onReload={loadAll}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
