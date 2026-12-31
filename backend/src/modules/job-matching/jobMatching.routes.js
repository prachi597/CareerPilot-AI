const express = require("express");

const {
  createJobMatchController,
  getJobMatchesController,
  getJobMatchByIdController,
} = require("./jobMatching.controller");

const { authenticate } = require("../../middleware/authenticate");
const { matchLimiter } = require("../../middleware/rateLimiter");

const router = express.Router();

// Protected job description matching routes
router.post(
  "/jobs/match",
  authenticate,
  matchLimiter,
  createJobMatchController
);
router.get("/jobs/matches", authenticate, getJobMatchesController);
router.get("/jobs/matches/:id", authenticate, getJobMatchByIdController);

module.exports = router;
