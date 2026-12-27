
const { env } = require("../config/env");

function validateOrigin(req, res, next) {
  const origin = req.get("Origin");

  // Allow requests without Origin (e.g. trusted server-side clients).
  if (!origin) {
    return next();
  }

  if (origin !== env.clientOrigin) {
    return res.status(403).json({
      error: {
        code: "invalid_origin",
        message: "Request origin is not allowed.",
      },
    });
  }

  next();
}

module.exports = { validateOrigin };
