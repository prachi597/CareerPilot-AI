const assert = require("node:assert/strict");
const path = require("node:path");
const dotenv = require("dotenv");
const request = require("supertest");

// Load backend/.env so the script also works if run from the project root.
dotenv.config({ path: path.resolve(__dirname, ".env") });
process.env.NODE_ENV = "test";

const { app } = require("./src/app");
const { prisma } = require("./src/lib/prisma");

const ALLOWED_ORIGIN = "http://localhost:5173";
const DISALLOWED_ORIGIN = "http://malicious-site.example";

async function runCase({ name, origin, expectedStatus, expectedCode }) {
  const response = await request(app)
    .post("/auth/refresh")
    .set("Origin", origin);

  const errorCode = response.body?.error?.code ?? null;
  const errorMessage = response.body?.error?.message ?? null;

  assert.equal(
    response.status,
    expectedStatus,
    `${name}: expected HTTP ${expectedStatus}, got ${response.status}`
  );

  if (expectedCode) {
    assert.equal(
      errorCode,
      expectedCode,
      `${name}: expected error code "${expectedCode}", got "${errorCode}"`
    );
  }

  console.log(
    `[PASS] ${name} -> HTTP ${response.status} (code: ${errorCode}, message: ${errorMessage})`
  );
}

async function main() {
  try {
    await runCase({
      name: "Allowed Origin without refresh cookie",
      origin: ALLOWED_ORIGIN,
      expectedStatus: 401,
      expectedCode: "invalid_refresh_token",
    });

    await runCase({
      name: "Disallowed Origin",
      origin: DISALLOWED_ORIGIN,
      expectedStatus: 403,
      expectedCode: "invalid_origin",
    });

    console.log("All Origin validation checks passed.");
  } catch (error) {
    console.error(`[FAIL] ${error.message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
