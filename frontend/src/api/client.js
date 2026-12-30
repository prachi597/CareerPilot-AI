const RAW_API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:4000";

export const API_BASE_URL = RAW_API_BASE_URL.replace(/\/+$/, "");

const NO_RETRY_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
]);

let inMemoryAccessToken = null;
let inFlightRefreshPromise = null;
let sessionVersion = 0;
let sessionListeners = {
  onTokenRefreshed: null,
  onSessionExpired: null,
};

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setAccessToken(token) {
  inMemoryAccessToken = typeof token === "string" && token ? token : null;
  sessionVersion += 1;
}

export function clearAccessToken() {
  inMemoryAccessToken = null;
  sessionVersion += 1;
}

export function getSessionVersion() {
  return sessionVersion;
}

export function configureSessionCallbacks({
  onTokenRefreshed = null,
  onSessionExpired = null,
} = {}) {
  sessionListeners = {
    onTokenRefreshed,
    onSessionExpired,
  };
}

function buildUrl(path) {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

function normalizePath(path) {
  const withoutQuery = path.split("?")[0];
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

async function parseJsonSafe(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function normalizeErrorResponse(response, data) {
  const code =
    typeof data?.error?.code === "string" && data.error.code
      ? data.error.code
      : "request_error";
  const message =
    typeof data?.error?.message === "string" && data.error.message
      ? data.error.message
      : `Request failed with status ${response.status}.`;
  return new ApiError(code, message, response.status);
}

async function executeFetch(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throw new ApiError(
      "network_error",
      "Unable to reach the server. Please check that the API is running and try again.",
      0
    );
  }
}

/**
 * Perform at most one concurrent POST /auth/refresh request.
 * Uses a single shared promise so parallel 401s or React StrictMode double-mounts
 * never race on a rotated HttpOnly refresh cookie.
 */
export function refreshAccessToken() {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  const versionAtStart = sessionVersion;

  inFlightRefreshPromise = (async () => {
    const response = await executeFetch(buildUrl("/auth/refresh"), {
      method: "POST",
      credentials: "include",
    });

    const data = await parseJsonSafe(response);

    if (!response.ok) {
      if (sessionVersion === versionAtStart) {
        inMemoryAccessToken = null;
        sessionVersion += 1;
        sessionListeners.onSessionExpired?.();
      }
      throw normalizeErrorResponse(response, data);
    }

    if (
      typeof data?.accessToken !== "string" ||
      !data.accessToken ||
      !data?.user
    ) {
      if (sessionVersion === versionAtStart) {
        inMemoryAccessToken = null;
        sessionVersion += 1;
        sessionListeners.onSessionExpired?.();
      }
      throw new ApiError(
        "invalid_refresh_response",
        "Server returned an invalid session response.",
        response.status
      );
    }

    // Only apply the refreshed session if no explicit login/logout superseded it.
    if (sessionVersion === versionAtStart) {
      inMemoryAccessToken = data.accessToken;
      sessionVersion += 1;
      sessionListeners.onTokenRefreshed?.(data);
    }

    return data;
  })().finally(() => {
    inFlightRefreshPromise = null;
  });

  return inFlightRefreshPromise;
}

/**
 * Shared fetch wrapper for CareerPilot AI backend requests.
 * - Keeps access tokens in memory only (never localStorage/sessionStorage).
 * - Sends FormData bodies without forcing a Content-Type header.
 * - Retries eligible authenticated requests once after a single shared refresh.
 */
export async function apiRequest(
  path,
  {
    method = "GET",
    body = undefined,
    headers = {},
    credentials = "include",
    skipAuth = false,
    skipAuthRefresh = false,
    _isRetry = false,
  } = {}
) {
  const normalizedPath = normalizePath(path);
  const requestHeaders = { ...headers };

  let requestBody = body;
  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;

  if (body !== undefined && !isFormData && typeof body === "object") {
    if (!requestHeaders["Content-Type"]) {
      requestHeaders["Content-Type"] = "application/json";
    }
    requestBody = JSON.stringify(body);
  }

  if (!skipAuth && inMemoryAccessToken && !requestHeaders.Authorization) {
    requestHeaders.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const response = await executeFetch(buildUrl(path), {
    method,
    headers: requestHeaders,
    body: requestBody,
    credentials,
  });

  const canRetryWithRefresh =
    response.status === 401 &&
    !_isRetry &&
    !skipAuth &&
    !skipAuthRefresh &&
    !NO_RETRY_PATHS.has(normalizedPath);

  if (canRetryWithRefresh) {
    let refreshedSession;
    try {
      refreshedSession = await refreshAccessToken();
    } catch {
      const originalData = await parseJsonSafe(response);
      throw normalizeErrorResponse(response, originalData);
    }

    return apiRequest(path, {
      method,
      body,
      headers: {
        ...headers,
        Authorization: `Bearer ${refreshedSession.accessToken}`,
      },
      credentials,
      skipAuth,
      skipAuthRefresh: true,
      _isRetry: true,
    });
  }

  const data = await parseJsonSafe(response);

  if (!response.ok) {
    throw normalizeErrorResponse(response, data);
  }

  return data;
}

/**
 * Authenticated binary download helper (e.g., private PDF resume downloads).
 * Reuses the in-memory access token, single shared refresh promise, and error
 * normalization while returning a Blob on success.
 */
export async function apiDownload(
  path,
  {
    headers = {},
    credentials = "include",
    skipAuth = false,
    skipAuthRefresh = false,
    _isRetry = false,
  } = {}
) {
  const normalizedPath = normalizePath(path);
  const requestHeaders = { ...headers };

  if (!skipAuth && inMemoryAccessToken && !requestHeaders.Authorization) {
    requestHeaders.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const response = await executeFetch(buildUrl(path), {
    method: "GET",
    headers: requestHeaders,
    credentials,
  });

  const canRetryWithRefresh =
    response.status === 401 &&
    !_isRetry &&
    !skipAuth &&
    !skipAuthRefresh &&
    !NO_RETRY_PATHS.has(normalizedPath);

  if (canRetryWithRefresh) {
    let refreshedSession;
    try {
      refreshedSession = await refreshAccessToken();
    } catch {
      const originalData = await parseJsonSafe(response);
      throw normalizeErrorResponse(response, originalData);
    }

    return apiDownload(path, {
      headers: {
        ...headers,
        Authorization: `Bearer ${refreshedSession.accessToken}`,
      },
      credentials,
      skipAuth,
      skipAuthRefresh: true,
      _isRetry: true,
    });
  }

  if (!response.ok) {
    const data = await parseJsonSafe(response);
    throw normalizeErrorResponse(response, data);
  }

  return response.blob();
}
