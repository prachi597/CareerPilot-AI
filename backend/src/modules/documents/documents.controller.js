const fs = require("node:fs");

const {
  createResumeDocument,
  listUserResumes,
  getUserResumeById,
  getUserResumeForDownload,
  deleteUserResume,
  extractResumeText,
} = require("./documents.service");

const {
  validateResumeFile,
  isValidUuid,
  buildSafeDownloadFilename,
} = require("./documents.validation");

function respondInvalidId(res) {
  return res.status(400).json({
    error: {
      code: "invalid_document_id",
      message: "Document ID must be a valid UUID.",
    },
  });
}

// Upload a single PDF resume for the authenticated user.
async function uploadResume(req, res, next) {
  try {
    const validation = validateResumeFile(req.file);

    if (validation.error) {
      return res.status(validation.statusCode).json({
        error: validation.error,
      });
    }

    const document = await createResumeDocument(req.user.id, validation.value);

    return res.status(201).json({
      message: "Resume uploaded successfully.",
      document,
    });
  } catch (error) {
    next(error);
  }
}

// List all resumes belonging to the authenticated user.
async function listResumes(req, res, next) {
  try {
    const documents = await listUserResumes(req.user.id);

    return res.status(200).json({
      documents,
    });
  } catch (error) {
    next(error);
  }
}

// Get metadata for one resume owned by the authenticated user.
async function getResume(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return respondInvalidId(res);
    }

    const document = await getUserResumeById(req.user.id, req.params.id);

    return res.status(200).json({
      document,
    });
  } catch (error) {
    next(error);
  }
}

// Stream an owned resume PDF as a private attachment.
async function downloadResume(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return respondInvalidId(res);
    }

    const { document, filePath } = await getUserResumeForDownload(
      req.user.id,
      req.params.id
    );

    const safeFilename = buildSafeDownloadFilename(document.originalFilename);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeFilename}"`
    );
    res.setHeader("Content-Length", String(document.sizeBytes));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");

    const stream = fs.createReadStream(filePath);

    stream.on("error", (streamError) => {
      if (!res.headersSent) {
        return next(streamError);
      }
      const safeReason =
        typeof streamError?.code === "string"
          ? streamError.code
          : streamError?.name || "unknown_error";
      console.error("Resume download stream error:", safeReason);
      res.destroy();
    });

    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

// Delete an owned resume and its stored PDF file.
async function deleteResume(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return respondInvalidId(res);
    }

    await deleteUserResume(req.user.id, req.params.id);

    return res.status(200).json({
      message: "Resume deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
}

// Extract text from an owned PDF resume using the AI service.
async function extractResume(req, res, next) {
  try {
    if (!isValidUuid(req.params.id)) {
      return respondInvalidId(res);
    }

    const result = await extractResumeText(req.user.id, req.params.id);

    return res.status(200).json({
      message: result.alreadyExtracted
        ? "Resume text has already been extracted."
        : "Resume text extracted successfully.",
      document: result.document,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  uploadResume,
  listResumes,
  getResume,
  downloadResume,
  deleteResume,
  extractResume,
};
