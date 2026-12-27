
const { rateLimit } = require("express-rate-limit");

// Limit login attempts
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "too_many_requests",
      message: "Too many login attempts. Please try again after 15 minutes.",
    },
  },
});

// Limit registration attempts
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "too_many_requests",
      message: "Too many registration attempts. Please try again later.",
    },
  },
});

// Limit refresh-token attempts
const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "too_many_requests",
      message: "Too many token refresh attempts. Please try again after 15 minutes.",
    },
  },
});

module.exports = {
  loginLimiter,
  registerLimiter,
  refreshLimiter,
};
