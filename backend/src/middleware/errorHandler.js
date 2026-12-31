
const SAFE_SERVER_ERRORS = new Map([
  ["ai_service_unavailable", "AI service is currently unavailable."],
  ["ai_service_timeout", "AI service request timed out. Please try again."],
  ["ai_invalid_response", "AI service returned an invalid response."],
  ["llm_not_configured", "AI service is not properly configured."],
  ["llm_auth_error", "AI service authentication failed."],
  ["ai_service_auth_error", "AI service authentication failed."],
  ["ai_service_error", "Unable to extract text from the resume PDF."],
  ["ai_service_invalid_response", "AI service returned an invalid response."],
]);

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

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
