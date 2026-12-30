const { app } = require("./app");
const { env } = require("./config/env");
const { prisma } = require("./lib/prisma");
const {
  recoverStaleProcessingResumes,
} = require("./modules/documents/documents.service");

const SHUTDOWN_TIMEOUT_MS = 10_000;

function getSafeErrorReason(error) {
  return typeof error?.code === "string"
    ? error.code
    : error?.name || "unknown_error";
}

function createShutdownHandler(
  server,
  {
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
    prismaClient = prisma,
    exit = (code) => process.exit(code),
    logger = console,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  } = {}
) {
  let shuttingDown = false;

  return async function shutdown(signal) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    logger.log(`Received ${signal}; shutting down gracefully.`);

    const forceTimer = setTimeoutFn(() => {
      logger.error("Graceful shutdown timed out; exiting.");
      exit(1);
    }, timeoutMs);

    if (typeof forceTimer?.unref === "function") {
      forceTimer.unref();
    }

    let exitCode = 0;

    try {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    } catch (error) {
      exitCode = 1;
      logger.error("Error closing HTTP server:", getSafeErrorReason(error));
    }

    try {
      await prismaClient.$disconnect();
    } catch (error) {
      exitCode = 1;
      logger.error("Error disconnecting Prisma:", getSafeErrorReason(error));
    }

    clearTimeoutFn(forceTimer);
    exit(exitCode);
  };
}

async function startServer() {
  try {
    const recoveredCount = await recoverStaleProcessingResumes();
    if (recoveredCount > 0) {
      console.log(
        `Startup recovery reset ${recoveredCount} interrupted resume extraction(s) to failed.`
      );
    }
  } catch (error) {
    console.error(
      "Startup recovery failed; server will not start.",
      getSafeErrorReason(error)
    );
    process.exit(1);
    return null;
  }

  return app.listen(env.port, () => {
    console.log(`CareerPilot API listening on http://localhost:${env.port}`);
  });
}

if (require.main === module) {
  startServer().then((server) => {
    if (!server) {
      return;
    }
    const shutdown = createShutdownHandler(server);
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  });
}

module.exports = {
  SHUTDOWN_TIMEOUT_MS,
  startServer,
  createShutdownHandler,
};
