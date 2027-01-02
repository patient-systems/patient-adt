import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import type { UpdateCheckResult } from "../types/api";
import { logLocalWarning } from "./api";
import { getCustomUpdateUrl, isTauriRuntime } from "./connection";

export async function checkForAppUpdate(
  serverBaseUrl: string,
): Promise<UpdateCheckResult | null> {
  if (!isTauriRuntime() || !serverBaseUrl) return null;
  try {
    const custom = getCustomUpdateUrl();
    return await invoke<UpdateCheckResult>("check_for_update", {
      serverBaseUrl,
      customEndpoint: custom || null,
    });
  } catch (err) {
    void logLocalWarning(
      err instanceof Error ? err.message : String(err),
      "checkForAppUpdate",
    );
    return null;
  }
}

export async function downloadAndInstallAppUpdate(
  serverBaseUrl: string,
): Promise<boolean> {
  if (!isTauriRuntime() || !serverBaseUrl) return false;
  const custom = getCustomUpdateUrl();
  return invoke<boolean>("download_and_install_update", {
    serverBaseUrl,
    customEndpoint: custom || null,
  });
}

export async function restartApplication(): Promise<void> {
  if (isTauriRuntime()) {
    await relaunch();
  } else {
    window.location.reload();
  }
}
