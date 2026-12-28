const path = require("node:path");

const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_RESUME_EXTENSION = ".pdf";
const ALLOWED_RESUME_MIME = "application/pdf";
const PDF_SIGNATURE = Buffer.from("%PDF-", "ascii");
const MAX_FILENAME_LENGTH = 255;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_KEY_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i;

function validationError(statusCode, code, message) {
  return {
    statusCode,
    error: { code, message },
  };
}

function isValidUuid(id) {
  return typeof id === "string" && UUID_REGEX.test(id);
}

function isValidStorageKey(storageKey) {
  return typeof storageKey === "string" && STORAGE_KEY_REGEX.test(storageKey);
}

function sanitizeOriginalFilename(filename) {
  if (typeof filename !== "string") {
    return "resume.pdf";
  }

  // Normalize Windows and POSIX separators before taking the basename.
  const base = path.posix.basename(filename.replace(/\\/g, "/"));
  const cleaned = base.replace(/[\x00-\x1f\x7f]/g, "").trim();

  if (!cleaned) {
    return "resume.pdf";
  }

  if (cleaned.length <= MAX_FILENAME_LENGTH) {
    return cleaned;
  }

  const ext = path.extname(cleaned);
  const stemMax = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  return `${cleaned.slice(0, stemMax)}${ext}`;
}

function buildSafeDownloadFilename(originalFilename) {
  const sanitized = sanitizeOriginalFilename(originalFilename);
  // Keep only safe ASCII filename characters for Content-Disposition.
  const headerSafe = sanitized
    .replace(/["\\;\r\n]/g, "_")
    .replace(/[^\x20-\x7e]/g, "_")
    .trim();

  if (!headerSafe) {
    return "resume.pdf";
  }

  return headerSafe.toLowerCase().endsWith(ALLOWED_RESUME_EXTENSION)
    ? headerSafe
    : `${headerSafe}${ALLOWED_RESUME_EXTENSION}`;
}

function hasPdfExtensionAndMime(originalFilename, mimeType) {
  if (typeof originalFilename !== "string" || typeof mimeType !== "string") {
    return false;
  }

  const safeName = sanitizeOriginalFilename(originalFilename);
  const ext = path.extname(safeName).toLowerCase();
  const normalizedMime = mimeType.trim().toLowerCase();

  return ext === ALLOWED_RESUME_EXTENSION && normalizedMime === ALLOWED_RESUME_MIME;
}

function hasPdfSignature(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= PDF_SIGNATURE.length &&
    buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)
  );
}

function validateResumeFile(file) {
  if (!file) {
    return validationError(
      400,
      "missing_file",
      "Please upload a PDF resume using the 'resume' field."
    );
  }

  const originalFilename = sanitizeOriginalFilename(file.originalname);

  if (!hasPdfExtensionAndMime(originalFilename, file.mimetype)) {
    return validationError(
      400,
      "invalid_file_type",
      "Only PDF files (.pdf) with MIME type application/pdf are allowed."
    );
  }

  const buffer = file.buffer;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || file.size === 0) {
    return validationError(
      400,
      "empty_file",
      "Uploaded resume file cannot be empty."
    );
  }

  if (buffer.length > MAX_RESUME_SIZE_BYTES || file.size > MAX_RESUME_SIZE_BYTES) {
    return validationError(
      413,
      "file_too_large",
      "Resume file must not exceed 5 MB."
    );
  }

  if (!hasPdfSignature(buffer)) {
    return validationError(
      400,
      "invalid_pdf_signature",
      "Uploaded file is not a valid PDF document."
    );
  }

  return {
    value: {
      originalFilename,
      mimeType: ALLOWED_RESUME_MIME,
      sizeBytes: buffer.length,
      buffer,
    },
  };
}

module.exports = {
  MAX_RESUME_SIZE_BYTES,
  ALLOWED_RESUME_EXTENSION,
  ALLOWED_RESUME_MIME,
  isValidUuid,
  isValidStorageKey,
  sanitizeOriginalFilename,
  buildSafeDownloadFilename,
  hasPdfExtensionAndMime,
  hasPdfSignature,
  validateResumeFile,
};
