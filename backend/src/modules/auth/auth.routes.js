
const express = require("express");

const {
  register,
  login,
  refresh,
  logout,
  me,
} = require("./auth.controller");

const { authenticate } = require("../../middleware/authenticate");

const {
  loginLimiter,
  registerLimiter,
  refreshLimiter,
  logoutLimiter,
} = require("../../middleware/rateLimiter");

const { validateOrigin } = require("../../middleware/validateOrigin");

const router = express.Router();

// Public authentication routes with rate limiting
router.post("/auth/register", registerLimiter, register);
router.post("/auth/login", loginLimiter, login);

// Cookie-based routes with Origin validation and rate limiting
router.post("/auth/refresh", refreshLimiter, validateOrigin, refresh);
router.post("/auth/logout", logoutLimiter, validateOrigin, logout);

// Protected route
router.get("/auth/me", authenticate, me);

module.exports = router;
