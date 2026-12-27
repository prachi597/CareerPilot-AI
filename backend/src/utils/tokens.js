const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { env } = require("../config/env");

// Generate a short-lived JWT access token
function generateAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
    },
    env.jwtAccessSecret,
    {
      algorithm: "HS256",
      expiresIn: env.accessTokenExpiresIn,
      issuer: "careerpilot-api",
      audience: "careerpilot-client",
    }
  );
}

// Generate a secure random refresh token
function generateRefreshToken() {
  return crypto.randomBytes(64).toString("hex");
}

// Hash refresh token before storing it in the database
function hashRefreshToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
};