import { apiRequest } from "./client";

/**
 * Run AI-powered resume analysis on an owned, extracted ("ready") resume.
 * Payload options:
 * - {} or undefined: backend uses saved Profile targetRole (if any).
 * - { targetRole: "..." }: overrides target role for this analysis only.
 * - { targetRole: null }: analyzes explicitly without a target role.
 * Returns { message, analysis }.
 */
export function analyzeResume(documentId, payload = {}) {
  return apiRequest(
    `/resumes/${encodeURIComponent(documentId)}/analyze`,
    {
      method: "POST",
      body: payload,
    }
  );
}

/**
 * Fetch the authenticated user's resume analysis history (newest first).
 * Returns { analyses }.
 */
export function getAnalysisHistory() {
  return apiRequest("/resumes/analyses", {
    method: "GET",
  });
}

/**
 * Fetch full details for one resume analysis owned by the authenticated user.
 * Returns { analysis }.
 */
export function getAnalysisDetails(analysisId) {
  return apiRequest(`/resumes/analyses/${encodeURIComponent(analysisId)}`, {
    method: "GET",
  });
}
