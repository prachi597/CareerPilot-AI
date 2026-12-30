import { apiDownload, apiRequest } from "./client";

/**
 * Upload a single PDF resume (multipart/form-data, field name: "resume").
 * Do not set Content-Type manually so the browser includes the boundary.
 * Returns { message, document }.
 */
export function uploadResume(file) {
  const formData = new FormData();
  formData.append("resume", file);

  return apiRequest("/documents/resume", {
    method: "POST",
    body: formData,
  });
}

/**
 * List all resumes owned by the authenticated user (newest first).
 * Returns { documents }.
 */
export function listResumes() {
  return apiRequest("/documents/resume", {
    method: "GET",
  });
}

/**
 * Fetch metadata for a single resume owned by the authenticated user.
 * Returns { document }.
 */
export function getResume(id) {
  return apiRequest(`/documents/resume/${encodeURIComponent(id)}`, {
    method: "GET",
  });
}

/**
 * Download an owned resume PDF as a Blob using Bearer authentication.
 */
export function downloadResume(id) {
  return apiDownload(`/documents/resume/${encodeURIComponent(id)}/download`);
}

/**
 * Trigger synchronous PDF text extraction on an owned resume via FastAPI.
 * Returns { message, document: { id, status, pageCount, characterCount } }.
 */
export function extractResumeText(id) {
  return apiRequest(
    `/documents/resume/${encodeURIComponent(id)}/extract-text`,
    {
      method: "POST",
    }
  );
}

/**
 * Delete an owned resume record and its stored PDF file.
 * Returns { message }.
 */
export function deleteResume(id) {
  return apiRequest(`/documents/resume/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
