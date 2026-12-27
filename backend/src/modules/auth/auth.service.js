
const bcrypt = require("bcryptjs");
const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");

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

  const passwordHash = await bcrypt.hash(password, 12);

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

  if (
    !user ||
    !(await bcrypt.compare(password, user.passwordHash))
  ) {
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

  const expiresAt = new Date(
    Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000
  );

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  return {
    accessToken,
    refreshToken,
  };
}

// Rotate an existing refresh token
async function refreshUserSession(refreshToken) {
  if (!refreshToken || typeof refreshToken !== "string") {
    throw createAuthError();
  }

  const oldTokenHash = hashRefreshToken(refreshToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const storedToken = await tx.refreshToken.findFirst({
      where: {
        tokenHash: oldTokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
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

    if (!storedToken) {
      throw createAuthError();
    }

    // Revoke the old refresh token
    const revoked = await tx.refreshToken.updateMany({
      where: {
        id: storedToken.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        revokedAt: now,
      },
    });

    if (revoked.count !== 1) {
      throw createAuthError();
    }

    // Generate replacement refresh token
    const newRefreshToken = generateRefreshToken();
    const newTokenHash = hashRefreshToken(newRefreshToken);

    const expiresAt = new Date(
      Date.now() + env.refreshTokenDays * 24 * 60 * 60 * 1000
    );

    await tx.refreshToken.create({
      data: {
        userId: storedToken.userId,
        tokenHash: newTokenHash,
        expiresAt,
      },
    });

    // Generate replacement access token
    const accessToken = generateAccessToken(storedToken.user);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: storedToken.user,
    };
  });
}

// Logout and revoke the current session
async function logoutUser(refreshToken) {
  if (!refreshToken || typeof refreshToken !== "string") {
    return;
  }

  const tokenHash = hashRefreshToken(refreshToken);

  await prisma.refreshToken.updateMany({
    where: {
      tokenHash,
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
  registerUser,
  loginUser,
  createUserSession,
  refreshUserSession,
  logoutUser,
  getCurrentUser,
};
