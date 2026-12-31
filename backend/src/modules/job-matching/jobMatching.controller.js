const {
  createJobMatch,
  getMatchResults,
  getMatchResultById,
} = require("./jobMatching.service");

const { validateMatchRequestBody } = require("./jobMatching.validation");
const { isValidUuid } = require("../documents/documents.validation");

function respondInvalidId(res, code, message) {
  return res.status(400).json({
    error: {
      code,
      message,
    },
  });
}

// Match an owned, ready resume against a pasted job description.
async function createJobMatchController(req, res, next) {
  try {
    const validation = validateMatchRequestBody(req.body);
    if (validation.error) {
      return res.status(validation.statusCode).json({
        error: validation.error,
      });
    }

    const match = await createJobMatch(req.user.id, validation.value);

    return res.status(201).json({
      message: "Job match completed successfully.",
      match,
    });
  } catch (error) {
    next(error);
  }
}

// List the authenticated user's job match history, newest first.
async function getJobMatchesController(req, res, next) {
  try {
    const matches = await getMatchResults(req.user.id);

    return res.status(200).json({
      matches,
    });
  } catch (error) {
    next(error);
  }
}

// Retrieve one saved job match owned by the authenticated user.
async function getJobMatchByIdController(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidUuid(id)) {
      return respondInvalidId(
        res,
        "invalid_match_id",
        "Match ID must be a valid UUID."
      );
    }

    const match = await getMatchResultById(req.user.id, id);

    return res.status(200).json({
      match,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createJobMatchController,
  getJobMatchesController,
  getJobMatchByIdController,
};
