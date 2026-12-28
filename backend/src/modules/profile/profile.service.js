const { prisma } = require("../../lib/prisma");

const PROFILE_SELECT = {
  id: true,
  userId: true,
  headline: true,
  phone: true,
  location: true,
  educationLevel: true,
  college: true,
  degree: true,
  graduationYear: true,
  targetRole: true,
  yearsOfExperience: true,
  linkedinUrl: true,
  githubUrl: true,
  bio: true,
  updatedAt: true,
};

function createUserNotFoundError() {
  const error = new Error("User not found.");
  error.statusCode = 404;
  error.code = "user_not_found";
  return error;
}

// Fetch the currently authenticated user and their profile
async function getUserProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      profile: {
        select: PROFILE_SELECT,
      },
    },
  });

  if (!user) {
    throw createUserNotFoundError();
  }

  const { profile, ...safeUser } = user;

  return {
    user: safeUser,
    profile: profile ?? null,
  };
}

// Create or update the currently authenticated user's profile
async function upsertUserProfile(userId, profileData) {
  try {
    return await prisma.profile.upsert({
      where: { userId },
      create: {
        userId,
        ...profileData,
      },
      update: {
        ...profileData,
      },
      select: PROFILE_SELECT,
    });
  } catch (error) {
    if (error.code === "P2003") {
      throw createUserNotFoundError();
    }
    throw error;
  }
}

module.exports = {
  getUserProfile,
  upsertUserProfile,
};
