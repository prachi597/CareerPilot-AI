
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");

const { env } = require("./config/env");
const healthRoutes = require("./modules/health/health.routes");
const authRoutes = require("./modules/auth/auth.routes");
const profileRoutes = require("./modules/profile/profile.routes");
const documentsRoutes = require("./modules/documents/documents.routes");
const resumeAnalysisRoutes = require("./modules/resume-analysis/resumeAnalysis.routes");
const jobMatchingRoutes = require("./modules/job-matching/jobMatching.routes");
const { notFound } = require("./middleware/notFound");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();

app.use(helmet());

app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  })
);

app.use(express.json({ limit: "1mb" }));

// Read HTTP cookies
app.use(cookieParser());

if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

app.use(healthRoutes);
app.use(authRoutes);
app.use(profileRoutes);
app.use(documentsRoutes);
app.use(resumeAnalysisRoutes);
app.use(jobMatchingRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = { app };
