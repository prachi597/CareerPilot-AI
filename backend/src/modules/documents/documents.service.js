const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const { constants: fsConstants } = require("node:fs");
const path = require("node:path");

const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");
const {
  isValidStorageKey,
  MAX_RESUME_SIZE_BYTES,
} = require("./documents.validation");

const AI_EXTRACTION_TIMEOUT_MS = 30_000;
const STALE_PROCESSING_MESSAGE =
  "Text extraction was interrupted before completion. Please retry extraction.";

const AI_ERROR_MAP = {
  empty_pdf: {
    statusCode: 400,
    code: "empty_pdf",
    message: "The uploaded PDF file is empty.",
  },
  invalid_pdf: {
    statusCode: 400,
    code: "invalid_pdf",
    message: "The uploaded file is corrupted or not a valid PDF document.",
  },
  encrypted_pdf: {
    statusCode: 422,
    code: "encrypted_pdf",
    message:
      "This PDF is encrypted or password-protected. Please upload an unlocked PDF.",
  },
  no_extractable_text: {
    statusCode: 422,
    code: "no_extractable_text",
    message:
      "No extractable text was found in this PDF. OCR is needed for scanned or image-based PDFs.",
  },
  file_too_large: {
    statusCode: 413,
    code: "file_too_large",
    message: "Resume file must not exceed 5 MB.",
  },
  unauthorized: {
    statusCode: 502,
    code: "ai_service_auth_error",
    message: "AI text extraction service authentication failed.",
  },
  service_not_configured: {
    statusCode: 502,
    code: "ai_service_unavailable",
    message: "AI text extraction service is not properly configured.",
  },
  unsupported_media_type: {
    statusCode: 502,
    code: "ai_service_error",
    message: "PDF text extraction failed due to an unexpected service error.",
  },
};

const BACKEND_ROOT = path.resolve(__dirname, "../../..");
const UPLOADS_DIR = path.resolve(BACKEND_ROOT, env.uploadDir);

// Keep storageKey and userId internal to prevent leaking server storage details.
const DOCUMENT_SELECT = {
  id: true,
  kind: true,
  originalFilename: true,
  mimeType: true,
  sizeBytes: true,
  status: true,
  errorMessage: true,
  createdAt: true,
};

function createHttpError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function assertInsideUploadsDir(targetPath) {
  const relative = path.relative(UPLOADS_DIR, targetPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw createHttpError(500, "storage_error", "Invalid storage path.");
  }
}

function resolveStoragePath(storageKey) {
  if (!isValidStorageKey(storageKey)) {
    throw createHttpError(500, "storage_error", "Invalid document storage key.");
  }

  const fullPath = path.resolve(UPLOADS_DIR, storageKey);
  assertInsideUploadsDir(fullPath);
  return fullPath;
}

async function ensureUploadsDir() {
  assertInsideBackendUploads();
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

function assertInsideBackendUploads() {
  const relative = path.relative(BACKEND_ROOT, UPLOADS_DIR);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw createHttpError(
      500,
      "storage_config_error",
      "Document storage directory is misconfigured."
    );
  }
}

async function safeUnlink(filePath) {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Failed to remove stored file:", error.code || error.message);
    }
  }
}

// Store a validated PDF resume on disk and persist its metadata in PostgreSQL.
async function createResumeDocument(userId, fileData) {
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = resolveStoragePath(storageKey);

  await ensureUploadsDir();

  // Exclusive create prevents overwriting an existing file.
  await fs.writeFile(filePath, fileData.buffer, { flag: "wx" });

  try {
    return await prisma.document.create({
      data: {
        userId,
        kind: "resume",
        originalFilename: fileData.originalFilename,
        storageKey,
        mimeType: fileData.mimeType,
        sizeBytes: fileData.sizeBytes,
        status: "uploaded",
      },
      select: DOCUMENT_SELECT,
    });
  } catch (error) {
    await safeUnlink(filePath);

    if (error.code === "P2003") {
      throw createHttpError(404, "user_not_found", "User not found.");
    }

    throw error;
  }
}

// List all resumes owned by the authenticated user.
async function listUserResumes(userId) {
  return prisma.document.findMany({
    where: {
      userId,
      kind: "resume",
    },
    orderBy: {
      createdAt: "desc",
    },
    select: DOCUMENT_SELECT,
  });
}

// Retrieve metadata for a single resume owned by the authenticated user.
async function getUserResumeById(userId, documentId) {
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      userId,
      kind: "resume",
    },
    select: DOCUMENT_SELECT,
  });

  if (!document) {
    throw createHttpError(404, "document_not_found", "Resume not found.");
  }

  return document;
}

// Locate an owned resume and confirm its stored file is readable for download.
async function getUserResumeForDownload(userId, documentId) {
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      userId,
      kind: "resume",
    },
    select: {
      id: true,
      originalFilename: true,
      storageKey: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  if (!document) {
    throw createHttpError(404, "document_not_found", "Resume not found.");
  }

  const filePath = resolveStoragePath(document.storageKey);

  try {
    await fs.access(filePath, fsConstants.R_OK);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw createHttpError(
        404,
        "file_not_found",
        "Stored resume file could not be found."
      );
    }
    throw createHttpError(
      500,
      "storage_error",
      "Unable to read stored resume file."
    );
  }

  return {
    document,
    filePath,
  };
}

// Delete an owned resume and its stored file while keeping DB and disk consistent.
async function deleteUserResume(userId, documentId) {
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      userId,
      kind: "resume",
    },
    select: {
      id: true,
      storageKey: true,
    },
  });

  if (!document) {
    throw createHttpError(404, "document_not_found", "Resume not found.");
  }

  const filePath = resolveStoragePath(document.storageKey);
  const tempPath = path.resolve(
    UPLOADS_DIR,
    `.deleting-${crypto.randomUUID()}.tmp`
  );
  assertInsideUploadsDir(tempPath);

  let movedToTemp = false;

  // Stage deletion via atomic rename so DB errors can restore the file cleanly.
  try {
    await fs.rename(filePath, tempPath);
    movedToTemp = true;
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw createHttpError(
        500,
        "storage_error",
        "Unable to delete resume file."
      );
    }
  }

  try {
    const deleted = await prisma.document.deleteMany({
      where: {
        id: documentId,
        userId,
        kind: "resume",
      },
    });

    if (deleted.count === 0) {
      if (movedToTemp) {
        await fs.rename(tempPath, filePath).catch((restoreError) => {
          console.error(
            "Failed to restore staged file after missing DB row:",
            restoreError.code || restoreError.message
          );
        });
      }
      throw createHttpError(404, "document_not_found", "Resume not found.");
    }
  } catch (error) {
    if (movedToTemp && error.code !== "document_not_found") {
      await fs.rename(tempPath, filePath).catch((restoreError) => {
        console.error(
          "Failed to restore staged file after DB delete error:",
          restoreError.code || restoreError.message
        );
      });
    }
    throw error;
  }

  if (movedToTemp) {
    await safeUnlink(tempPath);
  }
}

function buildAiExtractUrl() {
  const baseUrl = env.aiServiceUrl.replace(/\/+$/, "");
  return `${baseUrl}/documents/extract-text`;
}

function formatReadyResult(document, alreadyExtracted, pageCount = null) {
  return {
    alreadyExtracted,
    document: {
      id: document.id,
      status: "ready",
      pageCount,
      characterCount:
        typeof document.extractedText === "string"
          ? document.extractedText.length
          : 0,
    },
  };
}

async function readValidatedResumeBytes(storageKey) {
  const filePath = resolveStoragePath(storageKey);

  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw createHttpError(
        404,
        "file_not_found",
        "Stored resume file could not be found."
      );
    }
    throw createHttpError(
      500,
      "storage_error",
      "Unable to read stored resume file."
    );
  }

  if (!stat.isFile()) {
    throw createHttpError(
      404,
      "file_not_found",
      "Stored resume file could not be found."
    );
  }

  if (stat.size === 0) {
    throw createHttpError(400, "empty_pdf", "Stored resume file is empty.");
  }

  if (stat.size > MAX_RESUME_SIZE_BYTES) {
    throw createHttpError(
      413,
      "file_too_large",
      "Resume file must not exceed 5 MB."
    );
  }

  let pdfBytes;
  try {
    pdfBytes = await fs.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw createHttpError(
        404,
        "file_not_found",
        "Stored resume file could not be found."
      );
    }
    throw createHttpError(
      500,
      "storage_error",
      "Unable to read stored resume file."
    );
  }

  if (pdfBytes.length === 0) {
    throw createHttpError(400, "empty_pdf", "Stored resume file is empty.");
  }

  if (pdfBytes.length > MAX_RESUME_SIZE_BYTES) {
    throw createHttpError(
      413,
      "file_too_large",
      "Resume file must not exceed 5 MB."
    );
  }

  return pdfBytes;
}

async function callAiExtractText(pdfBytes) {
  let response;
  try {
    response = await fetch(buildAiExtractUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/pdf",
        "X-AI-Service-Secret": env.aiServiceSecret,
      },
      body: pdfBytes,
      signal: AbortSignal.timeout(AI_EXTRACTION_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw createHttpError(
        504,
        "ai_service_timeout",
        "PDF text extraction timed out. Please try again."
      );
    }
    throw createHttpError(
      502,
      "ai_service_unavailable",
      "AI text extraction service is currently unavailable."
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorCode = payload?.error?.code;
    const mapped =
      typeof errorCode === "string" &&
      Object.prototype.hasOwnProperty.call(AI_ERROR_MAP, errorCode)
        ? AI_ERROR_MAP[errorCode]
        : null;
    if (mapped) {
      throw createHttpError(mapped.statusCode, mapped.code, mapped.message);
    }

    throw createHttpError(
      502,
      "ai_service_error",
      "Unable to extract text from the resume PDF."
    );
  }

  if (
    typeof payload?.text !== "string" ||
    !payload.text.trim() ||
    typeof payload?.page_count !== "number" ||
    !Number.isInteger(payload.page_count) ||
    payload.page_count < 1
  ) {
    throw createHttpError(
      502,
      "ai_service_invalid_response",
      "AI text extraction service returned an invalid response."
    );
  }

  return {
    text: payload.text,
    pageCount: payload.page_count,
  };
}

// Reset resume documents left in "processing" after a backend crash or restart.
// Safe only for single-instance startup before accepting traffic.
async function recoverStaleProcessingResumes() {
  const result = await prisma.document.updateMany({
    where: {
      kind: "resume",
      status: "processing",
    },
    data: {
      status: "failed",
      errorMessage: STALE_PROCESSING_MESSAGE,
    },
  });

  return result.count;
}

async function markExtractionFailed(userId, documentId, safeMessage) {
  const result = await prisma.document.updateMany({
    where: {
      id: documentId,
      userId,
      kind: "resume",
      status: "processing",
    },
    data: {
      status: "failed",
      errorMessage: safeMessage,
    },
  });

  return result.count > 0;
}

// Extract text from an owned PDF resume via the internal FastAPI service.
async function extractResumeText(userId, documentId) {
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      userId,
      kind: "resume",
    },
    select: {
      id: true,
      storageKey: true,
      status: true,
      extractedText: true,
    },
  });

  if (!document) {
    throw createHttpError(404, "document_not_found", "Resume not found.");
  }

  if (document.status === "ready") {
    return formatReadyResult(document, true, null);
  }

  if (document.status === "processing") {
    throw createHttpError(
      409,
      "extraction_in_progress",
      "Resume text extraction is already in progress."
    );
  }

  // Atomically claim the document so concurrent requests cannot double-process it.
  const claimed = await prisma.document.updateMany({
    where: {
      id: documentId,
      userId,
      kind: "resume",
      status: {
        in: ["uploaded", "failed"],
      },
    },
    data: {
      status: "processing",
      errorMessage: null,
    },
  });

  if (claimed.count === 0) {
    const current = await prisma.document.findFirst({
      where: {
        id: documentId,
        userId,
        kind: "resume",
      },
      select: {
        id: true,
        status: true,
        extractedText: true,
      },
    });

    if (!current) {
      throw createHttpError(404, "document_not_found", "Resume not found.");
    }

    if (current.status === "ready") {
      return formatReadyResult(current, true, null);
    }

    throw createHttpError(
      409,
      "extraction_in_progress",
      "Resume text extraction is already in progress."
    );
  }

  let extraction;
  try {
    const pdfBytes = await readValidatedResumeBytes(document.storageKey);
    extraction = await callAiExtractText(pdfBytes);
  } catch (error) {
    const safeError =
      error?.statusCode && error?.code
        ? error
        : createHttpError(
            500,
            "extraction_failed",
            "Unable to extract text from the resume PDF."
          );

    const updated = await markExtractionFailed(
      userId,
      documentId,
      safeError.message
    );
    if (!updated) {
      const current = await prisma.document.findFirst({
        where: {
          id: documentId,
          userId,
          kind: "resume",
        },
        select: {
          id: true,
        },
      });

      if (!current) {
        throw createHttpError(404, "document_not_found", "Resume not found.");
      }
    }

    throw safeError;
  }

  // Use updateMany with status: "processing" so concurrent deletion or state
  // changes do not trigger Prisma P2025 or overwrite non-processing documents.
  const updated = await prisma.document.updateMany({
    where: {
      id: documentId,
      userId,
      kind: "resume",
      status: "processing",
    },
    data: {
      extractedText: extraction.text,
      status: "ready",
      errorMessage: null,
    },
  });

  if (updated.count === 0) {
    const current = await prisma.document.findFirst({
      where: {
        id: documentId,
        userId,
        kind: "resume",
      },
      select: {
        id: true,
        status: true,
        extractedText: true,
      },
    });

    if (!current) {
      throw createHttpError(404, "document_not_found", "Resume not found.");
    }

    if (current.status === "ready") {
      return formatReadyResult(current, true, null);
    }

    throw createHttpError(
      409,
      "extraction_interrupted",
      STALE_PROCESSING_MESSAGE
    );
  }

  return formatReadyResult(
    { id: documentId, extractedText: extraction.text },
    false,
    extraction.pageCount
  );
}

module.exports = {
  createResumeDocument,
  listUserResumes,
  getUserResumeById,
  getUserResumeForDownload,
  deleteUserResume,
  extractResumeText,
  recoverStaleProcessingResumes,
  resolveStoragePath,
};
