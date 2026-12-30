const MAX_TARGET_ROLE_LENGTH = 100;
const MAX_SUMMARY_LENGTH = 2000;
const MAX_LIST_LENGTH = 20;
const MAX_LIST_ITEM_LENGTH = 500;
const MAX_AREA_LENGTH = 120;
const MAX_ACTION_LENGTH = 600;
const MAX_SKILLS_LENGTH = 100;
const MAX_SKILL_ITEM_LENGTH = 120;
const MAX_EDUCATION_LENGTH = 20;
const MAX_EDUCATION_ITEM_LENGTH = 300;
const MAX_PROJECTS_LENGTH = 30;
const MAX_PROJECT_ITEM_LENGTH = 300;
const MIN_SCORE = 0;
const MAX_SCORE = 100;
const MIN_EXPERIENCE_YEARS = 0;
const MAX_EXPERIENCE_YEARS = 60;

const VALID_PRIORITIES = new Set(["low", "medium", "high"]);

const ALLOWED_REQUEST_KEYS = new Set(["targetRole"]);

const ALLOWED_RESPONSE_KEYS = new Set([
  "overall_score",
  "summary",
  "strengths",
  "weaknesses",
  "suggestions",
  "extracted_profile",
  "model_name",
]);

const ALLOWED_SUGGESTION_KEYS = new Set(["area", "priority", "action"]);

const ALLOWED_PROFILE_KEYS = new Set([
  "skills",
  "education",
  "experience_years",
  "projects",
]);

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

function normalizeSuggestions(value) {
  if (!Array.isArray(value) || value.length > MAX_LIST_LENGTH) {
    return null;
  }

  const normalized = [];
  for (const item of value) {
    if (
      !isPlainObject(item) ||
      !hasOnlyAllowedKeys(item, ALLOWED_SUGGESTION_KEYS) ||
      !hasRequiredKeys(item, ALLOWED_SUGGESTION_KEYS)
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

function normalizeExtractedProfile(value) {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, ALLOWED_PROFILE_KEYS) ||
    !hasRequiredKeys(value, ALLOWED_PROFILE_KEYS)
  ) {
    return null;
  }

  const skills = normalizeStringArray(
    value.skills,
    MAX_SKILLS_LENGTH,
    MAX_SKILL_ITEM_LENGTH
  );
  const education = normalizeStringArray(
    value.education,
    MAX_EDUCATION_LENGTH,
    MAX_EDUCATION_ITEM_LENGTH
  );
  const projects = normalizeStringArray(
    value.projects,
    MAX_PROJECTS_LENGTH,
    MAX_PROJECT_ITEM_LENGTH
  );

  if (skills === null || education === null || projects === null) {
    return null;
  }

  let experienceYears = null;
  if (value.experience_years !== null) {
    if (
      typeof value.experience_years !== "number" ||
      !Number.isFinite(value.experience_years) ||
      value.experience_years < MIN_EXPERIENCE_YEARS ||
      value.experience_years > MAX_EXPERIENCE_YEARS
    ) {
      return null;
    }
    experienceYears = value.experience_years;
  }

  return {
    skills,
    education,
    experienceYears,
    projects,
  };
}

/**
 * Validate the optional JSON request body for POST /resumes/:documentId/analyze.
 * Distinguishes omitted/undefined targetRole from explicit targetRole: null.
 */
function validateAnalyzeRequestBody(body) {
  if (body === undefined) {
    return {
      value: {
        hasTargetRole: false,
        targetRole: null,
      },
    };
  }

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

  if (
    !Object.prototype.hasOwnProperty.call(body, "targetRole") ||
    body.targetRole === undefined
  ) {
    return {
      value: {
        hasTargetRole: false,
        targetRole: null,
      },
    };
  }

  if (body.targetRole === null) {
    return {
      value: {
        hasTargetRole: true,
        targetRole: null,
      },
    };
  }

  const normalizedRole = normalizeNonEmptyString(
    body.targetRole,
    MAX_TARGET_ROLE_LENGTH
  );
  if (normalizedRole === null) {
    return validationError(
      400,
      "invalid_target_role",
      `targetRole must be a non-empty string up to ${MAX_TARGET_ROLE_LENGTH} characters, or null.`
    );
  }

  return {
    value: {
      hasTargetRole: true,
      targetRole: normalizedRole,
    },
  };
}

/**
 * Strictly validate the JSON response returned by FastAPI POST /resumes/analyze
 * and return a normalized copy ready for persistence in Prisma ResumeAnalysis.
 */
function validateAiAnalysisResponse(payload) {
  if (
    !isPlainObject(payload) ||
    !hasOnlyAllowedKeys(payload, ALLOWED_RESPONSE_KEYS) ||
    !hasRequiredKeys(payload, ALLOWED_RESPONSE_KEYS)
  ) {
    return invalidAiResponse();
  }

  if (
    typeof payload.overall_score !== "number" ||
    !Number.isInteger(payload.overall_score) ||
    payload.overall_score < MIN_SCORE ||
    payload.overall_score > MAX_SCORE
  ) {
    return invalidAiResponse();
  }

  const summary = normalizeNonEmptyString(payload.summary, MAX_SUMMARY_LENGTH);
  const strengths = normalizeStringArray(
    payload.strengths,
    MAX_LIST_LENGTH,
    MAX_LIST_ITEM_LENGTH
  );
  const weaknesses = normalizeStringArray(
    payload.weaknesses,
    MAX_LIST_LENGTH,
    MAX_LIST_ITEM_LENGTH
  );
  const suggestions = normalizeSuggestions(payload.suggestions);
  const extractedProfile = normalizeExtractedProfile(payload.extracted_profile);
  const modelName = normalizeNonEmptyString(payload.model_name);

  if (
    summary === null ||
    strengths === null ||
    weaknesses === null ||
    suggestions === null ||
    extractedProfile === null ||
    modelName === null
  ) {
    return invalidAiResponse();
  }

  return {
    value: {
      overallScore: payload.overall_score,
      summary,
      strengths,
      weaknesses,
      suggestions,
      extractedProfile,
      modelName,
    },
  };
}

module.exports = {
  validateAnalyzeRequestBody,
  validateAiAnalysisResponse,
};
