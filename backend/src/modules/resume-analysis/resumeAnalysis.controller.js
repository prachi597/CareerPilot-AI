const {
  analyzeResume,
  getAnalyses,
  getAnalysisById,
} = require("./resumeAnalysis.service");

const { validateAnalyzeRequestBody } = require("./resumeAnalysis.validation");
const { isValidUuid } = require("../documents/documents.validation");

function respondInvalidId(res, code, message) {
  return res.status(400).json({
    error: {
      code,
      message,
    },
  });
}

// Analyze an owned, extracted resume and save a new analysis record.
async function analyzeResumeController(req, res, next) {
  try {
    const { documentId } = req.params;

    if (!isValidUuid(documentId)) {
      return respondInvalidId(
        res,
        "invalid_document_id",
        "Document ID must be a valid UUID."
      );
    }

    const validation = validateAnalyzeRequestBody(req.body);
    if (validation.error) {
      return res.status(validation.statusCode).json({
        error: validation.error,
      });
    }

    const analysis = await analyzeResume(
      req.user.id,
      documentId,
      validation.value
    );

    return res.status(201).json({
      message: "Resume analyzed successfully.",
      analysis,
    });
  } catch (error) {
    next(error);
  }
}

// List the authenticated user's resume analysis history, newest first.
async function getAnalysesController(req, res, next) {
  try {
    const analyses = await getAnalyses(req.user.id);

    return res.status(200).json({
      analyses,
    });
  } catch (error) {
    next(error);
  }
}

// Retrieve one resume analysis owned by the authenticated user.
async function getAnalysisByIdController(req, res, next) {
  try {
    const { id } = req.params;

    if (!isValidUuid(id)) {
      return respondInvalidId(
        res,
        "invalid_analysis_id",
        "Analysis ID must be a valid UUID."
      );
    }

    const analysis = await getAnalysisById(req.user.id, id);

    return res.status(200).json({
      analysis,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  analyzeResumeController,
  getAnalysesController,
  getAnalysisByIdController,
};
