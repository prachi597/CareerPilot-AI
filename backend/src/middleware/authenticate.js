
const jwt = require("jsonwebtoken");
const { env } = require("../config/env");

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (typeof authHeader !== "string") {
    return res.status(401).json({
      error: {
        code: "unauthorized",
        message: "Authentication token is required.",
      },
    });
  }

  const parts = authHeader.split(" ");

  if (
    parts.length !== 2 ||
    parts[0] !== "Bearer" ||
    !parts[1] ||
    /\s/.test(parts[1])
  ) {
    return res.status(401).json({
      error: {
        code: "unauthorized",
        message: "Authentication token is required.",
      },
    });
  }

  const accessToken = parts[1];

  let decoded;
  try {
    decoded = jwt.verify(
      accessToken,
      env.jwtAccessSecret,
      {
        issuer: "careerpilot-api",
        audience: "careerpilot-client",
        algorithms: ["HS256"],
      }
    );
  } catch (error) {
    return res.status(401).json({
      error: {
        code: "invalid_token",
        message: "Invalid or expired authentication token.",
      },
    });
  }

  if (typeof decoded?.sub !== "string" || !decoded.sub.trim()) {
    return res.status(401).json({
      error: {
        code: "invalid_token",
        message: "Invalid or expired authentication token.",
      },
    });
  }

  req.user = {
    id: decoded.sub,
    email: decoded.email,
  };

  next();
}

module.exports = { authenticate };
