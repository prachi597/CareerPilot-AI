const express = require("express");

const { getProfile, updateProfile } = require("./profile.controller");
const { authenticate } = require("../../middleware/authenticate");

const router = express.Router();

// Protected profile routes
router.get("/profile", authenticate, getProfile);
router.put("/profile", authenticate, updateProfile);

module.exports = router;
