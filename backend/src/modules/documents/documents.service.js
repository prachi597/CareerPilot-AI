const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const { constants: fsConstants } = require("node:fs");
const path = require("node:path");

const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");
const { isValidStorageKey } = require("./documents.validation");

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

module.exports = {
  createResumeDocument,
  listUserResumes,
  getUserResumeById,
  getUserResumeForDownload,
  deleteUserResume,
  resolveStoragePath,
};
