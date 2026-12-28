
const dotenv = require("dotenv");

dotenv.config();

function required(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(
      `Missing ${name}. Copy backend/.env.example to backend/.env and set it.`
    );
  }

  return value;
}

const jwtAccessSecret = required("JWT_ACCESS_SECRET");
const jwtRefreshSecret = required("JWT_REFRESH_SECRET");

if (jwtAccessSecret.length < 64 || jwtRefreshSecret.length < 64) {
  throw new Error("JWT secrets must be at least 64 characters long.");
}

const env = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: required("DATABASE_URL"),
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",

  jwtAccessSecret,
  jwtRefreshSecret,

  accessTokenExpiresIn: "15m",
  refreshTokenDays: 7,

  nodeEnv: process.env.NODE_ENV || "development",
  cookieSecure: process.env.NODE_ENV === "production",
  uploadDir: process.env.UPLOAD_DIR || "uploads",
  aiServiceUrl: process.env.AI_SERVICE_URL || "http://localhost:8000",
  aiServiceSecret: required("AI_SERVICE_SECRET"),
};

module.exports = { env };
