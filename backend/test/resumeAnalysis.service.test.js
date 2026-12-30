const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { prisma } = require("../src/lib/prisma");
const { env } = require("../src/config/env");
const {
  analyzeResume,
  getAnalyses,
  getAnalysisById,
} = require("../src/modules/resume-analysis/resumeAnalysis.service");

const SAMPLE_RESUME_TEXT = "Alex Student\nB.Tech CS\nSkills: Node.js, PostgreSQL";

function makeValidAiPayload(overrides = {}) {
  return {
    overall_score: 84,
    summary: "Strong backend foundation with relevant projects.",
    strengths: ["Hands-on Node.js and PostgreSQL experience"],
    weaknesses: ["Missing measurable impact metrics"],
    suggestions: [
      {
        area: "Impact",
        priority: "high",
        action: "Quantify latency or test coverage outcomes.",
      },
    ],
    extracted_profile: {
      skills: ["Node.js", "PostgreSQL"],
      education: ["B.Tech CS"],
      experience_years: 1.5,
      projects: ["CareerPilot AI"],
    },
    model_name: "openai/gpt-oss-120b",
    ...overrides,
  };
}

function makeReadyDocument(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    status: "ready",
    extractedText: SAMPLE_RESUME_TEXT,
    ...overrides,
  };
}

function makeCreatedAnalysisRow({
  id = crypto.randomUUID(),
  documentId = crypto.randomUUID(),
  targetRole = "Backend Developer",
  createdAt = new Date("2026-12-28T12:00:00.000Z"),
  overallScore = { toString: () => "84.00", valueOf: () => 84 },
  includeDetail = true,
} = {}) {
  const base = {
    id,
    documentId,
    targetRole,
    overallScore,
    summary: "Strong backend foundation with relevant projects.",
    modelName: "openai/gpt-oss-120b",
    createdAt,
    document: {
      id: documentId,
      originalFilename: "resume.pdf",
    },
  };

  if (!includeDetail) {
    return base;
  }

  return {
    ...base,
    strengths: ["Hands-on Node.js and PostgreSQL experience"],
    weaknesses: ["Missing measurable impact metrics"],
    suggestions: [
      {
        area: "Impact",
        priority: "high",
        action: "Quantify latency or test coverage outcomes.",
      },
    ],
    extractedProfile: {
      skills: ["Node.js", "PostgreSQL"],
      education: ["B.Tech CS"],
      experienceYears: 1.5,
      projects: ["CareerPilot AI"],
    },
  };
}

function installMocks(t, overrides = {}) {
  const origDocFindFirst = prisma.document.findFirst;
  const origProfileFindUnique = prisma.profile.findUnique;
  const origAnalysisCreate = prisma.resumeAnalysis.create;
  const origAnalysisFindMany = prisma.resumeAnalysis.findMany;
  const origAnalysisFindFirst = prisma.resumeAnalysis.findFirst;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst =
    overrides.documentFindFirst ??
    (async () => {
      throw new Error("Unexpected prisma.document.findFirst call");
    });
  prisma.profile.findUnique =
    overrides.profileFindUnique ??
    (async () => {
      throw new Error("Unexpected prisma.profile.findUnique call");
    });
  prisma.resumeAnalysis.create =
    overrides.analysisCreate ??
    (async () => {
      throw new Error("Unexpected prisma.resumeAnalysis.create call");
    });
  prisma.resumeAnalysis.findMany =
    overrides.analysisFindMany ??
    (async () => {
      throw new Error("Unexpected prisma.resumeAnalysis.findMany call");
    });
  prisma.resumeAnalysis.findFirst =
    overrides.analysisFindFirst ??
    (async () => {
      throw new Error("Unexpected prisma.resumeAnalysis.findFirst call");
    });
  globalThis.fetch =
    overrides.fetch ??
    (async () => {
      throw new Error("Unexpected global.fetch call");
    });

  t.after(() => {
    prisma.document.findFirst = origDocFindFirst;
    prisma.profile.findUnique = origProfileFindUnique;
    prisma.resumeAnalysis.create = origAnalysisCreate;
    prisma.resumeAnalysis.findMany = origAnalysisFindMany;
    prisma.resumeAnalysis.findFirst = origAnalysisFindFirst;
    globalThis.fetch = origFetch;
  });
}

// A. analyzeResume() tests
test("analyzeResume succeeds with explicit targetRole, sends expected FastAPI request, and formats output", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const analysisId = crypto.randomUUID();
  const createdAt = new Date("2026-12-28T12:00:00.000Z");

  let capturedDocArgs = null;
  let profileLookedUp = false;
  let capturedFetch = null;
  let capturedCreateArgs = null;

  installMocks(t, {
    async documentFindFirst(args) {
      capturedDocArgs = args;
      return makeReadyDocument({ id: docId });
    },
    async profileFindUnique() {
      profileLookedUp = true;
      return { targetRole: "Should Not Be Used" };
    },
    async fetch(url, options) {
      capturedFetch = { url, options };
      return new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    async analysisCreate(args) {
      capturedCreateArgs = args;
      return makeCreatedAnalysisRow({
        id: analysisId,
        documentId: docId,
        targetRole: "Backend Developer",
        createdAt,
      });
    },
  });

  const result = await analyzeResume(userId, docId, {
    hasTargetRole: true,
    targetRole: "Backend Developer",
  });

  assert.deepEqual(capturedDocArgs, {
    where: { id: docId, userId, kind: "resume" },
    select: { id: true, status: true, extractedText: true },
  });
  assert.equal(profileLookedUp, false);

  assert.equal(
    capturedFetch.url,
    `${env.aiServiceUrl.replace(/\/+$/, "")}/resumes/analyze`
  );
  assert.equal(capturedFetch.url.includes("//resumes"), false);
  assert.equal(capturedFetch.options.method, "POST");
  assert.equal(capturedFetch.options.headers["Content-Type"], "application/json");
  assert.equal(
    capturedFetch.options.headers["X-AI-Service-Secret"],
    env.aiServiceSecret
  );
  assert.deepEqual(JSON.parse(capturedFetch.options.body), {
    resume_text: SAMPLE_RESUME_TEXT,
    target_role: "Backend Developer",
  });
  assert.ok(capturedFetch.options.signal);

  assert.equal(capturedCreateArgs.data.userId, userId);
  assert.equal(capturedCreateArgs.data.documentId, docId);
  assert.equal(capturedCreateArgs.data.targetRole, "Backend Developer");
  assert.equal(capturedCreateArgs.data.overallScore, 84);
  assert.equal(capturedCreateArgs.data.modelName, "openai/gpt-oss-120b");

  assert.equal(result.id, analysisId);
  assert.equal(result.documentId, docId);
  assert.equal(result.overallScore, 84);
  assert.equal(typeof result.overallScore, "number");
  assert.equal(result.createdAt, createdAt.toISOString());
  assert.equal("userId" in result, false);
  assert.equal("extractedText" in result, false);
  assert.equal("storageKey" in result, false);
  assert.equal("overall_score" in result, false);
});

test("analyzeResume returns 404 when document is missing or owned by another user", async (t) => {
  installMocks(t, {
    async documentFindFirst() {
      return null;
    },
  });

  await assert.rejects(
    () =>
      analyzeResume(crypto.randomUUID(), crypto.randomUUID(), {
        hasTargetRole: false,
        targetRole: null,
      }),
    (err) => err.statusCode === 404 && err.code === "document_not_found"
  );
});

test("analyzeResume returns 409 when document status is not ready or text is blank", async (t) => {
  let currentDoc = null;
  installMocks(t, {
    async documentFindFirst() {
      return currentDoc;
    },
  });

  for (const doc of [
    makeReadyDocument({ status: "uploaded" }),
    makeReadyDocument({ status: "processing" }),
    makeReadyDocument({ status: "failed" }),
    makeReadyDocument({ status: "ready", extractedText: null }),
    makeReadyDocument({ status: "ready", extractedText: "   \n\t " }),
  ]) {
    currentDoc = doc;
    await assert.rejects(
      () =>
        analyzeResume(crypto.randomUUID(), doc.id, {
          hasTargetRole: false,
          targetRole: null,
        }),
      (err) => err.statusCode === 409 && err.code === "document_not_ready"
    );
  }
});

test("analyzeResume respects explicit targetRole null without querying Profile", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  let profileCalled = false;
  let sentBody = null;

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async profileFindUnique() {
      profileCalled = true;
      return { targetRole: "Ignored Profile Role" };
    },
    async fetch(url, options) {
      sentBody = JSON.parse(options.body);
      return new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    async analysisCreate(args) {
      assert.equal(args.data.targetRole, null);
      return makeCreatedAnalysisRow({ documentId: docId, targetRole: null });
    },
  });

  const result = await analyzeResume(userId, docId, {
    hasTargetRole: true,
    targetRole: null,
  });

  assert.equal(profileCalled, false);
  assert.equal(sentBody.target_role, null);
  assert.equal(result.targetRole, null);
});

test("analyzeResume uses trimmed Profile targetRole and falls back to null for empty or >100 char values", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();

  let currentProfileRole = null;
  let currentExpected = null;
  let profileArgs = null;
  let sentRole = "unset";

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async profileFindUnique(args) {
      profileArgs = args;
      return currentProfileRole === null ? null : { targetRole: currentProfileRole };
    },
    async fetch(url, options) {
      sentRole = JSON.parse(options.body).target_role;
      return new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    async analysisCreate(args) {
      assert.equal(args.data.targetRole, currentExpected);
      return makeCreatedAnalysisRow({
        documentId: docId,
        targetRole: currentExpected,
      });
    },
  });

  const cases = [
    { profileRole: "  Full Stack Engineer  ", expected: "Full Stack Engineer" },
    { profileRole: "   ", expected: null },
    { profileRole: "r".repeat(101), expected: null },
    { profileRole: null, expected: null },
  ];

  for (const { profileRole, expected } of cases) {
    currentProfileRole = profileRole;
    currentExpected = expected;
    profileArgs = null;
    sentRole = "unset";

    await analyzeResume(userId, docId, {
      hasTargetRole: false,
      targetRole: null,
    });

    assert.deepEqual(profileArgs, {
      where: { userId },
      select: { targetRole: true },
    });
    assert.equal(sentRole, expected);
  }
});

test("analyzeResume maps allowlisted FastAPI error codes without exposing raw messages", async (t) => {
  const docId = crypto.randomUUID();
  let currentCode = "";
  let currentStatus = 500;
  let currentRawDetail = "";

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async fetch() {
      return new Response(
        JSON.stringify({
          error: { code: currentCode, message: currentRawDetail },
        }),
        { status: currentStatus, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  const cases = [
    { code: "invalid_resume_input", status: 400 },
    { code: "ai_rate_limited", status: 429 },
    { code: "llm_not_configured", status: 503 },
    { code: "llm_auth_error", status: 502 },
    { code: "ai_service_timeout", status: 504 },
    { code: "ai_service_unavailable", status: 502 },
    { code: "ai_invalid_response", status: 502 },
  ];

  for (const { code, status } of cases) {
    currentCode = code;
    currentStatus = status;
    currentRawDetail = `raw-secret-detail-${code}`;

    await assert.rejects(
      () =>
        analyzeResume(crypto.randomUUID(), docId, {
          hasTargetRole: true,
          targetRole: null,
        }),
      (err) =>
        err.statusCode === status &&
        err.code === code &&
        !err.message.includes(currentRawDetail)
    );
  }
});

test("analyzeResume maps unknown error codes and malformed error JSON to safe 502", async (t) => {
  const docId = crypto.randomUUID();
  let currentFactory = null;

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async fetch() {
      return currentFactory();
    },
  });

  for (const responseFactory of [
    () =>
      new Response(
        JSON.stringify({
          error: { code: "unknown_provider_error", message: "raw-leak" },
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      ),
    () => new Response("not-json-error-body", { status: 500 }),
    () =>
      new Response(
        JSON.stringify({ error: { code: "toString", message: "proto-leak" } }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      ),
  ]) {
    currentFactory = responseFactory;

    await assert.rejects(
      () =>
        analyzeResume(crypto.randomUUID(), docId, {
          hasTargetRole: true,
          targetRole: null,
        }),
      (err) =>
        err.statusCode === 502 &&
        err.code === "ai_invalid_response" &&
        !err.message.includes("raw-leak") &&
        !err.message.includes("proto-leak")
    );
  }
});

test("analyzeResume maps timeout/abort to 504 and network failures to 502", async (t) => {
  const docId = crypto.randomUUID();
  let currentFetchError = null;

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async fetch() {
      throw currentFetchError;
    },
  });

  for (const errorName of ["TimeoutError", "AbortError"]) {
    const err = new Error("timed out");
    err.name = errorName;
    currentFetchError = err;

    await assert.rejects(
      () =>
        analyzeResume(crypto.randomUUID(), docId, {
          hasTargetRole: true,
          targetRole: null,
        }),
      (err) => err.statusCode === 504 && err.code === "ai_service_timeout"
    );
  }

  currentFetchError = new TypeError("fetch failed");

  await assert.rejects(
    () =>
      analyzeResume(crypto.randomUUID(), docId, {
        hasTargetRole: true,
        targetRole: null,
      }),
    (err) => err.statusCode === 502 && err.code === "ai_service_unavailable"
  );
});

test("analyzeResume rejects malformed or invalid 200 AI payloads without saving", async (t) => {
  const docId = crypto.randomUUID();
  let createCalled = false;
  let currentFactory = null;

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async fetch() {
      return currentFactory();
    },
    async analysisCreate() {
      createCalled = true;
      return makeCreatedAnalysisRow();
    },
  });

  for (const responseFactory of [
    () => new Response("not-json", { status: 200 }),
    () =>
      new Response(JSON.stringify({ ...makeValidAiPayload(), overall_score: 150 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  ]) {
    currentFactory = responseFactory;

    await assert.rejects(
      () =>
        analyzeResume(crypto.randomUUID(), docId, {
          hasTargetRole: true,
          targetRole: null,
        }),
      (err) => err.statusCode === 502 && err.code === "ai_invalid_response"
    );
  }

  assert.equal(createCalled, false);
});

test("analyzeResume maps Prisma P2003 on create to 404 document_not_found", async (t) => {
  const docId = crypto.randomUUID();

  installMocks(t, {
    async documentFindFirst() {
      return makeReadyDocument({ id: docId });
    },
    async fetch() {
      return new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    async analysisCreate() {
      const error = new Error("Foreign key constraint failed");
      error.code = "P2003";
      throw error;
    },
  });

  await assert.rejects(
    () =>
      analyzeResume(crypto.randomUUID(), docId, {
        hasTargetRole: true,
        targetRole: null,
      }),
    (err) => err.statusCode === 404 && err.code === "document_not_found"
  );
});

// B. getAnalyses() tests
test("getAnalyses queries by userId newest first with concise selection and formatted scores", async (t) => {
  const userId = crypto.randomUUID();
  const createdAt = new Date("2026-12-28T10:30:00.000Z");
  let capturedArgs = null;

  installMocks(t, {
    async analysisFindMany(args) {
      capturedArgs = args;
      return [
        makeCreatedAnalysisRow({
          createdAt,
          overallScore: { toString: () => "79.50", valueOf: () => 79.5 },
          includeDetail: false,
        }),
      ];
    },
  });

  const rows = await getAnalyses(userId);

  assert.deepEqual(capturedArgs, {
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      documentId: true,
      targetRole: true,
      overallScore: true,
      summary: true,
      modelName: true,
      createdAt: true,
      document: {
        select: { id: true, originalFilename: true },
      },
    },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].overallScore, 79.5);
  assert.equal(typeof rows[0].overallScore, "number");
  assert.equal(rows[0].createdAt, createdAt.toISOString());
  assert.equal(rows[0].document.originalFilename, "resume.pdf");
  assert.equal("userId" in rows[0], false);
  assert.equal("extractedText" in rows[0], false);
  assert.equal("storageKey" in rows[0], false);
});

test("getAnalyses returns empty array when no analyses exist", async (t) => {
  installMocks(t, {
    async analysisFindMany() {
      return [];
    },
  });

  const rows = await getAnalyses(crypto.randomUUID());
  assert.deepEqual(rows, []);
});

// C. getAnalysisById() tests
test("getAnalysisById queries by analysisId and userId and formats full detail safely", async (t) => {
  const userId = crypto.randomUUID();
  const analysisId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const createdAt = new Date("2026-12-28T11:00:00.000Z");
  let capturedArgs = null;

  installMocks(t, {
    async analysisFindFirst(args) {
      capturedArgs = args;
      return makeCreatedAnalysisRow({
        id: analysisId,
        documentId: docId,
        createdAt,
        overallScore: { toString: () => "91.00", valueOf: () => 91 },
      });
    },
  });

  const detail = await getAnalysisById(userId, analysisId);

  assert.deepEqual(capturedArgs, {
    where: { id: analysisId, userId },
    select: {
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
        select: { id: true, originalFilename: true },
      },
    },
  });
  assert.equal(detail.id, analysisId);
  assert.equal(detail.overallScore, 91);
  assert.equal(typeof detail.overallScore, "number");
  assert.equal(detail.createdAt, createdAt.toISOString());
  assert.deepEqual(detail.document, { id: docId, originalFilename: "resume.pdf" });
  assert.ok(Array.isArray(detail.strengths));
  assert.ok(Array.isArray(detail.weaknesses));
  assert.ok(Array.isArray(detail.suggestions));
  assert.ok(detail.extractedProfile);
  assert.equal("userId" in detail, false);
  assert.equal("extractedText" in detail, false);
  assert.equal("storageKey" in detail, false);
});

test("getAnalysisById returns 404 when analysis is missing or belongs to another user", async (t) => {
  installMocks(t, {
    async analysisFindFirst() {
      return null;
    },
  });

  await assert.rejects(
    () => getAnalysisById(crypto.randomUUID(), crypto.randomUUID()),
    (err) => err.statusCode === 404 && err.code === "analysis_not_found"
  );
});
