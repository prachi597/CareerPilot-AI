
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

// Key authenticated routes by user ID, falling back to IPv6-safe client IP.
function userOrIpKeyGenerator(req) {
  if (req.user?.id) {
    return `user:${req.user.id}`;
  }
  return `ip:${ipKeyGenerator(req.ip)}`;
}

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

// Limit logout attempts
const logoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "too_many_requests",
      message: "Too many logout attempts. Please try again after 15 minutes.",
    },
  },
});

// Limit AI resume analysis requests per user
const analyzeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  message: {
    error: {
      code: "too_many_requests",
      message: "Too many resume analysis attempts. Please try again after 15 minutes.",
    },
  },
});

// Limit resume upload attempts per user
const uploadResumeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  message: {
    error: {
      code: "too_many_requests",
      message:
        "Too many resume upload attempts. Please try again after 15 minutes.",
    },
  },
});

// Limit resume text extraction attempts per user
const extractTextLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  message: {
    error: {
      code: "too_many_requests",
      message:
        "Too many text extraction attempts. Please try again after 15 minutes.",
    },
  },
});

// Limit AI job matching requests per user
const matchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: userOrIpKeyGenerator,
  message: {
    error: {
      code: "too_many_requests",
      message:
        "Too many job matching attempts. Please try again after 15 minutes.",
    },
  },
});

module.exports = {
  loginLimiter,
  registerLimiter,
  refreshLimiter,
  logoutLimiter,
  analyzeLimiter,
  uploadResumeLimiter,
  extractTextLimiter,
  matchLimiter,
};
