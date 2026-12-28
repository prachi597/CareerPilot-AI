const MAX_FIELD_LENGTHS = {
  headline: 120,
  phone: 30,
  location: 100,
  educationLevel: 80,
  college: 150,
  degree: 120,
  targetRole: 100,
  bio: 2000,
};

const MAX_URL_LENGTH = 300;
const MIN_GRADUATION_YEAR = 1950;
const MAX_YEARS_OF_EXPERIENCE = 60;

const STRING_FIELDS = Object.keys(MAX_FIELD_LENGTHS);
const URL_FIELDS = ["linkedinUrl", "githubUrl"];
const INTEGER_FIELDS = ["graduationYear", "yearsOfExperience"];

const ALLOWED_FIELDS = new Set([
  ...STRING_FIELDS,
  ...URL_FIELDS,
  ...INTEGER_FIELDS,
]);

const PHONE_FORMAT_REGEX = /^[+]?[0-9()\-\s.]+$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validationError(code, message) {
  return { error: { code, message } };
}

function validatePhone(trimmed) {
  if (!PHONE_FORMAT_REGEX.test(trimmed)) {
    return validationError(
      "invalid_phone",
      "Phone number contains invalid characters."
    );
  }

  const digitCount = trimmed.replace(/\D/g, "").length;
  if (digitCount < 7 || digitCount > 15) {
    return validationError(
      "invalid_phone",
      "Phone number must contain between 7 and 15 digits."
    );
  }

  return { value: trimmed };
}

function validateUrl(field, value) {
  if (value === null) {
    return { value: null };
  }

  if (typeof value !== "string") {
    return validationError(
      "validation_error",
      `${field} must be a string or null.`
    );
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return validationError(
      "invalid_url",
      `${field} must not exceed ${MAX_URL_LENGTH} characters.`
    );
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return validationError("invalid_url", `${field} must be a valid URL.`);
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return validationError(
      "invalid_url",
      `${field} must use http or https.`
    );
  }

  if (parsed.username || parsed.password) {
    return validationError(
      "invalid_url",
      `${field} must not contain credentials.`
    );
  }

  const hostname = parsed.hostname.toLowerCase();

  if (field === "linkedinUrl") {
    const isLinkedInHost =
      hostname === "linkedin.com" || hostname.endsWith(".linkedin.com");
    if (!isLinkedInHost || !parsed.pathname || parsed.pathname === "/") {
      return validationError(
        "invalid_linkedin_url",
        "linkedinUrl must be a valid LinkedIn profile URL."
      );
    }
  }

  if (field === "githubUrl") {
    const isGitHubHost =
      hostname === "github.com" || hostname === "www.github.com";
    if (!isGitHubHost || !parsed.pathname || parsed.pathname === "/") {
      return validationError(
        "invalid_github_url",
        "githubUrl must be a valid GitHub profile URL."
      );
    }
  }

  return { value: trimmed };
}

function validateInteger(field, value) {
  if (value === null) {
    return { value: null };
  }

  if (typeof value !== "number" || !Number.isInteger(value)) {
    return validationError(
      "validation_error",
      `${field} must be an integer or null.`
    );
  }

  if (field === "graduationYear") {
    const maxGraduationYear = new Date().getUTCFullYear() + 10;
    if (value < MIN_GRADUATION_YEAR || value > maxGraduationYear) {
      return validationError(
        "invalid_graduation_year",
        `graduationYear must be between ${MIN_GRADUATION_YEAR} and ${maxGraduationYear}.`
      );
    }
  }

  if (field === "yearsOfExperience") {
    if (value < 0 || value > MAX_YEARS_OF_EXPERIENCE) {
      return validationError(
        "invalid_experience",
        `yearsOfExperience must be between 0 and ${MAX_YEARS_OF_EXPERIENCE}.`
      );
    }
  }

  return { value };
}

function validateStringField(field, value) {
  if (value === null) {
    return { value: null };
  }

  if (typeof value !== "string") {
    return validationError(
      "validation_error",
      `${field} must be a string or null.`
    );
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null };
  }

  const maxLength = MAX_FIELD_LENGTHS[field];
  if (trimmed.length > maxLength) {
    return validationError(
      "validation_error",
      `${field} must not exceed ${maxLength} characters.`
    );
  }

  if (field === "phone") {
    return validatePhone(trimmed);
  }

  return { value: trimmed };
}

function validateProfileInput(body) {
  if (!isPlainObject(body)) {
    return validationError(
      "validation_error",
      "Request body must be a JSON object."
    );
  }

  const keys = Object.keys(body);
  const hasUnknownField = keys.some((key) => !ALLOWED_FIELDS.has(key));
  if (hasUnknownField) {
    return validationError(
      "validation_error",
      "Request body contains unsupported fields."
    );
  }

  const data = {};

  for (const field of keys) {
    const value = body[field];

    // Never include undefined keys so existing database values are preserved.
    if (value === undefined) {
      continue;
    }

    let result;
    if (URL_FIELDS.includes(field)) {
      result = validateUrl(field, value);
    } else if (INTEGER_FIELDS.includes(field)) {
      result = validateInteger(field, value);
    } else {
      result = validateStringField(field, value);
    }

    if (result.error) {
      return result;
    }

    data[field] = result.value;
  }

  return { value: data };
}

module.exports = {
  validateProfileInput,
};
