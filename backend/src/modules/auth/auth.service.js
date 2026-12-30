
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");

const BCRYPT_SALT_ROUNDS = 12;
const ROTATION_REUSE_GRACE_MS = 10_000;

// Precompute a real cost-12 dummy hash from random bytes so failed logins for
// unknown emails still run bcrypt.compare(), avoiding account-existence timing leaks.
const dummyPasswordHashPromise = bcrypt.hash(
  crypto.randomBytes(32).toString("hex"),
  BCRYPT_SALT_ROUNDS
);

const {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} = require("../../utils/tokens");

// Create an authentication error
function createAuthError() {
  const error = new Error("Invalid or expired refresh token.");
  error.statusCode = 401;
  error.code = "invalid_refresh_token";
  return error;
}

// Register a new student
async function registerUser({ fullName, email, password }) {
  const normalizedName = fullName.trim();
  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    const error = new Error("Email is already registered.");
    error.statusCode = 409;
    error.code = "email_already_exists";
    throw error;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  try {
    return await prisma.user.create({
      data: {
        fullName: normalizedName,
        email: normalizedEmail,
        passwordHash,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        createdAt: true,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const conflictError = new Error("Email is already registered.");
      conflictError.statusCode = 409;
      conflictError.code = "email_already_exists";
      throw conflictError;
    }
    throw error;
  }
}

// Login an existing student
async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  const passwordHash = user
    ? user.passwordHash
    : await dummyPasswordHashPromise;
  const isPasswordValid = await bcrypt.compare(password, passwordHash);

  if (!user || !isPasswordValid) {
    const error = new Error("Invalid email or password.");
    error.statusCode = 401;
    error.code = "invalid_credentials";
    throw error;
  }

  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    createdAt: user.createdAt,
  };
}

// Create a new user session
async function createUserSession(user) {
  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const familyId = crypto.randomUUID();

  const expiresAt = new Date(
    Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000
  );

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      familyId,
      tokenHash,
      expiresAt,
    },
  });

  return {
    accessToken,
    refreshToken,
  };
}

// Rotate an existing refresh token with per-family reuse detection
async function refreshUserSession(refreshToken) {
  if (!refreshToken || typeof refreshToken !== "string") {
    throw createAuthError();
  }

  const oldTokenHash = hashRefreshToken(refreshToken);
  const now = new Date();

  let outcome;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const storedToken = await tx.refreshToken.findUnique({
        where: {
          tokenHash: oldTokenHash,
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              createdAt: true,
            },
          },
        },
      });

      if (!storedToken || storedToken.expiresAt <= now) {
        return { status: "invalid" };
      }

      if (storedToken.revokedAt !== null) {
        // Explicit logout or already-revoked family tokens have no replacement link.
        if (storedToken.replacedByTokenId === null) {
          return { status: "invalid" };
        }

        const elapsedMs = now.getTime() - storedToken.revokedAt.getTime();
        // Allow a short window for simultaneous multi-tab refreshes without
        // revoking the newly rotated token, while still denying a second token.
        if (elapsedMs <= ROTATION_REUSE_GRACE_MS) {
          return { status: "grace_rejected" };
        }

        // Revoke only the compromised token family and commit before throwing 401.
        await tx.refreshToken.updateMany({
          where: {
            familyId: storedToken.familyId,
            revokedAt: null,
          },
          data: {
            revokedAt: now,
          },
        });

        return { status: "reused_revoked" };
      }

      // Generate replacement refresh token in the same session family.
      const newRefreshToken = generateRefreshToken();
      const newTokenHash = hashRefreshToken(newRefreshToken);

      const expiresAt = new Date(
        Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000
      );

      const replacement = await tx.refreshToken.create({
        data: {
          userId: storedToken.userId,
          familyId: storedToken.familyId,
          tokenHash: newTokenHash,
          expiresAt,
        },
        select: {
          id: true,
        },
      });

      // Atomically claim the old token; if a concurrent request beat us,
      // throw so Prisma rolls back the newly created replacement token.
      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: storedToken.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          revokedAt: now,
          replacedByTokenId: replacement.id,
        },
      });

      if (revoked.count !== 1) {
        throw createAuthError();
      }

      const accessToken = generateAccessToken(storedToken.user);

      return {
        status: "rotated",
        accessToken,
        refreshToken: newRefreshToken,
        user: storedToken.user,
      };
    });
  } catch (error) {
    // Map PostgreSQL serialization / write-conflict failures to the standard 401 contract.
    if (error?.code === "P2034") {
      throw createAuthError();
    }
    throw error;
  }

  if (outcome.status !== "rotated") {
    throw createAuthError();
  }

  return {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    user: outcome.user,
  };
}

// Logout and revoke only the current device's session family
async function logoutUser(refreshToken) {
  if (!refreshToken || typeof refreshToken !== "string") {
    return;
  }

  const tokenHash = hashRefreshToken(refreshToken);

  const existing = await prisma.refreshToken.findUnique({
    where: {
      tokenHash,
    },
    select: {
      familyId: true,
    },
  });

  if (!existing) {
    return;
  }

  await prisma.refreshToken.updateMany({
    where: {
      familyId: existing.familyId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}

// Get the currently authenticated user
async function getCurrentUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      createdAt: true,
    },
  });

  if (!user) {
    const error = new Error("User not found.");
    error.statusCode = 404;
    error.code = "user_not_found";
    throw error;
  }

  return user;
}

module.exports = {
  ROTATION_REUSE_GRACE_MS,
  registerUser,
  loginUser,
  createUserSession,
  refreshUserSession,
  logoutUser,
  getCurrentUser,
};
