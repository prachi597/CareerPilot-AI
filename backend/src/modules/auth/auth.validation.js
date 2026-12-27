const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_PART_LENGTH = 64;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcryptjs silently truncates passwords over 72 UTF-8 bytes
const MAX_LOGIN_PASSWORD_LENGTH = 128;

const EMAIL_LOCAL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const EMAIL_DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function isValidEmail(email) {
  if (
    typeof email !== "string" ||
    email.length === 0 ||
    email.length > MAX_EMAIL_LENGTH
  ) {
    return false;
  }

  const parts = email.split("@");
  if (parts.length !== 2) {
    return false;
  }

  const [localPart, domain] = parts;
  if (!localPart || !domain || localPart.length > MAX_LOCAL_PART_LENGTH) {
    return false;
  }

  if (
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    !EMAIL_LOCAL_REGEX.test(localPart)
  ) {
    return false;
  }

  const labels = domain.split(".");
  if (labels.length < 2) {
    return false;
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2 || !/^[a-z]+$/i.test(tld)) {
    return false;
  }

  return labels.every((label) => EMAIL_DOMAIN_LABEL_REGEX.test(label));
}

function validationError(code, message) {
  return { error: { code, message } };
}

function validateRequestObject(body) {
  if (!isPlainObject(body)) {
    return validationError(
      "validation_error",
      "Request body must be a JSON object."
    );
  }
  return null;
}

function validateEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  if (!isValidEmail(normalizedEmail)) {
    return validationError("invalid_email", "Please enter a valid email address.");
  }

  return { value: normalizedEmail };
}

function validateRegisterInput(body) {
  const bodyError = validateRequestObject(body);
  if (bodyError) {
    return bodyError;
  }

  const { fullName, email, password } = body;

  if (
    typeof fullName !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string" ||
    !fullName.trim() ||
    !email.trim() ||
    !password.trim()
  ) {
    return validationError(
      "validation_error",
      "Full name, email, and password are required."
    );
  }

  const normalizedName = fullName.trim();
  if (
    normalizedName.length < MIN_NAME_LENGTH ||
    normalizedName.length > MAX_NAME_LENGTH
  ) {
    return validationError(
      "invalid_name",
      `Full name must be between ${MIN_NAME_LENGTH} and ${MAX_NAME_LENGTH} characters.`
    );
  }

  const emailResult = validateEmail(email);
  if (emailResult.error) {
    return emailResult;
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return validationError(
      "weak_password",
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    );
  }

  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return validationError(
      "password_too_long",
      `Password must not exceed ${MAX_PASSWORD_BYTES} bytes.`
    );
  }

  if (
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password)
  ) {
    return validationError(
      "weak_password",
      "Password must include at least one uppercase letter, one lowercase letter, and one number."
    );
  }

  return {
    value: {
      fullName: normalizedName,
      email: emailResult.value,
      password,
    },
  };
}

function validateLoginInput(body) {
  const bodyError = validateRequestObject(body);
  if (bodyError) {
    return bodyError;
  }

  const { email, password } = body;

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password.trim()
  ) {
    return validationError(
      "validation_error",
      "Email and password are required."
    );
  }

  const emailResult = validateEmail(email);
  if (emailResult.error) {
    return emailResult;
  }

  if (password.length > MAX_LOGIN_PASSWORD_LENGTH) {
    return validationError(
      "validation_error",
      `Password must not exceed ${MAX_LOGIN_PASSWORD_LENGTH} characters.`
    );
  }

  return {
    value: {
      email: emailResult.value,
      password,
    },
  };
}

module.exports = {
  isPlainObject,
  normalizeEmail,
  isValidEmail,
  validateRegisterInput,
  validateLoginInput,
};
