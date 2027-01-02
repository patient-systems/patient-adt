import { useCallback, useEffect, useRef, useState } from "react";
import { logLocalWarning } from "../services/api";
import {
  getAppVersion,
  probeServer,
  resolveServerConnection,
  type ConnectionSnapshot,
} from "../services/connection";
import { checkForAppUpdate } from "../services/updater";

export function useServerConnection() {
  const [clientVersion, setClientVersion] = useState(__APP_VERSION__);
  const [connection, setConnection] = useState<ConnectionSnapshot | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [networkLostBanner, setNetworkLostBanner] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);

  const connectionRef = useRef<ConnectionSnapshot | null>(null);
  const versionRef = useRef(__APP_VERSION__);
  const pollInFlightRef = useRef(false);
  connectionRef.current = connection;
  versionRef.current = clientVersion;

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

  return {
    clientVersion,
    versionRef,
    connection,
    setConnection,
    connectionRef,
    connecting,
    networkLostBanner,
    setNetworkLostBanner,
    updateVersion,
    setUpdateVersion,
    runDiscovery,
  };
}
