const { prisma } = require("../../lib/prisma");
const { env } = require("../../config/env");
const { validateAiAnalysisResponse } = require("./resumeAnalysis.validation");

const AI_ANALYSIS_TIMEOUT_MS = 60_000;
const MAX_TARGET_ROLE_LENGTH = 100;

const AI_ERROR_MAP = {
  invalid_resume_input: {
    statusCode: 400,
    code: "invalid_resume_input",
    message: "Resume text or target role is invalid.",
  },
  ai_rate_limited: {
    statusCode: 429,
    code: "ai_rate_limited",
    message: "AI analysis rate limit exceeded. Please try again later.",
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

const ANALYSIS_HISTORY_SELECT = {
  id: true,
  documentId: true,
  targetRole: true,
  overallScore: true,
  summary: true,
  modelName: true,
  createdAt: true,
  document: {
    select: {
      id: true,
      originalFilename: true,
    },
  },
};

const ANALYSIS_DETAIL_SELECT = {
  id: true,
  documentId: true,
  targetRole: true,
  overallScore: true,
  summary: true,
  strengths: true,
  weaknesses: true,
  suggestions: true,
  extractedProfile: true,
  modelName: true,
  createdAt: true,
  document: {
    select: {
      id: true,
      originalFilename: true,
    },
  },
};

function createHttpError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function buildAiAnalyzeUrl() {
  const baseUrl = env.aiServiceUrl.replace(/\/+$/, "");
  return `${baseUrl}/resumes/analyze`;
}

function formatCreatedAt(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function formatAnalysisSummary(row) {
  return {
    id: row.id,
    documentId: row.documentId,
    targetRole: row.targetRole,
    overallScore: Number(row.overallScore),
    summary: row.summary,
    modelName: row.modelName,
    createdAt: formatCreatedAt(row.createdAt),
    document: row.document
      ? {
          id: row.document.id,
          originalFilename: row.document.originalFilename,
        }
      : null,
  };
}

function formatAnalysisDetail(row) {
  return {
    id: row.id,
    documentId: row.documentId,
    targetRole: row.targetRole,
    overallScore: Number(row.overallScore),
    summary: row.summary,
    strengths: row.strengths,
    weaknesses: row.weaknesses,
    suggestions: row.suggestions,
    extractedProfile: row.extractedProfile,
    modelName: row.modelName,
    createdAt: formatCreatedAt(row.createdAt),
    document: row.document
      ? {
          id: row.document.id,
          originalFilename: row.document.originalFilename,
        }
      : null,
  };
}

async function resolveTargetRole(userId, requestOptions) {
  if (requestOptions?.hasTargetRole) {
    return requestOptions.targetRole;
  }

  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { targetRole: true },
  });

  if (typeof profile?.targetRole !== "string") {
    return null;
  }

  const trimmed = profile.targetRole.trim();
  if (!trimmed || trimmed.length > MAX_TARGET_ROLE_LENGTH) {
    return null;
  }

  return trimmed;
}

async function callAiAnalyzeResume(resumeText, targetRole) {
  let response;
  try {
    response = await fetch(buildAiAnalyzeUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-AI-Service-Secret": env.aiServiceSecret,
      },
      body: JSON.stringify({
        resume_text: resumeText,
        target_role: targetRole,
      }),
      signal: AbortSignal.timeout(AI_ANALYSIS_TIMEOUT_MS),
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

  const validation = validateAiAnalysisResponse(payload);
  if (validation.error) {
    throw createHttpError(
      502,
      "ai_invalid_response",
      "AI service returned an invalid response."
    );
  }

  return validation.value;
}

// Analyze an owned, extracted resume via FastAPI and save a new ResumeAnalysis record.
async function analyzeResume(userId, documentId, requestOptions) {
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
      "Please extract text from this resume before running analysis."
    );
  }

  const targetRole = await resolveTargetRole(userId, requestOptions);
  const analysis = await callAiAnalyzeResume(document.extractedText, targetRole);

  try {
    const created = await prisma.resumeAnalysis.create({
      data: {
        userId,
        documentId,
        targetRole,
        overallScore: analysis.overallScore,
        summary: analysis.summary,
        strengths: analysis.strengths,
        weaknesses: analysis.weaknesses,
        suggestions: analysis.suggestions,
        extractedProfile: analysis.extractedProfile,
        modelName: analysis.modelName,
      },
      select: ANALYSIS_DETAIL_SELECT,
    });

    return formatAnalysisDetail(created);
  } catch (error) {
    if (error.code === "P2003") {
      throw createHttpError(404, "document_not_found", "Resume not found.");
    }
    throw error;
  }
}

// List the authenticated user's resume analysis history, newest first.
async function getAnalyses(userId) {
  const rows = await prisma.resumeAnalysis.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: ANALYSIS_HISTORY_SELECT,
  });

  return rows.map(formatAnalysisSummary);
}

// Retrieve one resume analysis owned by the authenticated user.
async function getAnalysisById(userId, analysisId) {
  const row = await prisma.resumeAnalysis.findFirst({
    where: {
      id: analysisId,
      userId,
    },
    select: ANALYSIS_DETAIL_SELECT,
  });

  if (!row) {
    throw createHttpError(
      404,
      "analysis_not_found",
      "Resume analysis not found."
    );
  }

  return formatAnalysisDetail(row);
}

module.exports = {
  analyzeResume,
  getAnalyses,
  getAnalysisById,
};
