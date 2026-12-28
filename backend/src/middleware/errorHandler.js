
const SAFE_SERVER_ERRORS = new Map([
  [
    "ai_service_unavailable",
    "AI text extraction service is currently unavailable.",
  ],
  ["ai_service_timeout", "PDF text extraction timed out. Please try again."],
]);

function errorHandler(err, req, res, next) {
  if (err instanceof SyntaxError && err.type === "entity.parse.failed") {
    return res.status(400).json({
      error: {
        code: "invalid_json",
        message: "Request body must be valid JSON.",
      },
    });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      error: {
        code: "payload_too_large",
        message: "Request body is too large.",
      },
    });
  }

  const statusCode = err.statusCode || err.status || 500;

  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error(err);
  }

  const safeServerMessage = isServerError
    ? SAFE_SERVER_ERRORS.get(err.code)
    : undefined;

  return res.status(statusCode).json({
    error: {
      code: isServerError
        ? safeServerMessage
          ? err.code
          : "internal_error"
        : err.code || "request_error",

      message: isServerError
        ? safeServerMessage || "Something went wrong."
        : err.message,
    },
  });
}

module.exports = { errorHandler };
