const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");

const UPLOAD_LIMIT = 10;
const EXTRACTION_LIMIT = 15;
const UPLOAD_RATE_LIMIT_MESSAGE =
  "Too many resume upload attempts. Please try again after 15 minutes.";
const EXTRACTION_RATE_LIMIT_MESSAGE =
  "Too many text extraction attempts. Please try again after 15 minutes.";

const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const EXTRACTED_TEXT = "Sample extracted resume text";

function createAccessToken(userId, email = "ratelimit@example.com") {
  return jwt.sign({ sub: userId, email }, env.jwtAccessSecret, {
    algorithm: "HS256",
    expiresIn: "5m",
    issuer: "careerpilot-api",
    audience: "careerpilot-client",
  });
}

function installReadOnlyMocks(t) {
  const origFindFirst = prisma.document.findFirst;
  const origCreate = prisma.document.create;
  const origUpdateMany = prisma.document.updateMany;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst = async ({ where }) => {
    if (!where || where.kind !== "resume" || !where.id || !where.userId) {
      return null;
    }

    return {
      id: where.id,
      storageKey: `${crypto.randomUUID()}.pdf`,
      status: "ready",
      extractedText: EXTRACTED_TEXT,
    };
  };

  prisma.document.create = async () => {
    throw new Error("prisma.document.create must not be called in rate-limit tests");
  };

  prisma.document.updateMany = async () => {
    throw new Error(
      "prisma.document.updateMany must not be called in rate-limit tests"
    );
  };

  globalThis.fetch = async () => {
    throw new Error("globalThis.fetch must not be called in rate-limit tests");
  };

  t.after(() => {
    prisma.document.findFirst = origFindFirst;
    prisma.document.create = origCreate;
    prisma.document.updateMany = origUpdateMany;
    globalThis.fetch = origFetch;
  });
}

function assertDraft8RateLimitHeaders(res) {
  assert.equal(typeof res.headers["ratelimit"], "string");
  assert.ok(res.headers["ratelimit"].length > 0);
  assert.equal(typeof res.headers["ratelimit-policy"], "string");
  assert.ok(res.headers["ratelimit-policy"].length > 0);
  assert.equal(res.headers["x-ratelimit-limit"], undefined);
  assert.equal(res.headers["x-ratelimit-remaining"], undefined);
  assert.equal(res.headers["x-ratelimit-reset"], undefined);
}

function assertSafeRateLimitResponse(res, expectedMessage, sensitiveValues = []) {
  assert.equal(res.status, 429);
  assert.deepEqual(res.body, {
    error: {
      code: "too_many_requests",
      message: expectedMessage,
    },
  });
  assertDraft8RateLimitHeaders(res);

  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("stack"), false);
  assert.equal(serialized.includes("storageKey"), false);
  assert.equal(serialized.includes(env.jwtAccessSecret), false);
  assert.equal(serialized.includes(env.aiServiceSecret), false);

  for (const value of sensitiveValues) {
    if (value) {
      assert.equal(serialized.includes(value), false);
    }
  }
}

async function sendUploadAttempt(token) {
  // Send no file so upload validation exits before touching disk or database.
  return request(app)
    .post("/documents/resume")
    .set("Authorization", `Bearer ${token}`);
}

async function sendExtractionAttempt(token, docId) {
  return request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
}

test("POST /documents/resume allows 10 requests per user and rate-limits the 11th with safe 429", async (t) => {
  installReadOnlyMocks(t);
  const userId = crypto.randomUUID();
  const token = createAccessToken(userId);

  for (let i = 1; i <= UPLOAD_LIMIT; i += 1) {
    const res = await sendUploadAttempt(token);
    assert.equal(res.status, 400, `upload request ${i} should not be rate-limited`);
    assert.equal(res.body?.error?.code, "missing_file");
    assertDraft8RateLimitHeaders(res);
  }

  const blocked = await sendUploadAttempt(token);
  assertSafeRateLimitResponse(blocked, UPLOAD_RATE_LIMIT_MESSAGE, [
    userId,
    token,
  ]);
});

test("POST /documents/resume/:id/extract-text allows 15 requests per user and rate-limits the 16th with safe 429", async (t) => {
  installReadOnlyMocks(t);
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const token = createAccessToken(userId);

  for (let i = 1; i <= EXTRACTION_LIMIT; i += 1) {
    const res = await sendExtractionAttempt(token, docId);
    assert.equal(
      res.status,
      200,
      `extraction request ${i} should not be rate-limited`
    );
    assert.equal(res.body?.document?.status, "ready");
    assertDraft8RateLimitHeaders(res);
  }

  const blocked = await sendExtractionAttempt(token, docId);
  assertSafeRateLimitResponse(blocked, EXTRACTION_RATE_LIMIT_MESSAGE, [
    userId,
    docId,
    token,
  ]);
});

test("unauthenticated requests return 401 before rate limiters and do not consume user quotas", async (t) => {
  installReadOnlyMocks(t);
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const token = createAccessToken(userId);

  for (let i = 1; i <= UPLOAD_LIMIT + 2; i += 1) {
    const res = await request(app)
      .post("/documents/resume")
      .attach("resume", SAMPLE_PDF, {
        filename: "resume.pdf",
        contentType: "application/pdf",
      });
    assert.equal(res.status, 401);
    assert.equal(res.body?.error?.code, "unauthorized");
  }

  for (let i = 1; i <= EXTRACTION_LIMIT + 2; i += 1) {
    const res = await request(app).post(`/documents/resume/${docId}/extract-text`);
    assert.equal(res.status, 401);
    assert.equal(res.body?.error?.code, "unauthorized");
  }

  // Authenticated user still receives the full upload and extraction quotas.
  const uploadRes = await sendUploadAttempt(token);
  assert.equal(uploadRes.status, 400);
  assert.equal(uploadRes.body?.error?.code, "missing_file");

  const extractRes = await sendExtractionAttempt(token, docId);
  assert.equal(extractRes.status, 200);
  assert.equal(extractRes.body?.document?.status, "ready");
});

test("User A and User B have independent upload and extraction quotas from the same IP", async (t) => {
  installReadOnlyMocks(t);
  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const tokenA = createAccessToken(userA, "usera@example.com");
  const tokenB = createAccessToken(userB, "userb@example.com");

  // Exhaust User A upload quota.
  for (let i = 1; i <= UPLOAD_LIMIT; i += 1) {
    const res = await sendUploadAttempt(tokenA);
    assert.notEqual(res.status, 429);
  }
  const blockedUploadA = await sendUploadAttempt(tokenA);
  assertSafeRateLimitResponse(blockedUploadA, UPLOAD_RATE_LIMIT_MESSAGE, [
    userA,
    tokenA,
  ]);

  // User B on the same IP is unaffected for upload.
  const uploadB = await sendUploadAttempt(tokenB);
  assert.equal(uploadB.status, 400);
  assert.equal(uploadB.body?.error?.code, "missing_file");

  // Exhaust User A extraction quota.
  for (let i = 1; i <= EXTRACTION_LIMIT; i += 1) {
    const res = await sendExtractionAttempt(tokenA, docId);
    assert.notEqual(res.status, 429);
  }
  const blockedExtractA = await sendExtractionAttempt(tokenA, docId);
  assertSafeRateLimitResponse(blockedExtractA, EXTRACTION_RATE_LIMIT_MESSAGE, [
    userA,
    docId,
    tokenA,
  ]);

  // User B on the same IP is unaffected for extraction.
  const extractB = await sendExtractionAttempt(tokenB, docId);
  assert.equal(extractB.status, 200);
  assert.equal(extractB.body?.document?.status, "ready");
});

test("upload and extraction quotas are independent for the same user", async (t) => {
  installReadOnlyMocks(t);
  const userUploadFirst = crypto.randomUUID();
  const tokenUploadFirst = createAccessToken(userUploadFirst);
  const docIdA = crypto.randomUUID();

  // Exhaust upload quota, then verify extraction still works.
  for (let i = 1; i <= UPLOAD_LIMIT; i += 1) {
    const res = await sendUploadAttempt(tokenUploadFirst);
    assert.notEqual(res.status, 429);
  }
  const blockedUpload = await sendUploadAttempt(tokenUploadFirst);
  assertSafeRateLimitResponse(blockedUpload, UPLOAD_RATE_LIMIT_MESSAGE, [
    userUploadFirst,
    tokenUploadFirst,
  ]);

  const allowedExtract = await sendExtractionAttempt(tokenUploadFirst, docIdA);
  assert.equal(allowedExtract.status, 200);
  assert.equal(allowedExtract.body?.document?.status, "ready");

  // Exhaust extraction quota for a separate user, then verify upload still works.
  const userExtractFirst = crypto.randomUUID();
  const tokenExtractFirst = createAccessToken(userExtractFirst);
  const docIdB = crypto.randomUUID();

  for (let i = 1; i <= EXTRACTION_LIMIT; i += 1) {
    const res = await sendExtractionAttempt(tokenExtractFirst, docIdB);
    assert.notEqual(res.status, 429);
  }
  const blockedExtract = await sendExtractionAttempt(tokenExtractFirst, docIdB);
  assertSafeRateLimitResponse(blockedExtract, EXTRACTION_RATE_LIMIT_MESSAGE, [
    userExtractFirst,
    docIdB,
    tokenExtractFirst,
  ]);

  const allowedUpload = await sendUploadAttempt(tokenExtractFirst);
  assert.equal(allowedUpload.status, 400);
  assert.equal(allowedUpload.body?.error?.code, "missing_file");
});
