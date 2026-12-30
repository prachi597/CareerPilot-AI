import { apiRequest } from "./client";

/**
 * Fetch the authenticated user's read-only account details and profile.
 * Returns { user: { id, email, fullName }, profile: { ... } | null }.
 */
export function getProfile() {
  return apiRequest("/profile", {
    method: "GET",
  });
}

/**
 * Create or update the authenticated user's profile (upsert).
 * Payload must contain only the 12 allowed editable profile fields.
 * Returns { message, profile }.
 */
export function updateProfile(payload) {
  return apiRequest("/profile", {
    method: "PUT",
    body: payload,
  });
}
