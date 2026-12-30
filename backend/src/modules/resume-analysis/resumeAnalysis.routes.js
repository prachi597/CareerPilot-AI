const express = require("express");

const {
  analyzeResumeController,
  getAnalysesController,
  getAnalysisByIdController,
} = require("./resumeAnalysis.controller");

const { authenticate } = require("../../middleware/authenticate");
const { analyzeLimiter } = require("../../middleware/rateLimiter");

const router = express.Router();

// Protected resume analysis routes
router.post(
  "/resumes/:documentId/analyze",
  authenticate,
  analyzeLimiter,
  analyzeResumeController
);
router.get("/resumes/analyses", authenticate, getAnalysesController);
router.get("/resumes/analyses/:id", authenticate, getAnalysisByIdController);

module.exports = router;
