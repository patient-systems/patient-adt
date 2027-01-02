import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WifiOff } from "lucide-react";
import { AppHeader } from "./components/AppHeader";
import { AdminTab } from "./components/AdminTab";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { FirstRunSetupScreen } from "./components/FirstRunSetupScreen";
import { HomeTab } from "./components/HomeTab";
import { LoginScreen } from "./components/LoginScreen";
import { PrintTicket } from "./components/PrintTicket";
import { RegistrationTab } from "./components/RegistrationTab";
import { ServerSettingsModal } from "./components/ServerSettingsModal";
import { StatusBar } from "./components/StatusBar";
import { TabBar, type WorkspaceTab } from "./components/TabBar";
import { UpdateBanner } from "./components/UpdateBanner";
import { createApiClient, HttpApiError, logLocalWarning, reportClientError } from "./services/api";
import {
  getAppVersion,
  getLocalPrintModeOverride,
  probeServer,
  resolveServerConnection,
  setLocalPrintModeOverride,
  type ConnectionSnapshot,
} from "./services/connection";
import {
  checkForAppUpdate,
  downloadAndInstallAppUpdate,
  restartApplication,
} from "./services/updater";
import type {
  AdmissionDto,
  AppSettingsDto,
  FirstRunSetupRequest,
  MasterDataBundle,
  PrintMode,
  UserSummary,
} from "./types/api";

const EMPTY_MASTER_DATA: MasterDataBundle = {
  departments: [],
  diagnoses: [],
  admission_types: [],
  addresses: [],
};

const SESSION_TOKEN_KEY = "patient_adt_session_token";

export function App() {
  const [clientVersion, setClientVersion] = useState(__APP_VERSION__);
  const [connection, setConnection] = useState<ConnectionSnapshot | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [token, setToken] = useState<string | null>(() =>
    sessionStorage.getItem(SESSION_TOKEN_KEY),
  );
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [changePwOpen, setChangePwOpen] = useState(false);

  const [appSettings, setAppSettings] = useState<AppSettingsDto | null>(null);
  const [localPrintOverride, setLocalPrintOverride] = useState<PrintMode | null>(() =>
    getLocalPrintModeOverride(),
  );
  const [masterData, setMasterData] = useState<MasterDataBundle>(EMPTY_MASTER_DATA);

  // Workspace tabs
  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    { id: "home", kind: "home", title: "الواجهة الرئيسية", closable: false },
    { id: "registration", kind: "registration", title: "التسجيل", closable: false },
  ]);
  const [activeTabId, setActiveTabId] = useState("registration");
  const [editAdmissions, setEditAdmissions] = useState<Record<string, AdmissionDto>>({});
  const [archivedTrigger, setArchivedTrigger] = useState(0);

  // Global keyboard shortcut counters & print state
  const [homeRefreshCounter, setHomeRefreshCounter] = useState(0);
  const [saveTrigger, setSaveTrigger] = useState(0);
  const [resetTrigger, setResetTrigger] = useState(0);
  const [printTarget, setPrintTarget] = useState<AdmissionDto | null>(null);

  // Notifications & Updates
  const [networkLostBanner, setNetworkLostBanner] = useState(false);
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [mandatoryUpdateMsg, setMandatoryUpdateMsg] = useState<string | null>(null);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateReadyRestart, setUpdateReadyRestart] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const connectionRef = useRef<ConnectionSnapshot | null>(null);
  const tokenRef = useRef<string | null>(null);
  const versionRef = useRef(__APP_VERSION__);
  const pollInFlightRef = useRef(false);
  connectionRef.current = connection;
  tokenRef.current = token;
  versionRef.current = clientVersion;

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3600);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        getBaseUrl: () => connectionRef.current?.baseUrl ?? "",
        getToken: () => tokenRef.current,
        getClientVersion: () => versionRef.current,
        onUpgradeRequired: (msg) => setMandatoryUpdateMsg(msg),
        onUpdateRecommended: (srvVer) => {
          if (connectionRef.current?.baseUrl) {
            void checkForAppUpdate(connectionRef.current.baseUrl).then((res) => {
              if (res?.available && res.version) {
                setUpdateVersion(res.version);
              } else {
                setUpdateVersion(srvVer);
              }
            });
          }
        },
        onNetworkError: () => {
          setNetworkLostBanner(true);
          setConnection((prev) => (prev ? { ...prev, connected: false } : prev));
        },
        onUnauthorized: () => {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
          setToken(null);
          setUser(null);
        },
      }),
    [],
  );

  // Initial app version & LAN auto-discovery + self-healing connection
  const runDiscovery = useCallback(async () => {
    setConnecting(true);
    try {
      const snap = await resolveServerConnection();
      setConnection(snap);
      if (snap?.connected) {
        setNetworkLostBanner(false);
        const upd = await checkForAppUpdate(snap.baseUrl);
        if (upd?.available && upd.version) {
          setUpdateVersion(upd.version);
        }
      }
    } finally {
      setConnecting(false);
    }
  }, []);

  useEffect(() => {
    void getAppVersion().then((v) => setClientVersion(v));
    void runDiscovery();
  }, [runDiscovery]);

  // Capture unhandled webview errors and rejected promises cleanly.
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      void reportClientError(
        connectionRef.current?.baseUrl ?? "",
        versionRef.current,
        event.message || "Unhandled UI error",
        `${event.filename}:${event.lineno}`,
      );
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : String(event.reason ?? "Unhandled promise rejection");
      void reportClientError(
        connectionRef.current?.baseUrl ?? "",
        versionRef.current,
        reason,
        "unhandledrejection",
      );
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  // Periodic health polling with automatic self-healing LAN rediscovery when disconnected.
  useEffect(() => {
    const interval = window.setInterval(async () => {
      const current = connectionRef.current;
      if (!current || pollInFlightRef.current) {
        return;
      }
      pollInFlightRef.current = true;
      try {
        const { health, latencyMs } = await probeServer(current.baseUrl);
        setNetworkLostBanner(false);
        setConnection({
          baseUrl: current.baseUrl,
          serverName: health.server_name,
          serverVersion: health.server_version,
          hospitalName: health.hospital_name,
          showHospitalNameOnLogin: health.show_hospital_name_on_login,
          connected: health.db_connected,
          setupRequired: Boolean(health.setup_required),
          latencyMs,
          manual: current.manual,
        });
      } catch (err) {
        void logLocalWarning(
          err instanceof Error ? err.message : String(err),
          "healthPoll",
        );
        // Attempt silent self-healing discovery in the background (DHCP IP may have changed).
        const recovered = await resolveServerConnection();
        if (recovered) {
          setNetworkLostBanner(false);
          setConnection(recovered);
        } else {
          setNetworkLostBanner(true);
          setConnection((prev) => (prev ? { ...prev, connected: false } : prev));
        }
      } finally {
        pollInFlightRef.current = false;
      }
    }, 15000);
    return () => window.clearInterval(interval);
  }, []);

  const loadWorkspaceBootstrap = useCallback(async () => {
    try {
      const [bundle, settings] = await Promise.all([
        api.getMasterData(false),
        api.getSettings(),
      ]);
      setMasterData(bundle);
      setAppSettings(settings);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "تعذر تحميل القوائم الأساسية.",
        true,
      );
    }
  }, [api, notify]);

  // Restore session if token exists and server is connected.
  useEffect(() => {
    if (!token || user || !connection?.connected) return;
    void api
      .me()
      .then(async (profile) => {
        setUser(profile);
        if (!profile.must_change_password) {
          await loadWorkspaceBootstrap();
        }
      })
      .catch((err) => {
        if (err instanceof HttpApiError && (err.status === 401 || err.status === 403)) {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
          setToken(null);
        } else {
          void logLocalWarning(
            err instanceof Error ? err.message : String(err),
            "restoreSession",
          );
        }
      });
  }, [token, user, connection?.connected, api, loadWorkspaceBootstrap]);

  // Show/hide Admin tab based on role.
  useEffect(() => {
    if (!user) return;
    setTabs((prev) => {
      const hasAdmin = prev.some((t) => t.id === "admin");
      if (user.role === "admin" && !hasAdmin) {
        return [
          ...prev,
          { id: "admin", kind: "admin", title: "إدارة النظام", closable: false },
        ];
      }
      if (user.role !== "admin" && hasAdmin) {
        return prev.filter((t) => t.id !== "admin");
      }
      return prev;
    });
  }, [user]);

  // Global keyboard shortcuts: F1 (Save) & F5 (Refresh / Reset) overriding browser defaults.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "F1") {
        e.preventDefault();
        if (activeTabId === "registration" || activeTabId.startsWith("edit-")) {
          setSaveTrigger((n) => n + 1);
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        if (activeTabId === "home") {
          setHomeRefreshCounter((n) => n + 1);
        } else if (activeTabId === "registration") {
          setResetTrigger((n) => n + 1);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTabId]);

  const effectivePrintMode: PrintMode =
    localPrintOverride ?? appSettings?.default_print_mode ?? "a4_a5";
  const hospitalName =
    appSettings?.hospital_name ?? connection?.hospitalName ?? "دخول وخروج المرضى";

  const triggerPrint = useCallback((admission: AdmissionDto) => {
    setPrintTarget(admission);
    window.setTimeout(() => {
      window.print();
    }, 80);
  }, []);

  const handleFirstRunSetup = async (payload: FirstRunSetupRequest) => {
    const res = await api.firstRunSetup(payload);
    sessionStorage.setItem(SESSION_TOKEN_KEY, res.token);
    setToken(res.token);
    setUser(res.user);
    setConnection((prev) =>
      prev
        ? {
            ...prev,
            hospitalName: payload.hospital_name,
            showHospitalNameOnLogin: payload.show_hospital_name_on_login,
            setupRequired: false,
          }
        : prev,
    );
    await loadWorkspaceBootstrap();
    notify("تم إعداد النظام بنجاح. مرحبًا بك!");
  };

  const handleLogin = async (username: string, password: string) => {
    setLoginError(null);
    try {
      const res = await api.login(username, password);
      sessionStorage.setItem(SESSION_TOKEN_KEY, res.token);
      setToken(res.token);
      setUser(res.user);
      if (!res.user.must_change_password) {
        await loadWorkspaceBootstrap();
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "تعذر تسجيل الدخول.");
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch (err) {
      void logLocalWarning(
        err instanceof Error ? err.message : String(err),
        "logout",
      );
    }
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    setToken(null);
    setUser(null);
    setActiveTabId("registration");
    setTabs([
      { id: "home", kind: "home", title: "الواجهة الرئيسية", closable: false },
      { id: "registration", kind: "registration", title: "التسجيل", closable: false },
    ]);
    setEditAdmissions({});
  };

  const handlePasswordChange = async (currentPw: string, newPw: string) => {
    const updated = await api.changePassword({
      current_password: currentPw,
      new_password: newPw,
    });
    setUser(updated);
    setChangePwOpen(false);
    notify("تم تحديث كلمة المرور بنجاح.");
    await loadWorkspaceBootstrap();
  };

  const openEditTab = (admission: AdmissionDto) => {
    const tabId = `edit-${admission.id}`;
    setEditAdmissions((prev) => ({ ...prev, [tabId]: admission }));
    setTabs((prev) => {
      if (prev.some((t) => t.id === tabId)) return prev;
      return [
        ...prev,
        {
          id: tabId,
          kind: "edit",
          title: `حجز ${admission.admission_number}`,
          closable: true,
          admissionId: admission.id,
        },
      ];
    });
    setActiveTabId(tabId);
  };

  const closeTab = (tabId: string) => {
    setTabs((prev) => prev.filter((t) => t.id !== tabId));
    setEditAdmissions((prev) => {
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    if (activeTabId === tabId) {
      setActiveTabId("home");
    }
  };

  const handleDownloadUpdate = async () => {
    if (!connection?.baseUrl) return;
    setUpdateDownloading(true);
    setUpdateError(null);
    try {
      const installed = await downloadAndInstallAppUpdate(connection.baseUrl);
      if (installed) {
        setUpdateReadyRestart(true);
      } else {
        setUpdateVersion(null);
      }
    } catch (err) {
      setUpdateError(
        err instanceof Error ? err.message : "فشل تنزيل التحديث.",
      );
    } finally {
      setUpdateDownloading(false);
    }
  };

  const handleChangeLocalPrintMode = (mode: PrintMode) => {
    setLocalPrintModeOverride(mode);
    setLocalPrintOverride(mode);
  };

  if (!user) {
    if (connection?.connected && connection.setupRequired) {
      return (
        <>
          <FirstRunSetupScreen
            serverName={connection.serverName}
            onComplete={handleFirstRunSetup}
          />
          <UpdateBanner
            availableVersion={updateVersion}
            mandatoryMessage={mandatoryUpdateMsg}
            downloading={updateDownloading}
            readyToRestart={updateReadyRestart}
            error={updateError}
            onDownload={() => void handleDownloadUpdate()}
            onRestart={() => void restartApplication()}
          />
        </>
      );
    }

    return (
      <>
        <LoginScreen
          connection={connection}
          connecting={connecting}
          error={loginError}
          onLogin={handleLogin}
          onOpenSettings={() => setSettingsOpen(true)}
          onRetryConnection={() => void runDiscovery()}
        />
        <ServerSettingsModal
          open={settingsOpen}
          currentConnection={connection}
          printMode={effectivePrintMode}
          onChangePrintMode={handleChangeLocalPrintMode}
          onConnected={(snap) => {
            setConnection(snap);
            setNetworkLostBanner(false);
            setSettingsOpen(false);
          }}
          onClose={() => setSettingsOpen(false)}
        />
        <UpdateBanner
          availableVersion={updateVersion}
          mandatoryMessage={mandatoryUpdateMsg}
          downloading={updateDownloading}
          readyToRestart={updateReadyRestart}
          error={updateError}
          onDownload={() => void handleDownloadUpdate()}
          onRestart={() => void restartApplication()}
        />
      </>
    );
  }

  return (
    <>
      <div className="app-shell">
        <AppHeader
          hospitalName={hospitalName}
          user={user}
          onChangePassword={() => setChangePwOpen(true)}
          onLogout={() => void handleLogout()}
        />

        <TabBar
          tabs={tabs}
          activeTabId={activeTabId}
          onSelect={setActiveTabId}
          onClose={closeTab}
        />

        <UpdateBanner
          availableVersion={updateVersion}
          mandatoryMessage={mandatoryUpdateMsg}
          downloading={updateDownloading}
          readyToRestart={updateReadyRestart}
          error={updateError}
          onDownload={() => void handleDownloadUpdate()}
          onRestart={() => void restartApplication()}
        />

        {networkLostBanner && (
          <div className="banner error no-print" style={{ margin: "10px 20px 0" }}>
            <div className="banner-content">
              <WifiOff size={16} />
              <span>
                انقطع الاتصال بالخادم المركزي. بياناتك غير المحفوظة آمنة ولن تضيع.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void runDiscovery()}
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        <main className="workspace-main">
          <div style={{ display: activeTabId === "home" ? "block" : "none" }}>
            <HomeTab
              api={api}
              user={user}
              refreshToken={homeRefreshCounter}
              archivedTrigger={archivedTrigger}
              onNewAdmission={() => setActiveTabId("registration")}
              onEditAdmission={openEditTab}
              onPrintAdmission={triggerPrint}
              onNotify={notify}
            />
          </div>

          <div style={{ display: activeTabId === "registration" ? "block" : "none" }}>
            <RegistrationTab
              api={api}
              masterData={masterData}
              onMasterDataChanged={loadWorkspaceBootstrap}
              isActive={activeTabId === "registration"}
              saveTrigger={saveTrigger}
              resetTrigger={resetTrigger}
              onSaved={() => {
                setHomeRefreshCounter((n) => n + 1);
              }}
              onPrintAdmission={triggerPrint}
              onNotify={notify}
            />
          </div>

          {tabs
            .filter((t) => t.kind === "edit" && editAdmissions[t.id])
            .map((t) => (
              <div
                key={t.id}
                style={{ display: activeTabId === t.id ? "block" : "none" }}
              >
                <RegistrationTab
                  api={api}
                  masterData={masterData}
                  onMasterDataChanged={loadWorkspaceBootstrap}
                  editingAdmission={editAdmissions[t.id]}
                  isActive={activeTabId === t.id}
                  saveTrigger={saveTrigger}
                  resetTrigger={resetTrigger}
                  onSaved={(updated) => {
                    setEditAdmissions((prev) => ({ ...prev, [t.id]: updated }));
                    setHomeRefreshCounter((n) => n + 1);
                  }}
                  onPrintAdmission={triggerPrint}
                  onNotify={notify}
                />
              </div>
            ))}

          {user.role === "admin" && (
            <div style={{ display: activeTabId === "admin" ? "block" : "none" }}>
              <AdminTab
                api={api}
                onSettingsUpdated={(updated) => {
                  setAppSettings(updated);
                  setConnection((prev) =>
                    prev ? { ...prev, hospitalName: updated.hospital_name } : prev,
                  );
                }}
                onMasterDataChanged={loadWorkspaceBootstrap}
                onOpenArchivedView={() => {
                  setArchivedTrigger((n) => n + 1);
                  setActiveTabId("home");
                  setHomeRefreshCounter((n) => n + 1);
                }}
                onNotify={notify}
              />
            </div>
          )}
        </main>

        <StatusBar
          connection={connection}
          clientVersion={clientVersion}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </div>

      <PrintTicket
        admission={printTarget}
        hospitalName={hospitalName}
        mode={effectivePrintMode}
      />

      <ChangePasswordModal
        open={user.must_change_password || changePwOpen}
        forced={user.must_change_password}
        onSubmit={handlePasswordChange}
        onCancel={() => setChangePwOpen(false)}
      />

      <ServerSettingsModal
        open={settingsOpen}
        currentConnection={connection}
        printMode={effectivePrintMode}
        onChangePrintMode={handleChangeLocalPrintMode}
        onConnected={(snap) => {
          setConnection(snap);
          setNetworkLostBanner(false);
          setSettingsOpen(false);
        }}
        onClose={() => setSettingsOpen(false)}
      />

      {toast && (
        <div
          className={`toast ${toast.isError ? "error" : ""}`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      )}
    </>
  );
}
export default App;
