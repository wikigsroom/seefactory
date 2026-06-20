import { useAuthStore } from "./authStore";

export type ApiResponse<T> = {
  success: boolean;
  message?: string;
  data: T;
  code?: string | number;
  userMessage?: string;
  fieldErrors?: Record<string, string>;
  retryable?: boolean;
  action?: string;
  requestId?: string;
};

export type AdminApiError = Error & {
  code?: string | number;
  statusCode?: number;
  fieldErrors?: Record<string, string>;
  retryable?: boolean;
  action?: string;
  requestId?: string;
};

const API_BASE = (import.meta.env.VITE_API_BASE || "http://127.0.0.1:10087/api/v1/admin").replace(/\/$/, "");
const ADMIN_CLIENT_VERSION = import.meta.env.VITE_ADMIN_CLIENT_VERSION || "0.1.0";
let refreshPromise: Promise<boolean> | null = null;

type ApiRequestInit = RequestInit & {
  noAuth?: boolean;
  skipRefresh?: boolean;
};

export function resolveAdminUrl(path: string) {
  if (/^https?:\/\//.test(path)) return path;
  if (path.startsWith("/api/")) {
    return `${new URL(API_BASE).origin}${path}`;
  }
  return `${API_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
}

function makeError<T>(response: Response, json: Partial<ApiResponse<T>>) {
  const error = new Error(json.userMessage || json.message || "请求失败") as AdminApiError;
  error.code = json.code;
  error.statusCode = response.status;
  error.fieldErrors = json.fieldErrors;
  error.retryable = json.retryable;
  error.action = json.action;
  error.requestId = json.requestId;
  return error;
}

function shouldRefresh<T>(response: Response, json: Partial<ApiResponse<T>>) {
  return response.status === 401 && ["TOKEN_INVALID", "AUTH_REQUIRED"].includes(String(json.code || ""));
}

async function readJson<T>(response: Response) {
  try {
    return (await response.json()) as ApiResponse<T>;
  } catch {
    return {
      success: false,
      message: response.statusText || "请求失败",
      data: null as T
    };
  }
}

async function send<T>(path: string, init: ApiRequestInit = {}) {
  const token = useAuthStore.getState().accessToken;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-admin-client-version": ADMIN_CLIENT_VERSION,
      ...(!init.noAuth && token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {})
    }
  });
  const json = await readJson<T>(response);
  return { response, json };
}

async function refreshAdminAuth() {
  const refreshToken = useAuthStore.getState().refreshToken;
  if (!refreshToken) return false;
  if (!refreshPromise) {
    refreshPromise = send<{
      accessToken: string;
      refreshToken: string;
      user?: { id: string; account: string; nickname: string; role: string };
      admin?: { id: string; account: string; nickname: string; role: string };
    }>("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
      noAuth: true
    })
      .then(({ response, json }) => {
        if (!response.ok || json.success === false) {
          throw makeError(response, json);
        }
        const admin = json.data.admin || json.data.user;
        if (!admin) throw new Error("刷新登录态失败");
        useAuthStore.getState().setAuth({
          accessToken: json.data.accessToken,
          refreshToken: json.data.refreshToken,
          admin
        });
        return true;
      })
      .catch(() => {
        useAuthStore.getState().logout();
        return false;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiRequest<T>(path: string, init: ApiRequestInit = {}) {
  let { response, json } = await send<T>(path, init);
  if (!response.ok || json.success === false) {
    if (!init.skipRefresh && shouldRefresh(response, json)) {
      const refreshed = await refreshAdminAuth();
      if (refreshed) {
        ({ response, json } = await send<T>(path, { ...init, skipRefresh: true }));
        if (response.ok && json.success !== false) {
          return json.data;
        }
      }
      useAuthStore.getState().logout();
    }
    throw makeError(response, json);
  }
  return json.data;
}

export async function logoutRemote() {
  const refreshToken = useAuthStore.getState().refreshToken;
  try {
    await apiRequest("/auth/logout", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
      skipRefresh: true
    });
  } finally {
    useAuthStore.getState().logout();
  }
}

export async function downloadAdminFile(path: string, filename = "seefactory-export.csv") {
  const isExternalUrl = /^https?:\/\//.test(path) && new URL(path).origin !== new URL(API_BASE).origin;
  if (isExternalUrl) {
    const link = document.createElement("a");
    link.href = path;
    link.download = filename;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const download = async () => {
    const token = useAuthStore.getState().accessToken;
    return fetch(resolveAdminUrl(path), {
      headers: {
        "x-admin-client-version": ADMIN_CLIENT_VERSION,
        ...(token ? { authorization: `Bearer ${token}` } : {})
      }
    });
  };
  let response = await download();
  if (response.status === 401 && await refreshAdminAuth()) {
    response = await download();
  }
  if (!response.ok) {
    throw new Error("导出文件下载失败");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export type ExportTask = {
  id: string;
  _id?: string;
  fileUrl?: string;
  totalRows?: number;
  status?: "queued" | "processing" | "success" | "failed";
  failureReason?: string;
};

function exportTaskId(task: ExportTask) {
  return task.id || task._id || "";
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function waitForExportTask(
  task: ExportTask,
  options: { intervalMs?: number; maxAttempts?: number } = {}
) {
  const intervalMs = options.intervalMs ?? 1200;
  const maxAttempts = options.maxAttempts ?? 60;
  let current = task;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (current.status === "success" && current.fileUrl) return current;
    if (current.status === "failed") {
      throw new Error(current.failureReason || "导出任务失败");
    }
    await sleep(intervalMs);
    const id = exportTaskId(current);
    if (!id) throw new Error("导出任务 ID 缺失");
    current = await apiRequest<ExportTask>(`/export-tasks/${id}`);
  }

  throw new Error("导出任务仍在处理，请稍后到导出任务列表下载");
}

export async function downloadExportTask(task: ExportTask, filename = "seefactory-export.csv") {
  const readyTask = await waitForExportTask(task);
  const id = exportTaskId(readyTask);
  await downloadAdminFile(`/export-tasks/${id}/download`, filename);
  return readyTask;
}

export type Paged<T> = {
  list: T[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
};
