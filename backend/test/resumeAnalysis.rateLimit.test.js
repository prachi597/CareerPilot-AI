const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");
const { analyzeLimiter } = require("../src/middleware/rateLimiter");

const ANALYZE_LIMIT = 10;
const ANALYZE_RATE_LIMIT_MESSAGE =
  "Too many resume analysis attempts. Please try again after 15 minutes.";

function createAccessToken(userId, email = "analysis@example.com") {
  return jwt.sign({ sub: userId, email }, env.jwtAccessSecret, {
    algorithm: "HS256",
    expiresIn: "5m",
    issuer: "careerpilot-api",
    audience: "careerpilot-client",
  });
}

function installNoDbOrNetworkMocks(t) {
  const origDocFindFirst = prisma.document.findFirst;
  const origProfileFindUnique = prisma.profile.findUnique;
  const origAnalysisCreate = prisma.resumeAnalysis.create;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst = async () => {
    throw new Error("prisma.document.findFirst must not be called");
  };
  prisma.profile.findUnique = async () => {
    throw new Error("prisma.profile.findUnique must not be called");
  };
  prisma.resumeAnalysis.create = async () => {
    throw new Error("prisma.resumeAnalysis.create must not be called");
  };
  globalThis.fetch = async () => {
    throw new Error("globalThis.fetch must not be called");
  };

  t.after(() => {
    prisma.document.findFirst = origDocFindFirst;
    prisma.profile.findUnique = origProfileFindUnique;
    prisma.resumeAnalysis.create = origAnalysisCreate;
    globalThis.fetch = origFetch;
  });
}

function assertDraft8Headers(res) {
  assert.equal(typeof res.headers["ratelimit"], "string");
  assert.ok(res.headers["ratelimit"].length > 0);
  assert.equal(typeof res.headers["ratelimit-policy"], "string");
  assert.ok(res.headers["ratelimit-policy"].length > 0);
  assert.equal(res.headers["x-ratelimit-limit"], undefined);
  assert.equal(res.headers["x-ratelimit-remaining"], undefined);
  assert.equal(res.headers["x-ratelimit-reset"], undefined);
}

function assertSafeRateLimitResponse(res, sensitiveValues = []) {
  assert.equal(res.status, 429);
  assert.deepEqual(res.body, {
    error: {
      code: "too_many_requests",
      message: ANALYZE_RATE_LIMIT_MESSAGE,
    },
  });
  assertDraft8Headers(res);

  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("stack"), false);
  assert.equal(serialized.includes(env.jwtAccessSecret), false);
  assert.equal(serialized.includes(env.jwtRefreshSecret), false);
  assert.equal(serialized.includes(env.aiServiceSecret), false);
  for (const value of sensitiveValues) {
    if (value) {
      assert.equal(serialized.includes(value), false);
    }
  }
}

async function sendAnalyzeRequest(token) {
  // Invalid UUID triggers a 400 immediately inside the controller without touching DB or AI.
  return request(app)
    .post("/resumes/not-a-uuid/analyze")
    .set("Authorization", `Bearer ${token}`);
}

test("POST /resumes/:documentId/analyze enforces 10 req / 15 min per user and isolates User A and User B on the same IP", async (t) => {
  installNoDbOrNetworkMocks(t);

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();
  const tokenA = createAccessToken(userA, "usera@example.com");
  const tokenB = createAccessToken(userB, "userb@example.com");

  for (let i = 1; i <= ANALYZE_LIMIT; i += 1) {
    const res = await sendAnalyzeRequest(tokenA);
    assert.equal(res.status, 400, `User A request ${i} should not be limited`);
    assert.equal(res.body?.error?.code, "invalid_document_id");
    assertDraft8Headers(res);
  }

  const blockedA = await sendAnalyzeRequest(tokenA);
  assertSafeRateLimitResponse(blockedA, [userA, tokenA]);

  // User B on the same IP keeps an independent quota.
  const allowedB = await sendAnalyzeRequest(tokenB);
  assert.equal(allowedB.status, 400);
  assert.equal(allowedB.body?.error?.code, "invalid_document_id");
  assertDraft8Headers(allowedB);
});

test("POST /resumes/:documentId/analyze rejects unauthenticated requests with 401 before analyzeLimiter", async (t) => {
  installNoDbOrNetworkMocks(t);

  const userId = crypto.randomUUID();
  const token = createAccessToken(userId);
  const docId = crypto.randomUUID();

  for (let i = 1; i <= ANALYZE_LIMIT + 2; i += 1) {
    const res = await request(app).post(`/resumes/${docId}/analyze`);
    assert.equal(res.status, 401);
    assert.equal(res.body?.error?.code, "unauthorized");
  }

  const allowedUser = await sendAnalyzeRequest(token);
  assert.equal(allowedUser.status, 400);
  assert.equal(allowedUser.body?.error?.code, "invalid_document_id");
});

test("analyzeLimiter falls back to IP-based keying when req.user.id is absent and stays isolated from user keys", async (t) => {
  installNoDbOrNetworkMocks(t);

  const isolatedApp = express();
  isolatedApp.post("/test-analyze", analyzeLimiter, (req, res) => {
    res.status(200).json({ ok: true });
  });

  for (let i = 1; i <= ANALYZE_LIMIT; i += 1) {
    const res = await request(isolatedApp).post("/test-analyze");
    assert.equal(res.status, 200, `IP fallback request ${i} should not be limited`);
    assertDraft8Headers(res);
  }

  const blockedIp = await request(isolatedApp).post("/test-analyze");
  assertSafeRateLimitResponse(blockedIp);

  // Exhausting the IP fallback bucket does not block a fresh authenticated user on the same IP.
  const userC = crypto.randomUUID();
  const tokenC = createAccessToken(userC, "userc@example.com");
  const allowedUserC = await sendAnalyzeRequest(tokenC);
  assert.equal(allowedUserC.status, 400);
  assert.equal(allowedUserC.body?.error?.code, "invalid_document_id");
  assertDraft8Headers(allowedUserC);
});
