import { invoke } from "@tauri-apps/api/core";
import type {
  AdmissionDto,
  AppSettingsDto,
  BackupRunDto,
  ChangePasswordRequest,
  CodedMasterItem,
  CreateAdmissionRequest,
  CreateUserRequest,
  DuplicateCheckResponse,
  FirstRunSetupRequest,
  LoginResponse,
  MasterDataBundle,
  NamedMasterItem,
  PaginatedAdmissionsResponse,
  PatientDto,
  ServerDiagnosticsDto,
  UpdateAdmissionRequest,
  UpdateAppSettingsRequest,
  UpdateUserRequest,
  UserSummary,
  ApiError,
} from "../types/api";
import { isTauriRuntime } from "./connection";

export class HttpApiError extends Error {
  status: number;
  apiError: ApiError;

  constructor(status: number, apiError: ApiError) {
    super(apiError.message);
    this.name = "HttpApiError";
    this.status = status;
    this.apiError = apiError;
  }
}

export interface ApiClientHooks {
  getBaseUrl: () => string;
  getToken: () => string | null;
  getClientVersion: () => string;
  onUpgradeRequired: (message: string) => void;
  onUpdateRecommended: (serverVersion: string) => void;
  onNetworkError: () => void;
  onUnauthorized: () => void;
}

export function createApiClient(hooks: ApiClientHooks) {
  async function request<T>(
    path: string,
    options: RequestInit & { idempotencyKey?: string; skipAuthError?: boolean } = {},
  ): Promise<T> {
    const baseUrl = hooks.getBaseUrl().replace(/\/+$/, "");
    if (!baseUrl) {
      throw new HttpApiError(0, {
        code: "INTERNAL_ERROR",
        message: "لم يتم ضبط عنوان الخادم بعد. افتح إعدادات الاتصال للربط بالخادم.",
      });
    }

    const headers = new Headers(options.headers);
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    headers.set("X-Client-Version", hooks.getClientVersion());

    const token = hooks.getToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (options.idempotencyKey) {
      headers.set("Idempotency-Key", options.idempotencyKey);
    }

    let response: Response;
    const controller = new AbortController();
    const callerSignal = options.signal;
    const onCallerAbort = () => controller.abort();
    if (callerSignal) {
      if (callerSignal.aborted) {
        controller.abort();
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
    } catch {
      hooks.onNetworkError();
      throw new HttpApiError(0, {
        code: "INTERNAL_ERROR",
        message:
          "تعذر الاتصال بالخادم المركزي. تم الاحتفاظ ببياناتك غير المحفوظة محليًا؛ يرجى إعادة المحاولة.",
      });
    } finally {
      window.clearTimeout(timer);
      if (callerSignal) {
        callerSignal.removeEventListener("abort", onCallerAbort);
      }
    }

    const updateAvailable = response.headers.get("x-update-available") === "true";
    const serverVersion = response.headers.get("x-server-version") ?? "";
    if (updateAvailable && serverVersion) {
      hooks.onUpdateRecommended(serverVersion);
    }

    if (response.status === 426) {
      let body: ApiError = {
        code: "UPGRADE_REQUIRED",
        message: "هذا الإصدار من التطبيق قديم. يرجى إعادة التشغيل لتثبيت التحديث الإلزامي.",
      };
      try {
        body = (await response.json()) as ApiError;
      } catch {
        // Use fallback.
      }
      hooks.onUpgradeRequired(body.message);
      throw new HttpApiError(426, body);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    if (!response.ok) {
      let body: ApiError = {
        code: "INTERNAL_ERROR",
        message: "تعذر تنفيذ الطلب. يرجى المحاولة مرة أخرى.",
      };
      try {
        body = (await response.json()) as ApiError;
      } catch {
        // Keep friendly Arabic fallback.
      }
      if (response.status === 401 && !options.skipAuthError) {
        hooks.onUnauthorized();
      }
      throw new HttpApiError(response.status, body);
    }

    return (await response.json()) as T;
  }

  return {
    firstRunSetup: (payload: FirstRunSetupRequest) =>
      request<LoginResponse>("/api/v1/setup/initialize", {
        method: "POST",
        body: JSON.stringify(payload),
        skipAuthError: true,
      }),
    login: (username: string, password: string) =>
      request<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
        skipAuthError: true,
      }),
    logout: () => request<void>("/api/v1/auth/logout", { method: "POST" }),
    me: () => request<UserSummary>("/api/v1/auth/me"),
    changePassword: (payload: ChangePasswordRequest) =>
      request<UserSummary>("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getMasterData: (includeInactive = false) =>
      request<MasterDataBundle>(
        `/api/v1/master-data?include_inactive=${includeInactive ? "true" : "false"}`,
      ),
    quickAddAddress: (name: string) =>
      request<NamedMasterItem>("/api/v1/master-data/addresses/quick", {
        method: "POST",
        body: JSON.stringify({ name, is_active: true }),
      }),

    searchPatients: (q: string) =>
      request<PatientDto[]>(
        `/api/v1/patients/search?q=${encodeURIComponent(q)}`,
      ),
    checkNationalId: (nationalId: string) =>
      request<DuplicateCheckResponse>(
        `/api/v1/patients/check-national-id?national_id=${encodeURIComponent(nationalId)}`,
      ),

    listAdmissions: (params: {
      search?: string;
      status?: string;
      todayOnly?: boolean;
      fromDate?: string;
      toDate?: string;
      includeArchived?: boolean;
      page: number;
      pageSize: number;
    }) => {
      const qs = new URLSearchParams();
      if (params.search?.trim()) qs.set("search", params.search.trim());
      if (params.status && params.status !== "all") qs.set("status", params.status);
      if (params.todayOnly) qs.set("today_only", "true");
      if (params.fromDate?.trim()) qs.set("from_date", params.fromDate.trim());
      if (params.toDate?.trim()) qs.set("to_date", params.toDate.trim());
      if (params.includeArchived) qs.set("include_archived", "true");
      qs.set("page", String(params.page));
      qs.set("page_size", String(params.pageSize));
      return request<PaginatedAdmissionsResponse>(`/api/v1/admissions?${qs.toString()}`);
    },
    getAdmission: (id: string) =>
      request<AdmissionDto>(`/api/v1/admissions/${id}`),
    createAdmission: (payload: CreateAdmissionRequest, idempotencyKey: string) =>
      request<AdmissionDto>("/api/v1/admissions", {
        method: "POST",
        body: JSON.stringify(payload),
        idempotencyKey,
      }),
    updateAdmission: (id: string, payload: UpdateAdmissionRequest) =>
      request<AdmissionDto>(`/api/v1/admissions/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    dischargeAdmission: (id: string, notes?: string) =>
      request<AdmissionDto>(`/api/v1/admissions/${id}/discharge`, {
        method: "POST",
        body: JSON.stringify({ notes: notes?.trim() || null }),
      }),
    softDeleteAdmission: (id: string, reason: string) =>
      request<AdmissionDto>(`/api/v1/admissions/${id}`, {
        method: "DELETE",
        body: JSON.stringify({ reason }),
      }),
    restoreAdmission: (id: string) =>
      request<AdmissionDto>(`/api/v1/admissions/${id}/restore`, {
        method: "POST",
      }),

    getSettings: () => request<AppSettingsDto>("/api/v1/settings"),
    updateSettings: (payload: UpdateAppSettingsRequest) =>
      request<AppSettingsDto>("/api/v1/admin/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    getDiagnostics: () =>
      request<ServerDiagnosticsDto>("/api/v1/admin/diagnostics"),
    runBackupNow: () =>
      request<BackupRunDto>("/api/v1/admin/backups/run", { method: "POST" }),

    listUsers: () => request<UserSummary[]>("/api/v1/admin/users"),
    createUser: (payload: CreateUserRequest) =>
      request<UserSummary>("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateUser: (id: string, payload: UpdateUserRequest) =>
      request<UserSummary>(`/api/v1/admin/users/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    createCodedMaster: (
      kind: "departments" | "diagnoses",
      payload: { code: string; name: string; is_active: boolean },
    ) =>
      request<CodedMasterItem>(`/api/v1/admin/master-data/${kind}`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateCodedMaster: (
      kind: "departments" | "diagnoses",
      id: string,
      payload: { code: string; name: string; is_active: boolean },
    ) =>
      request<CodedMasterItem>(`/api/v1/admin/master-data/${kind}/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    createNamedMaster: (
      kind: "admission-types" | "addresses",
      payload: { name: string; is_active: boolean },
    ) =>
      request<NamedMasterItem>(`/api/v1/admin/master-data/${kind}`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateNamedMaster: (
      kind: "admission-types" | "addresses",
      id: string,
      payload: { name: string; is_active: boolean },
    ) =>
      request<NamedMasterItem>(`/api/v1/admin/master-data/${kind}/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
  };
}

export async function logLocalWarning(
  message: string,
  context?: string,
): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await invoke("log_client_error", { level: "warn", message, context });
    } catch (err) {
      console.warn("Failed to write local client warning:", err);
    }
  } else {
    console.warn(`[${context ?? "client"}] ${message}`);
  }
}

export async function reportClientError(
  baseUrl: string,
  clientVersion: string,
  message: string,
  context?: string,
): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await invoke("log_client_error", { level: "error", message, context });
    } catch (err) {
      console.warn("Failed to write local client error:", err);
    }
  } else {
    console.error(`[${context ?? "client"}] ${message}`);
  }
  if (!baseUrl) return;
  try {
    await fetch(`${baseUrl.replace(/\/+$/, "")}/api/v1/client-errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        level: "error",
        message,
        context,
        client_version: clientVersion,
      }),
    });
  } catch {
    // Server may be offline when reporting the error; local log was already written.
  }
}
