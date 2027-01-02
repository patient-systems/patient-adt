import { invoke } from "@tauri-apps/api/core";
import type {
  CachedServerEndpoint,
  DiscoveredServer,
  HealthResponse,
  PrintMode,
} from "../types/api";

const BROWSER_ENDPOINT_KEY = "patient_adt_endpoint_fallback_v1";
const LOCAL_PRINT_MODE_KEY = "patient_adt_local_print_mode_v1";
const CUSTOM_UPDATE_URL_KEY = "patient_adt_custom_update_url_v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export async function getAppVersion(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      return await invoke<string>("get_app_version");
    } catch (err) {
      console.warn("Failed to read Tauri app version; using build version:", err);
      return __APP_VERSION__;
    }
  }
  return __APP_VERSION__;
}

export async function getCachedEndpoint(): Promise<CachedServerEndpoint | null> {
  if (isTauriRuntime()) {
    return invoke<CachedServerEndpoint | null>("get_cached_endpoint");
  }
  try {
    const raw = localStorage.getItem(BROWSER_ENDPOINT_KEY);
    return raw ? (JSON.parse(raw) as CachedServerEndpoint) : null;
  } catch (err) {
    console.warn("Failed to parse cached endpoint fallback:", err);
    return null;
  }
}

export async function saveCachedEndpoint(
  baseUrl: string,
  serverName: string,
  manual: boolean,
): Promise<CachedServerEndpoint> {
  const normalized = normalizeUrl(baseUrl);
  if (isTauriRuntime()) {
    return invoke<CachedServerEndpoint>("save_endpoint", {
      baseUrl: normalized,
      serverName,
      manual,
    });
  }
  const entry: CachedServerEndpoint = {
    base_url: normalized,
    server_name: serverName,
    last_verified_ms: Date.now(),
    manual,
  };
  localStorage.setItem(BROWSER_ENDPOINT_KEY, JSON.stringify(entry));
  return entry;
}

export async function probeServer(
  baseUrl: string,
): Promise<{ health: HealthResponse; latencyMs: number }> {
  const normalized = normalizeUrl(baseUrl);
  if (isTauriRuntime()) {
    const [health, latencyMs] = await invoke<[HealthResponse, number]>(
      "probe_server",
      { baseUrl: normalized },
    );
    return { health, latencyMs };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const started = performance.now();
    const res = await fetch(`${normalized}/api/v1/health`, {
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`استجاب الخادم بحالة غير متوقعة: ${res.status}`);
    }
    const health = (await res.json()) as HealthResponse;
    if (health.service !== "patient-adt") {
      throw new Error("العنوان المحدد لا يشير إلى خادم دخول وخروج المرضى.");
    }
    return { health, latencyMs: Math.round(performance.now() - started) };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function discoverLanServer(): Promise<DiscoveredServer | null> {
  if (isTauriRuntime()) {
    try {
      return await invoke<DiscoveredServer | null>("discover_server", {
        discoveryPort: 47821,
        timeoutMs: 2800,
      });
    } catch (err) {
      console.warn("LAN auto-discovery failed:", err);
      return null;
    }
  }
  return null;
}

export function getLocalPrintModeOverride(): PrintMode | null {
  const raw = localStorage.getItem(LOCAL_PRINT_MODE_KEY);
  return raw === "a4_a5" || raw === "thermal_80mm" ? raw : null;
}

export function setLocalPrintModeOverride(mode: PrintMode | null): void {
  if (!mode) {
    localStorage.removeItem(LOCAL_PRINT_MODE_KEY);
  } else {
    localStorage.setItem(LOCAL_PRINT_MODE_KEY, mode);
  }
}

export function getCustomUpdateUrl(): string {
  return localStorage.getItem(CUSTOM_UPDATE_URL_KEY) ?? "";
}

export function setCustomUpdateUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) {
    localStorage.removeItem(CUSTOM_UPDATE_URL_KEY);
  } else {
    localStorage.setItem(CUSTOM_UPDATE_URL_KEY, trimmed);
  }
}

export interface ConnectionSnapshot {
  baseUrl: string;
  serverName: string;
  serverVersion: string;
  hospitalName: string;
  showHospitalNameOnLogin: boolean;
  connected: boolean;
  setupRequired: boolean;
  latencyMs: number | null;
  manual: boolean;
}

/**
 * 3-tier self-healing LAN connection resolver:
 * 1. Cached endpoint (fast path)
 * 2. Pure-Rust UDP LAN auto-discovery (automatic fallback if DHCP IP changed)
 * 3. Manual endpoint entry (caller shows ServerSettingsModal if null)
 */
export async function resolveServerConnection(): Promise<ConnectionSnapshot | null> {
  const cached = await getCachedEndpoint();

  if (cached) {
    try {
      const { health, latencyMs } = await probeServer(cached.base_url);
      return {
        baseUrl: cached.base_url,
        serverName: health.server_name,
        serverVersion: health.server_version,
        hospitalName: health.hospital_name,
        showHospitalNameOnLogin: health.show_hospital_name_on_login,
        connected: health.db_connected,
        setupRequired: Boolean(health.setup_required),
        latencyMs,
        manual: cached.manual,
      };
    } catch {
      // Cached endpoint failed (e.g., DHCP IP changed after router reboot); fall through to discovery.
    }
  }

  const discovered = await discoverLanServer();
  if (discovered) {
    try {
      const { health, latencyMs } = await probeServer(discovered.base_url);
      await saveCachedEndpoint(discovered.base_url, health.server_name, false);
      return {
        baseUrl: discovered.base_url,
        serverName: health.server_name,
        serverVersion: health.server_version,
        hospitalName: health.hospital_name,
        showHospitalNameOnLogin: health.show_hospital_name_on_login,
        connected: health.db_connected,
        setupRequired: Boolean(health.setup_required),
        latencyMs,
        manual: false,
      };
    } catch (err) {
      console.warn("Discovered server beacon failed health probe:", err);
    }
  }

  // Fallback for browser dev mode if running locally against localhost:8080
  if (!isTauriRuntime() && !cached) {
    try {
      const { health, latencyMs } = await probeServer("http://127.0.0.1:8080");
      return {
        baseUrl: "http://127.0.0.1:8080",
        serverName: health.server_name,
        serverVersion: health.server_version,
        hospitalName: health.hospital_name,
        showHospitalNameOnLogin: health.show_hospital_name_on_login,
        connected: health.db_connected,
        setupRequired: Boolean(health.setup_required),
        latencyMs,
        manual: false,
      };
    } catch {
      return null;
    }
  }

  return null;
}
