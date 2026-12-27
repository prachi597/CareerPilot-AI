
const { env } = require("../../config/env");

const {
  registerUser,
  loginUser,
  createUserSession,
  refreshUserSession,
  logoutUser,
  getCurrentUser,
} = require("./auth.service");

const {
  validateRegisterInput,
  validateLoginInput,
} = require("./auth.validation");

// Register a new student
async function register(req, res, next) {
  try {
    const validation = validateRegisterInput(req.body);

    if (validation.error) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const user = await registerUser(validation.value);

    return res.status(201).json({
      message: "Account created successfully.",
      user,
    });
  } catch (error) {
    next(error);
  }
}

// Login an existing student
async function login(req, res, next) {
  try {
    const validation = validateLoginInput(req.body);

    if (validation.error) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const user = await loginUser(validation.value);

    const { accessToken, refreshToken } =
      await createUserSession(user);

    res.cookie("careerpilot_refresh", refreshToken, {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: "lax",
      path: "/auth",
      maxAge: env.refreshTokenDays * 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      message: "Login successful.",
      accessToken,
      user,
    });
  } catch (error) {
    next(error);
  }
}

// Refresh an existing session
async function refresh(req, res, next) {
  try {
    const refreshToken = req.cookies?.careerpilot_refresh;

    const session = await refreshUserSession(refreshToken);

    res.cookie("careerpilot_refresh", session.refreshToken, {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: "lax",
      path: "/auth",
      maxAge: env.refreshTokenDays * 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      message: "Session refreshed successfully.",
      accessToken: session.accessToken,
      user: session.user,
    });
  } catch (error) {
    next(error);
  }
}

// Logout the current session
async function logout(req, res, next) {
  try {
    const refreshToken = req.cookies?.careerpilot_refresh;

    await logoutUser(refreshToken);

    res.clearCookie("careerpilot_refresh", {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: "lax",
      path: "/auth",
    });

    return res.status(200).json({
      message: "Logged out successfully.",
    });
  } catch (error) {
    next(error);
  }
}

// Get the currently authenticated user's profile
async function me(req, res, next) {
  try {
    const user = await getCurrentUser(req.user.id);

    return res.status(200).json({
      user,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
};
