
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
} = require("../../middleware/rateLimiter");

const { validateOrigin } = require("../../middleware/validateOrigin");

const router = express.Router();

// Public authentication routes with rate limiting
router.post("/auth/register", registerLimiter, register);
router.post("/auth/login", loginLimiter, login);

// Cookie-based routes with Origin validation
router.post("/auth/refresh", refreshLimiter, validateOrigin, refresh);
router.post("/auth/logout", validateOrigin, logout);

// Protected route
router.get("/auth/me", authenticate, me);

module.exports = router;
