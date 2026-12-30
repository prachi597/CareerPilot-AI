const express = require("express");
const multer = require("multer");

const {
  uploadResume,
  listResumes,
  getResume,
  downloadResume,
  deleteResume,
  extractResume,
} = require("./documents.controller");

const { authenticate } = require("../../middleware/authenticate");
const {
  uploadResumeLimiter,
  extractTextLimiter,
} = require("../../middleware/rateLimiter");
const {
  MAX_RESUME_SIZE_BYTES,
  hasPdfExtensionAndMime,
} = require("./documents.validation");

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESUME_SIZE_BYTES,
    files: 1,
    fields: 5,
  },
  fileFilter(req, file, cb) {
    if (!hasPdfExtensionAndMime(file.originalname, file.mimetype)) {
      const error = new Error(
        "Only PDF files (.pdf) with MIME type application/pdf are allowed."
      );
      error.statusCode = 400;
      error.code = "invalid_file_type";
      return cb(error, false);
    }
    cb(null, true);
  },
});

function handleResumeUpload(req, res, next) {
  upload.single("resume")(req, res, (err) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          error: {
            code: "file_too_large",
            message: "Resume file must not exceed 5 MB.",
          },
        });
      }

      if (
        err.code === "LIMIT_FILE_COUNT" ||
        err.code === "LIMIT_UNEXPECTED_FILE"
      ) {
        return res.status(400).json({
          error: {
            code: "invalid_upload",
            message: "Upload exactly one PDF file using the 'resume' field.",
          },
        });
      }

      return res.status(400).json({
        error: {
          code: "upload_error",
          message: "Invalid file upload request.",
        },
      });
    }

    if (err.statusCode && err.code) {
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }

    return next(err);
  });
}

// All document routes require authentication; auth runs before rate limiters and Multer.
router.post(
  "/documents/resume",
  authenticate,
  uploadResumeLimiter,
  handleResumeUpload,
  uploadResume
);
router.get("/documents/resume", authenticate, listResumes);
router.get("/documents/resume/:id", authenticate, getResume);
router.get("/documents/resume/:id/download", authenticate, downloadResume);
router.post(
  "/documents/resume/:id/extract-text",
  authenticate,
  extractTextLimiter,
  extractResume
);
router.delete("/documents/resume/:id", authenticate, deleteResume);

module.exports = router;
