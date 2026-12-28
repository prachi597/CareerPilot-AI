const {
  getUserProfile,
  upsertUserProfile,
} = require("./profile.service");

const { validateProfileInput } = require("./profile.validation");

// Get the currently authenticated user's profile
async function getProfile(req, res, next) {
  try {
    const result = await getUserProfile(req.user.id);

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

// Create or update the currently authenticated user's profile
async function updateProfile(req, res, next) {
  try {
    const validation = validateProfileInput(req.body);

    if (validation.error) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const profile = await upsertUserProfile(req.user.id, validation.value);

    return res.status(200).json({
      message: "Profile saved successfully.",
      profile,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getProfile,
  updateProfile,
};
