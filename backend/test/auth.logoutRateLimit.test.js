const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");

const LOGOUT_LIMIT = 30;
const LOGOUT_RATE_LIMIT_MESSAGE =
  "Too many logout attempts. Please try again after 15 minutes.";
const DISALLOWED_ORIGIN = "http://malicious-site.example";
const DUMMY_REFRESH_TOKEN = "dummy-refresh-token-value-for-test";
const TEST_FAMILY_ID = crypto.randomUUID();

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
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

function assertSafeTooManyRequests(res, sensitiveValues = []) {
  assert.equal(res.status, 429);
  assert.deepEqual(res.body, {
    error: {
      code: "too_many_requests",
      message: LOGOUT_RATE_LIMIT_MESSAGE,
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

test("POST /auth/logout preserves Origin validation and revocation behavior while enforcing 30 req / 15 min limit", async (t) => {
  const origFindUnique = prisma.refreshToken.findUnique;
  const origUpdateMany = prisma.refreshToken.updateMany;
  const findCalls = [];
  const updateCalls = [];

  prisma.refreshToken.findUnique = async (args) => {
    findCalls.push(args);
    return { familyId: TEST_FAMILY_ID };
  };

  prisma.refreshToken.updateMany = async (args) => {
    updateCalls.push(args);
    return { count: 1 };
  };

  t.after(() => {
    prisma.refreshToken.findUnique = origFindUnique;
    prisma.refreshToken.updateMany = origUpdateMany;
  });

  // Request 1: disallowed Origin still returns 403 and does not hit DB.
  const badOriginRes = await request(app)
    .post("/auth/logout")
    .set("Origin", DISALLOWED_ORIGIN)
    .set("Cookie", `careerpilot_refresh=${DUMMY_REFRESH_TOKEN}`);

  assert.equal(badOriginRes.status, 403);
  assert.equal(badOriginRes.body?.error?.code, "invalid_origin");
  assertDraft8Headers(badOriginRes);
  assert.equal(findCalls.length, 0);
  assert.equal(updateCalls.length, 0);

  // Request 2: valid logout looks up family by hashed token, revokes that family, and clears cookie.
  const validLogoutRes = await request(app)
    .post("/auth/logout")
    .set("Origin", env.clientOrigin)
    .set("Cookie", `careerpilot_refresh=${DUMMY_REFRESH_TOKEN}`);

  assert.equal(validLogoutRes.status, 200);
  assert.deepEqual(validLogoutRes.body, {
    message: "Logged out successfully.",
  });
  assertDraft8Headers(validLogoutRes);

  const setCookies = validLogoutRes.headers["set-cookie"] || [];
  assert.ok(
    setCookies.some((header) => header.startsWith("careerpilot_refresh=;")),
    "Expected careerpilot_refresh cookie to be cleared"
  );

  assert.equal(findCalls.length, 1);
  assert.equal(
    findCalls[0]?.where?.tokenHash,
    sha256Hex(DUMMY_REFRESH_TOKEN)
  );
  assert.equal(updateCalls.length, 1);
  assert.equal(updateCalls[0]?.where?.familyId, TEST_FAMILY_ID);
  assert.equal(updateCalls[0]?.where?.revokedAt, null);
  assert.ok(updateCalls[0]?.data?.revokedAt instanceof Date);

  // Requests 3..30: remaining quota allowed.
  for (let i = 3; i <= LOGOUT_LIMIT; i += 1) {
    const res = await request(app)
      .post("/auth/logout")
      .set("Cookie", `careerpilot_refresh=${DUMMY_REFRESH_TOKEN}`);
    assert.equal(res.status, 200, `logout request ${i} should not be limited`);
    assertDraft8Headers(res);
  }

  const findsBeforeBlocked = findCalls.length;
  const callsBeforeBlocked = updateCalls.length;
  assert.equal(findsBeforeBlocked, LOGOUT_LIMIT - 1);
  assert.equal(callsBeforeBlocked, LOGOUT_LIMIT - 1);

  // Request 31: blocked with 429 before DB lookup/write or cookie clearing.
  const blockedRes = await request(app)
    .post("/auth/logout")
    .set("Cookie", `careerpilot_refresh=${DUMMY_REFRESH_TOKEN}`);

  assertSafeTooManyRequests(blockedRes, [
    DUMMY_REFRESH_TOKEN,
    sha256Hex(DUMMY_REFRESH_TOKEN),
    TEST_FAMILY_ID,
  ]);
  assert.equal(findCalls.length, findsBeforeBlocked);
  assert.equal(updateCalls.length, callsBeforeBlocked);

  // Disallowed Origin after quota exhaustion also gets 429 (limiter runs before validateOrigin).
  const blockedBadOriginRes = await request(app)
    .post("/auth/logout")
    .set("Origin", DISALLOWED_ORIGIN)
    .set("Cookie", `careerpilot_refresh=${DUMMY_REFRESH_TOKEN}`);

  assertSafeTooManyRequests(blockedBadOriginRes, [
    DUMMY_REFRESH_TOKEN,
    sha256Hex(DUMMY_REFRESH_TOKEN),
    TEST_FAMILY_ID,
  ]);
  assert.equal(findCalls.length, findsBeforeBlocked);
  assert.equal(updateCalls.length, callsBeforeBlocked);
});
