import { apiRequest } from "./client";

/**
 * Compare an owned, extracted ("ready") resume against a job description.
 * Matches backend validateMatchRequestBody contract:
 * { documentId, jobDescription, targetRole?, company? }
 * Returns { message, match }.
 */
export function matchJobDescription({
  documentId,
  jobDescription,
  targetRole = null,
  company = null,
}) {
  return apiRequest("/jobs/match", {
    method: "POST",
    body: {
      documentId,
      jobDescription,
      targetRole,
      company,
    },
  });
}

/**
 * Fetch the authenticated user's saved job match history (newest first).
 * Returns { matches }.
 */
export function getMatchHistory() {
  return apiRequest("/jobs/matches", {
    method: "GET",
  });
}

/**
 * Fetch full details for one saved job match owned by the authenticated user.
 * Returns { match }.
 */
export function getMatchDetails(matchId) {
  return apiRequest(`/jobs/matches/${encodeURIComponent(matchId)}`, {
    method: "GET",
  });
}
