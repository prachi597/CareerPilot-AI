import { apiRequest, refreshAccessToken } from "./client";

/**
 * Register a new user account.
 * Backend returns { message, user } with HTTP 201 and no access token.
 */
export function register({ fullName, email, password }) {
  return apiRequest("/auth/register", {
    method: "POST",
    body: { fullName, email, password },
    skipAuth: true,
    skipAuthRefresh: true,
  });
}

/**
 * Sign in with email and password.
 * Backend sets the HttpOnly refresh cookie and returns { message, accessToken, user }.
 */
export function login({ email, password }) {
  return apiRequest("/auth/login", {
    method: "POST",
    body: { email, password },
    credentials: "include",
    skipAuth: true,
    skipAuthRefresh: true,
  });
}

/**
 * Refresh the session using the HttpOnly refresh cookie via the shared promise.
 * Returns { message, accessToken, user }.
 */
export function refresh() {
  return refreshAccessToken();
}

/**
 * Log out and ask the backend to revoke and clear the HttpOnly refresh cookie.
 */
export function logout() {
  return apiRequest("/auth/logout", {
    method: "POST",
    credentials: "include",
    skipAuth: true,
    skipAuthRefresh: true,
  });
}

/**
 * Fetch the currently authenticated user's basic account details.
 * Returns { user }.
 */
export function getMe() {
  return apiRequest("/auth/me", {
    method: "GET",
  });
}
