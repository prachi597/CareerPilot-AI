const express = require("express");
const { prisma } = require("../../lib/prisma");

const router = express.Router();

router.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: "ok",
      service: "careerpilot-api",
      database: "up",
    });
  } catch (error) {
    const safeReason =
      typeof error?.code === "string"
        ? error.code
        : error?.name || "unknown_error";
    console.error("Database health check failed:", safeReason);
    res.status(503).json({
      status: "degraded",
      service: "careerpilot-api",
      database: "down",
    });
  }
});

module.exports = router;
