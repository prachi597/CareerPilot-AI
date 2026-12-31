const { isValidUuid } = require("../documents/documents.validation");

const MIN_JOB_DESCRIPTION_LENGTH = 50;
const MAX_JOB_DESCRIPTION_LENGTH = 40_000;
const MAX_TARGET_ROLE_LENGTH = 100;
const MAX_COMPANY_LENGTH = 120;

const MAX_EXPLANATION_LENGTH = 2000;
const MAX_SKILLS_LIST_LENGTH = 100;
const MAX_SKILL_ITEM_LENGTH = 120;
const MAX_EXPERIENCE_SUMMARY_LENGTH = 1000;
const MAX_HIGHLIGHTS_LENGTH = 20;
const MAX_HIGHLIGHT_ITEM_LENGTH = 400;
const MAX_QUAL_SUMMARY_LENGTH = 1000;
const MAX_QUAL_LIST_LENGTH = 20;
const MAX_QUAL_ITEM_LENGTH = 300;
const MAX_LIST_LENGTH = 20;
const MAX_LIST_ITEM_LENGTH = 500;
const MAX_AREA_LENGTH = 120;
const MAX_ACTION_LENGTH = 600;
const MIN_SCORE = 0;
const MAX_SCORE = 100;

const VALID_PRIORITIES = new Set(["low", "medium", "high"]);
const VALID_QUALIFICATION_STATUSES = new Set([
  "strong",
  "partial",
  "limited",
  "unclear",
]);

const ALLOWED_REQUEST_KEYS = new Set([
  "documentId",
  "jobDescription",
  "targetRole",
  "company",
]);

const ALLOWED_RESPONSE_KEYS = new Set([
  "compatibility_score",
  "explanation",
  "matched_skills",
  "missing_skills",
  "relevant_experience",
  "qualification_match",
  "strengths",
  "areas_to_improve",
  "recommendations",
  "model_name",
]);

const ALLOWED_EXPERIENCE_KEYS = new Set(["summary", "highlights"]);
const ALLOWED_QUALIFICATION_KEYS = new Set([
  "status",
  "summary",
  "matched",
  "gaps",
]);
const ALLOWED_RECOMMENDATION_KEYS = new Set(["area", "priority", "action"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyAllowedKeys(obj, allowedKeys) {
  return Object.keys(obj).every((key) => allowedKeys.has(key));
}

function hasRequiredKeys(obj, requiredKeys) {
  for (const key of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      return false;
    }
  }
  return true;
}

function validationError(statusCode, code, message) {
  return {
    statusCode,
    error: { code, message },
  };
}

function invalidAiResponse() {
  return validationError(
    502,
    "ai_invalid_response",
    "AI service returned an invalid response."
  );
}

function normalizeNonEmptyString(value, maxLength) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (maxLength !== undefined && trimmed.length > maxLength) {
    return null;
  }

  return trimmed;
}

function normalizeStringArray(value, maxItems, maxItemLength) {
  if (!Array.isArray(value) || value.length > maxItems) {
    return null;
  }

  const normalized = [];
  for (const item of value) {
    const cleaned = normalizeNonEmptyString(item, maxItemLength);
    if (cleaned === null) {
      return null;
    }
    normalized.push(cleaned);
  }

  return normalized;
}

function normalizeRelevantExperience(value) {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, ALLOWED_EXPERIENCE_KEYS) ||
    !hasRequiredKeys(value, ALLOWED_EXPERIENCE_KEYS)
  ) {
    return null;
  }

  const summary = normalizeNonEmptyString(
    value.summary,
    MAX_EXPERIENCE_SUMMARY_LENGTH
  );
  const highlights = normalizeStringArray(
    value.highlights,
    MAX_HIGHLIGHTS_LENGTH,
    MAX_HIGHLIGHT_ITEM_LENGTH
  );

  if (summary === null || highlights === null) {
    return null;
  }

  return { summary, highlights };
}

function normalizeQualificationMatch(value) {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, ALLOWED_QUALIFICATION_KEYS) ||
    !hasRequiredKeys(value, ALLOWED_QUALIFICATION_KEYS)
  ) {
    return null;
  }

  const status =
    typeof value.status === "string" &&
    VALID_QUALIFICATION_STATUSES.has(value.status)
      ? value.status
      : null;
  const summary = normalizeNonEmptyString(
    value.summary,
    MAX_QUAL_SUMMARY_LENGTH
  );
  const matched = normalizeStringArray(
    value.matched,
    MAX_QUAL_LIST_LENGTH,
    MAX_QUAL_ITEM_LENGTH
  );
  const gaps = normalizeStringArray(
    value.gaps,
    MAX_QUAL_LIST_LENGTH,
    MAX_QUAL_ITEM_LENGTH
  );

  if (status === null || summary === null || matched === null || gaps === null) {
    return null;
  }

  return { status, summary, matched, gaps };
}

function normalizeRecommendations(value) {
  if (!Array.isArray(value) || value.length > MAX_LIST_LENGTH) {
    return null;
  }

  const normalized = [];
  for (const item of value) {
    if (
      !isPlainObject(item) ||
      !hasOnlyAllowedKeys(item, ALLOWED_RECOMMENDATION_KEYS) ||
      !hasRequiredKeys(item, ALLOWED_RECOMMENDATION_KEYS)
    ) {
      return null;
    }

    const area = normalizeNonEmptyString(item.area, MAX_AREA_LENGTH);
    const action = normalizeNonEmptyString(item.action, MAX_ACTION_LENGTH);
    const priority =
      typeof item.priority === "string" && VALID_PRIORITIES.has(item.priority)
        ? item.priority
        : null;

    if (area === null || action === null || priority === null) {
      return null;
    }

    normalized.push({ area, priority, action });
  }

  return normalized;
}

/**
 * Validate the JSON request body for POST /jobs/match.
 */
function validateMatchRequestBody(body) {
  if (!isPlainObject(body)) {
    return validationError(
      400,
      "validation_error",
      "Request body must be a JSON object."
    );
  }

  if (!hasOnlyAllowedKeys(body, ALLOWED_REQUEST_KEYS)) {
    return validationError(
      400,
      "validation_error",
      "Request body contains unsupported fields."
    );
  }

  if (!isValidUuid(body.documentId)) {
    return validationError(
      400,
      "invalid_document_id",
      "Document ID must be a valid UUID."
    );
  }

  if (typeof body.jobDescription !== "string") {
    return validationError(
      400,
      "invalid_job_description",
      `Job description must be between ${MIN_JOB_DESCRIPTION_LENGTH} and ${MAX_JOB_DESCRIPTION_LENGTH} characters.`
    );
  }

  const cleanedJd = body.jobDescription.trim();
  if (
    cleanedJd.length < MIN_JOB_DESCRIPTION_LENGTH ||
    cleanedJd.length > MAX_JOB_DESCRIPTION_LENGTH
  ) {
    return validationError(
      400,
      "invalid_job_description",
      `Job description must be between ${MIN_JOB_DESCRIPTION_LENGTH} and ${MAX_JOB_DESCRIPTION_LENGTH} characters.`
    );
  }

  let targetRole = null;
  if (
    Object.prototype.hasOwnProperty.call(body, "targetRole") &&
    body.targetRole !== undefined &&
    body.targetRole !== null
  ) {
    const cleanedRole = normalizeNonEmptyString(
      body.targetRole,
      MAX_TARGET_ROLE_LENGTH
    );
    if (cleanedRole === null) {
      return validationError(
        400,
        "invalid_target_role",
        `targetRole must be a non-empty string up to ${MAX_TARGET_ROLE_LENGTH} characters, or null.`
      );
    }
    targetRole = cleanedRole;
  }

  let company = null;
  if (
    Object.prototype.hasOwnProperty.call(body, "company") &&
    body.company !== undefined &&
    body.company !== null
  ) {
    const cleanedCompany = normalizeNonEmptyString(
      body.company,
      MAX_COMPANY_LENGTH
    );
    if (cleanedCompany === null) {
      return validationError(
        400,
        "invalid_company",
        `company must be a non-empty string up to ${MAX_COMPANY_LENGTH} characters, or null.`
      );
    }
    company = cleanedCompany;
  }

  return {
    value: {
      documentId: body.documentId,
      jobDescription: cleanedJd,
      targetRole,
      company,
    },
  };
}

/**
 * Strictly validate FastAPI POST /jobs/match response and return normalized
 * camelCase fields ready for persistence in Prisma MatchResult.
 */
function validateAiMatchResponse(payload) {
  if (
    !isPlainObject(payload) ||
    !hasOnlyAllowedKeys(payload, ALLOWED_RESPONSE_KEYS) ||
    !hasRequiredKeys(payload, ALLOWED_RESPONSE_KEYS)
  ) {
    return invalidAiResponse();
  }

  if (
    typeof payload.compatibility_score !== "number" ||
    !Number.isInteger(payload.compatibility_score) ||
    payload.compatibility_score < MIN_SCORE ||
    payload.compatibility_score > MAX_SCORE
  ) {
    return invalidAiResponse();
  }

  const explanation = normalizeNonEmptyString(
    payload.explanation,
    MAX_EXPLANATION_LENGTH
  );
  const matchedSkills = normalizeStringArray(
    payload.matched_skills,
    MAX_SKILLS_LIST_LENGTH,
    MAX_SKILL_ITEM_LENGTH
  );
  const missingSkills = normalizeStringArray(
    payload.missing_skills,
    MAX_SKILLS_LIST_LENGTH,
    MAX_SKILL_ITEM_LENGTH
  );
  const relevantExperience = normalizeRelevantExperience(
    payload.relevant_experience
  );
  const qualificationMatch = normalizeQualificationMatch(
    payload.qualification_match
  );
  const strengths = normalizeStringArray(
    payload.strengths,
    MAX_LIST_LENGTH,
    MAX_LIST_ITEM_LENGTH
  );
  const areasToImprove = normalizeStringArray(
    payload.areas_to_improve,
    MAX_LIST_LENGTH,
    MAX_LIST_ITEM_LENGTH
  );
  const recommendations = normalizeRecommendations(payload.recommendations);
  const modelName = normalizeNonEmptyString(payload.model_name);

  if (
    explanation === null ||
    matchedSkills === null ||
    missingSkills === null ||
    relevantExperience === null ||
    qualificationMatch === null ||
    strengths === null ||
    areasToImprove === null ||
    recommendations === null ||
    modelName === null
  ) {
    return invalidAiResponse();
  }

  return {
    value: {
      compatibilityScore: payload.compatibility_score,
      explanation,
      matchedSkills,
      missingSkills,
      relevantExperience,
      qualificationMatch,
      strengths,
      areasToImprove,
      recommendations,
      modelName,
    },
  };
}

module.exports = {
  MIN_JOB_DESCRIPTION_LENGTH,
  MAX_JOB_DESCRIPTION_LENGTH,
  MAX_TARGET_ROLE_LENGTH,
  MAX_COMPANY_LENGTH,
  validateMatchRequestBody,
  validateAiMatchResponse,
};
