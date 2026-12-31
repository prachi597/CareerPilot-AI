const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");
const { validateAiMatchResponse } = require("./jobMatching.validation");

const AI_MATCH_TIMEOUT_MS = 60_000;
const DEFAULT_JOB_TITLE = "Target Role";

const AI_ERROR_MAP = {
  invalid_match_input: {
    statusCode: 400,
    code: "invalid_match_input",
    message: "Resume text, job description, role, or company is invalid.",
  },
  ai_rate_limited: {
    statusCode: 429,
    code: "ai_rate_limited",
    message: "AI job matching rate limit exceeded. Please try again later.",
  },
  llm_not_configured: {
    statusCode: 503,
    code: "llm_not_configured",
    message: "AI service is not properly configured.",
  },
  llm_auth_error: {
    statusCode: 502,
    code: "llm_auth_error",
    message: "AI service authentication failed.",
  },
  ai_service_timeout: {
    statusCode: 504,
    code: "ai_service_timeout",
    message: "AI service request timed out. Please try again.",
  },
  ai_service_unavailable: {
    statusCode: 502,
    code: "ai_service_unavailable",
    message: "AI service is currently unavailable.",
  },
  ai_invalid_response: {
    statusCode: 502,
    code: "ai_invalid_response",
    message: "AI service returned an invalid response.",
  },
};

const MATCH_HISTORY_SELECT = {
  id: true,
  documentId: true,
  jobDescriptionId: true,
  compatibilityScore: true,
  explanation: true,
  modelName: true,
  createdAt: true,
  document: {
    select: {
      id: true,
      originalFilename: true,
    },
  },
  jobDescription: {
    select: {
      id: true,
      title: true,
      company: true,
    },
  },
};

const MATCH_DETAIL_SELECT = {
  id: true,
  documentId: true,
  jobDescriptionId: true,
  compatibilityScore: true,
  matchedSkills: true,
  missingSkills: true,
  relevantExperience: true,
  qualificationMatch: true,
  strengths: true,
  areasToImprove: true,
  recommendations: true,
  explanation: true,
  modelName: true,
  createdAt: true,
  document: {
    select: {
      id: true,
      originalFilename: true,
    },
  },
  jobDescription: {
    select: {
      id: true,
      title: true,
      company: true,
      rawText: true,
    },
  },
};

function createHttpError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function buildAiMatchUrl() {
  const baseUrl = env.aiServiceUrl.replace(/\/+$/, "");
  return `${baseUrl}/jobs/match`;
}

function formatCreatedAt(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function formatMatchSummary(row) {
  return {
    id: row.id,
    documentId: row.documentId,
    jobDescriptionId: row.jobDescriptionId,
    compatibilityScore: Number(row.compatibilityScore),
    explanation: row.explanation,
    modelName: row.modelName,
    createdAt: formatCreatedAt(row.createdAt),
    document: row.document
      ? {
          id: row.document.id,
          originalFilename: row.document.originalFilename,
        }
      : null,
    jobDescription: row.jobDescription
      ? {
          id: row.jobDescription.id,
          title: row.jobDescription.title,
          company: row.jobDescription.company,
        }
      : null,
  };
}

function formatMatchDetail(row) {
  return {
    id: row.id,
    documentId: row.documentId,
    jobDescriptionId: row.jobDescriptionId,
    compatibilityScore: Number(row.compatibilityScore),
    matchedSkills: row.matchedSkills,
    missingSkills: row.missingSkills,
    relevantExperience: row.relevantExperience ?? null,
    qualificationMatch: row.qualificationMatch ?? null,
    strengths: row.strengths ?? [],
    areasToImprove: row.areasToImprove ?? [],
    recommendations: row.recommendations ?? [],
    explanation: row.explanation,
    modelName: row.modelName,
    createdAt: formatCreatedAt(row.createdAt),
    document: row.document
      ? {
          id: row.document.id,
          originalFilename: row.document.originalFilename,
        }
      : null,
    jobDescription: row.jobDescription
      ? {
          id: row.jobDescription.id,
          title: row.jobDescription.title,
          company: row.jobDescription.company,
          rawText: row.jobDescription.rawText,
        }
      : null,
  };
}

async function callAiMatchResume({
  resumeText,
  jobDescription,
  targetRole,
  company,
}) {
  let response;
  try {
    response = await fetch(buildAiMatchUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-AI-Service-Secret": env.aiServiceSecret,
      },
      body: JSON.stringify({
        resume_text: resumeText,
        job_description: jobDescription,
        target_role: targetRole,
        company,
      }),
      signal: AbortSignal.timeout(AI_MATCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw createHttpError(
        504,
        "ai_service_timeout",
        "AI service request timed out. Please try again."
      );
    }
    throw createHttpError(
      502,
      "ai_service_unavailable",
      "AI service is currently unavailable."
    );
  }

  if (!response.ok) {
    let errorPayload = null;
    try {
      errorPayload = await response.json();
    } catch {
      errorPayload = null;
    }

    const errorCode = errorPayload?.error?.code;
    const mapped =
      typeof errorCode === "string" &&
      Object.prototype.hasOwnProperty.call(AI_ERROR_MAP, errorCode)
        ? AI_ERROR_MAP[errorCode]
        : null;

    if (mapped) {
      throw createHttpError(mapped.statusCode, mapped.code, mapped.message);
    }

    throw createHttpError(
      502,
      "ai_invalid_response",
      "AI service returned an invalid response."
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw createHttpError(
      502,
      "ai_invalid_response",
      "AI service returned an invalid response."
    );
  }

  const validation = validateAiMatchResponse(payload);
  if (validation.error) {
    throw createHttpError(
      502,
      "ai_invalid_response",
      "AI service returned an invalid response."
    );
  }

  return validation.value;
}

// Match an owned, ready resume against a pasted job description and persist
// both JobDescription and MatchResult atomically.
async function createJobMatch(userId, requestData) {
  const { documentId, jobDescription, targetRole, company } = requestData;

  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      userId,
      kind: "resume",
    },
    select: {
      id: true,
      status: true,
      extractedText: true,
    },
  });

  if (!document) {
    throw createHttpError(404, "document_not_found", "Resume not found.");
  }

  if (
    document.status !== "ready" ||
    typeof document.extractedText !== "string" ||
    !document.extractedText.trim()
  ) {
    throw createHttpError(
      409,
      "document_not_ready",
      "Please extract text from this resume before matching a job description."
    );
  }

  const aiResult = await callAiMatchResume({
    resumeText: document.extractedText,
    jobDescription,
    targetRole,
    company,
  });

  try {
    const created = await prisma.$transaction(async (tx) => {
      const savedJob = await tx.jobDescription.create({
        data: {
          userId,
          title: targetRole || DEFAULT_JOB_TITLE,
          company,
          rawText: jobDescription,
          documentId: null,
        },
        select: {
          id: true,
        },
      });

      return tx.matchResult.create({
        data: {
          userId,
          documentId,
          jobDescriptionId: savedJob.id,
          compatibilityScore: aiResult.compatibilityScore,
          matchedSkills: aiResult.matchedSkills,
          missingSkills: aiResult.missingSkills,
          relevantExperience: aiResult.relevantExperience,
          qualificationMatch: aiResult.qualificationMatch,
          strengths: aiResult.strengths,
          areasToImprove: aiResult.areasToImprove,
          recommendations: aiResult.recommendations,
          explanation: aiResult.explanation,
          modelName: aiResult.modelName,
        },
        select: MATCH_DETAIL_SELECT,
      });
    });

    return formatMatchDetail(created);
  } catch (error) {
    if (error.code === "P2003") {
      throw createHttpError(404, "document_not_found", "Resume not found.");
    }
    throw error;
  }
}

// List the authenticated user's saved job match history, newest first.
async function getMatchResults(userId) {
  const rows = await prisma.matchResult.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: MATCH_HISTORY_SELECT,
  });

  return rows.map(formatMatchSummary);
}

// Retrieve one saved job match owned by the authenticated user.
async function getMatchResultById(userId, matchId) {
  const row = await prisma.matchResult.findFirst({
    where: {
      id: matchId,
      userId,
    },
    select: MATCH_DETAIL_SELECT,
  });

  if (!row) {
    throw createHttpError(
      404,
      "match_not_found",
      "Job match result not found."
    );
  }

  return formatMatchDetail(row);
}

module.exports = {
  createJobMatch,
  getMatchResults,
  getMatchResultById,
};
