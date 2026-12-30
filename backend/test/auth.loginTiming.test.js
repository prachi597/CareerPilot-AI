const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

const { prisma } = require("../src/lib/prisma");
const { loginUser } = require("../src/modules/auth/auth.service");

const BCRYPT_COST_12_REGEX = /^\$2[aby]\$12\$.{53}$/;

function createMockUser(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    fullName: "Prachi Student",
    email: "student@example.com",
    passwordHash: "$2b$12$abcdefghijklmnopqrstuv1234567890123456789012345678901",
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    ...overrides,
  };
}

function installLoginMocks(t, { findUnique, compare }) {
  const origFindUnique = prisma.user.findUnique;
  const origCompare = bcrypt.compare;

  prisma.user.findUnique = findUnique;
  bcrypt.compare = compare;

  t.after(() => {
    prisma.user.findUnique = origFindUnique;
    bcrypt.compare = origCompare;
  });
}

test("loginUser still runs bcrypt.compare with a cost-12 dummy hash when user does not exist", async (t) => {
  let lookedUpEmail = null;
  let compareCallCount = 0;
  let comparedHash = null;

  installLoginMocks(t, {
    findUnique: async ({ where }) => {
      lookedUpEmail = where.email;
      return null;
    },
    compare: async (password, hash) => {
      compareCallCount += 1;
      comparedHash = hash;
      return false;
    },
  });

  await assert.rejects(
    () => loginUser({ email: "  Missing@Example.COM  ", password: "WrongPassword1" }),
    (error) => {
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "invalid_credentials");
      assert.equal(error.message, "Invalid email or password.");
      return true;
    }
  );

  assert.equal(lookedUpEmail, "missing@example.com");
  assert.equal(compareCallCount, 1);
  assert.match(comparedHash, BCRYPT_COST_12_REGEX);
});

test("loginUser rejects unknown user even if bcrypt.compare returns true", async (t) => {
  let compareCallCount = 0;

  installLoginMocks(t, {
    findUnique: async () => null,
    compare: async () => {
      compareCallCount += 1;
      return true;
    },
  });

  await assert.rejects(
    () => loginUser({ email: "unknown@example.com", password: "AnyPassword1" }),
    (error) => {
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "invalid_credentials");
      assert.equal(error.message, "Invalid email or password.");
      return true;
    }
  );

  assert.equal(compareCallCount, 1);
});

test("loginUser compares against stored hash and returns identical 401 for wrong password", async (t) => {
  const user = createMockUser();
  let compareCallCount = 0;
  let comparedHash = null;

  installLoginMocks(t, {
    findUnique: async ({ where }) => (where.email === user.email ? user : null),
    compare: async (password, hash) => {
      compareCallCount += 1;
      comparedHash = hash;
      return false;
    },
  });

  await assert.rejects(
    () => loginUser({ email: "STUDENT@EXAMPLE.COM", password: "WrongPassword1" }),
    (error) => {
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "invalid_credentials");
      assert.equal(error.message, "Invalid email or password.");
      return true;
    }
  );

  assert.equal(compareCallCount, 1);
  assert.equal(comparedHash, user.passwordHash);
});

test("loginUser returns safe user fields on valid credentials without exposing passwordHash", async (t) => {
  const user = createMockUser();
  let compareCallCount = 0;
  let comparedHash = null;

  installLoginMocks(t, {
    findUnique: async ({ where }) => (where.email === user.email ? user : null),
    compare: async (password, hash) => {
      compareCallCount += 1;
      comparedHash = hash;
      return true;
    },
  });

  const result = await loginUser({
    email: "  student@example.com ",
    password: "ValidPassword1",
  });

  assert.equal(compareCallCount, 1);
  assert.equal(comparedHash, user.passwordHash);
  assert.deepEqual(result, {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    createdAt: user.createdAt,
  });
  assert.equal("passwordHash" in result, false);
});
