const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");

const USER_A_ID = crypto.randomUUID();
const USER_B_ID = crypto.randomUUID();
const SAMPLE_RESUME_TEXT =
  "Aarav Student\nB.Tech Computer Science\nSkills: Node.js, Express, PostgreSQL";
const SAMPLE_STORAGE_KEY = `${crypto.randomUUID()}.pdf`;
const ISO_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function createAccessToken(userId, email = "student@example.com") {
  return jwt.sign(
    { sub: userId, email },
    env.jwtAccessSecret,
    {
      algorithm: "HS256",
      expiresIn: "5m",
      issuer: "careerpilot-api",
      audience: "careerpilot-client",
    }
  );
}

function makeDecimal(value) {
  const numeric = Number(value);
  return {
    toString: () => numeric.toFixed(2),
    valueOf: () => numeric,
  };
}

function makeValidAiPayload(overrides = {}) {
  return {
    overall_score: 86,
    summary: "Strong backend engineering resume with clear project ownership.",
    strengths: ["Solid Node.js and PostgreSQL project delivery"],
    weaknesses: ["Could add quantified latency and test coverage metrics"],
    suggestions: [
      {
        area: "Impact",
        priority: "high",
        action: "Quantify API performance improvements and test suite coverage.",
      },
    ],
    extracted_profile: {
      skills: ["Node.js", "Express", "PostgreSQL"],
      education: ["B.Tech Computer Science"],
      experience_years: 1.5,
      projects: ["CareerPilot AI"],
    },
    model_name: "openai/gpt-oss-120b",
    ...overrides,
  };
}

function makeDocumentRecord(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    userId: USER_A_ID,
    kind: "resume",
    originalFilename: "aarav_resume.pdf",
    storageKey: SAMPLE_STORAGE_KEY,
    status: "ready",
    extractedText: SAMPLE_RESUME_TEXT,
    ...overrides,
  };
}

function makeAnalysisRecord({
  id = crypto.randomUUID(),
  userId = USER_A_ID,
  documentId = crypto.randomUUID(),
  targetRole = "Backend Developer",
  overallScore = 82,
  summary = "Previous backend resume analysis.",
  modelName = "openai/gpt-oss-120b",
  createdAt = new Date("2026-12-28T10:00:00.000Z"),
} = {}) {
  return {
    id,
    userId,
    documentId,
    targetRole,
    overallScore: makeDecimal(overallScore),
    summary,
    strengths: ["Clear REST API design"],
    weaknesses: ["Limited production metrics"],
    suggestions: [
      {
        area: "Metrics",
        priority: "medium",
        action: "Include concrete throughput or reliability numbers.",
      },
    ],
    extractedProfile: {
      skills: ["Node.js", "PostgreSQL"],
      education: ["B.Tech Computer Science"],
      experienceYears: 1,
      projects: ["CareerPilot AI"],
    },
    modelName,
    createdAt,
  };
}

function createInMemoryStore({
  documents = [],
  profiles = [],
  analyses = [],
} = {}) {
  const documentMap = new Map(documents.map((doc) => [doc.id, { ...doc }]));
  const profileMap = new Map(
    profiles.map((profile) => [profile.userId, { ...profile }])
  );
  const analysisMap = new Map(
    analyses.map((analysis) => [analysis.id, { ...analysis }])
  );

  function pickFields(record, select, resolveRelation) {
    if (!record) {
      return null;
    }
    if (!select) {
      return { ...record };
    }

    const picked = {};
    for (const [key, spec] of Object.entries(select)) {
      if (!spec) {
        continue;
      }
      if (typeof spec === "object" && spec.select && resolveRelation) {
        const related = resolveRelation(key, record);
        picked[key] = related ? pickFields(related, spec.select) : null;
      } else {
        picked[key] = record[key];
      }
    }
    return picked;
  }

  function resolveDocumentRelation(key, analysisRecord) {
    if (key !== "document") {
      return null;
    }
    return documentMap.get(analysisRecord.documentId) ?? null;
  }

  return {
    documents: documentMap,
    profiles: profileMap,
    analyses: analysisMap,

    async documentFindFirst({ where, select }) {
      for (const doc of documentMap.values()) {
        if (where.id !== undefined && doc.id !== where.id) continue;
        if (where.userId !== undefined && doc.userId !== where.userId) continue;
        if (where.kind !== undefined && doc.kind !== where.kind) continue;
        return pickFields(doc, select);
      }
      return null;
    },

    async profileFindUnique({ where, select }) {
      const profile = profileMap.get(where.userId);
      if (!profile) {
        return null;
      }
      return pickFields(profile, select);
    },

    async resumeAnalysisCreate({ data, select }) {
      const id = crypto.randomUUID();
      const record = {
        id,
        userId: data.userId,
        documentId: data.documentId,
        targetRole: data.targetRole,
        overallScore: makeDecimal(data.overallScore),
        summary: data.summary,
        strengths: structuredClone(data.strengths),
        weaknesses: structuredClone(data.weaknesses),
        suggestions: structuredClone(data.suggestions),
        extractedProfile: structuredClone(data.extractedProfile),
        modelName: data.modelName,
        createdAt: new Date(),
      };
      analysisMap.set(id, record);
      return pickFields(record, select, resolveDocumentRelation);
    },

    async resumeAnalysisFindMany({ where, orderBy, select }) {
      const matches = [];
      for (const record of analysisMap.values()) {
        if (where?.userId !== undefined && record.userId !== where.userId) {
          continue;
        }
        matches.push(record);
      }

      if (orderBy?.createdAt === "desc") {
        matches.sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );
      } else if (orderBy?.createdAt === "asc") {
        matches.sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
        );
      }

      return matches.map((record) =>
        pickFields(record, select, resolveDocumentRelation)
      );
    },

    async resumeAnalysisFindFirst({ where, select }) {
      for (const record of analysisMap.values()) {
        if (where.id !== undefined && record.id !== where.id) continue;
        if (where.userId !== undefined && record.userId !== where.userId) continue;
        return pickFields(record, select, resolveDocumentRelation);
      }
      return null;
    },
  };
}

function installMocks(t, store, fetchImpl) {
  const origDocFindFirst = prisma.document.findFirst;
  const origProfileFindUnique = prisma.profile.findUnique;
  const origAnalysisCreate = prisma.resumeAnalysis.create;
  const origAnalysisFindMany = prisma.resumeAnalysis.findMany;
  const origAnalysisFindFirst = prisma.resumeAnalysis.findFirst;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst = store.documentFindFirst;
  prisma.profile.findUnique = store.profileFindUnique;
  prisma.resumeAnalysis.create = store.resumeAnalysisCreate;
  prisma.resumeAnalysis.findMany = store.resumeAnalysisFindMany;
  prisma.resumeAnalysis.findFirst = store.resumeAnalysisFindFirst;
  globalThis.fetch =
    fetchImpl ??
    (async () => {
      throw new Error("Unexpected real fetch call in test");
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

function assertNoSensitiveLeak(obj, rawText) {
  assert.equal("userId" in obj, false);
  assert.equal("extractedText" in obj, false);
  assert.equal("storageKey" in obj, false);

  const serialized = JSON.stringify(obj);
  assert.equal(serialized.includes(SAMPLE_STORAGE_KEY), false);
  assert.equal(serialized.includes(USER_A_ID), false);
  assert.equal(serialized.includes(USER_B_ID), false);
  if (rawText) {
    assert.equal(serialized.includes(rawText), false);
  }
}

const tokenA = createAccessToken(USER_A_ID, "usera@example.com");
const tokenB = createAccessToken(USER_B_ID, "userb@example.com");

// A. Authentication (does not consume analyzeLimiter quota)
test("POST /resumes/:documentId/analyze without token returns 401", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app).post(
    `/resumes/${crypto.randomUUID()}/analyze`
  );
  assert.equal(res.status, 401);
  assert.equal(res.body?.error?.code, "unauthorized");
});

test("GET /resumes/analyses without token returns 401", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app).get("/resumes/analyses");
  assert.equal(res.status, 401);
  assert.equal(res.body?.error?.code, "unauthorized");
});

test("GET /resumes/analyses/:id without token returns 401", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app).get(
    `/resumes/analyses/${crypto.randomUUID()}`
  );
  assert.equal(res.status, 401);
  assert.equal(res.body?.error?.code, "unauthorized");
});

// E. Malformed JSON (handled globally by express.json before analyzeLimiter)
test("POST /resumes/:documentId/analyze with malformed JSON returns 400 invalid_json", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app)
    .post(`/resumes/${crypto.randomUUID()}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`)
    .set("Content-Type", "application/json")
    .send('{"targetRole":');

  assert.equal(res.status, 400);
  assert.equal(res.body?.error?.code, "invalid_json");
});

// B. POST analysis (9 authenticated POST calls total — within analyzeLimiter limit of 10)
test("POST /resumes/:documentId/analyze rejects invalid document UUID with 400", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app)
    .post("/resumes/not-a-uuid/analyze")
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(res.status, 400);
  assert.equal(res.body?.error?.code, "invalid_document_id");
});

test("POST /resumes/:documentId/analyze rejects unknown fields with 400", async (t) => {
  installMocks(t, createInMemoryStore());
  const res = await request(app)
    .post(`/resumes/${crypto.randomUUID()}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ targetRole: "Backend Developer", userId: USER_B_ID });

  assert.equal(res.status, 400);
  assert.equal(res.body?.error?.code, "validation_error");
});

test("POST /resumes/:documentId/analyze returns 404 for non-owned document", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const store = createInMemoryStore({ documents: [doc] });
  installMocks(t, store);

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenB}`);

  assert.equal(res.status, 404);
  assert.equal(res.body?.error?.code, "document_not_found");
  assert.equal(store.analyses.size, 0);
});

test("POST /resumes/:documentId/analyze returns 409 when document is not ready", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID, status: "uploaded" });
  const store = createInMemoryStore({ documents: [doc] });
  installMocks(t, store);

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(res.status, 409);
  assert.equal(res.body?.error?.code, "document_not_ready");
  assert.equal(store.analyses.size, 0);
});

test("POST /resumes/:documentId/analyze uses Profile targetRole when omitted and returns 201", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const store = createInMemoryStore({
    documents: [doc],
    profiles: [{ userId: USER_A_ID, targetRole: "  Backend Developer  " }],
  });

  let capturedFetch = null;
  installMocks(t, store, async (url, options) => {
    capturedFetch = { url, options };
    return new Response(JSON.stringify(makeValidAiPayload()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(res.status, 201);
  assert.equal(res.body?.message, "Resume analyzed successfully.");
  assert.equal(store.analyses.size, 1);

  assert.equal(
    capturedFetch.url,
    `${env.aiServiceUrl.replace(/\/+$/, "")}/resumes/analyze`
  );
  assert.equal(capturedFetch.options.method, "POST");
  assert.equal(
    capturedFetch.options.headers["X-AI-Service-Secret"],
    env.aiServiceSecret
  );
  assert.deepEqual(JSON.parse(capturedFetch.options.body), {
    resume_text: SAMPLE_RESUME_TEXT,
    target_role: "Backend Developer",
  });

  const analysis = res.body.analysis;
  assert.equal(analysis.documentId, doc.id);
  assert.equal(analysis.targetRole, "Backend Developer");
  assert.equal(analysis.overallScore, 86);
  assert.equal(typeof analysis.overallScore, "number");
  assert.match(analysis.createdAt, ISO_REGEX);
  assert.deepEqual(analysis.document, {
    id: doc.id,
    originalFilename: doc.originalFilename,
  });
  assertNoSensitiveLeak(analysis, SAMPLE_RESUME_TEXT);
});

test("POST /resumes/:documentId/analyze re-analyzes with explicit targetRole and preserves previous record", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const existing = makeAnalysisRecord({
    userId: USER_A_ID,
    documentId: doc.id,
    targetRole: "Backend Developer",
    overallScore: 78,
  });
  const store = createInMemoryStore({
    documents: [doc],
    analyses: [existing],
  });

  installMocks(t, store, async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.target_role, "Cloud Engineer");
    return new Response(
      JSON.stringify(makeValidAiPayload({ overall_score: 90 })),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ targetRole: "Cloud Engineer" });

  assert.equal(res.status, 201);
  assert.equal(store.analyses.size, 2);
  assert.equal(store.analyses.has(existing.id), true);
  assert.equal(store.analyses.get(existing.id).targetRole, "Backend Developer");
  assert.equal(res.body.analysis.targetRole, "Cloud Engineer");
  assert.equal(res.body.analysis.overallScore, 90);
  assert.notEqual(res.body.analysis.id, existing.id);
  assertNoSensitiveLeak(res.body.analysis, SAMPLE_RESUME_TEXT);
});

test("POST /resumes/:documentId/analyze with explicit targetRole null skips Profile lookup", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const store = createInMemoryStore({
    documents: [doc],
    profiles: [{ userId: USER_A_ID, targetRole: "Should Not Be Used" }],
  });

  let profileLookedUp = false;
  const origProfileFn = store.profileFindUnique;
  store.profileFindUnique = async (...args) => {
    profileLookedUp = true;
    return origProfileFn(...args);
  };

  let sentTargetRole = "unset";
  installMocks(t, store, async (url, options) => {
    sentTargetRole = JSON.parse(options.body).target_role;
    return new Response(JSON.stringify(makeValidAiPayload()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ targetRole: null });

  assert.equal(res.status, 201);
  assert.equal(profileLookedUp, false);
  assert.equal(sentTargetRole, null);
  assert.equal(res.body.analysis.targetRole, null);
  assert.equal(store.analyses.size, 1);
});

test("POST /resumes/:documentId/analyze returns 504 on AI timeout without saving", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const store = createInMemoryStore({ documents: [doc] });

  installMocks(t, store, async () => {
    const err = new Error("Request timed out");
    err.name = "TimeoutError";
    throw err;
  });

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(res.status, 504);
  assert.equal(res.body?.error?.code, "ai_service_timeout");
  assert.equal(store.analyses.size, 0);
});

test("POST /resumes/:documentId/analyze returns 502 on invalid AI response without saving", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const store = createInMemoryStore({ documents: [doc] });

  installMocks(t, store, async () => {
    return new Response(
      JSON.stringify(makeValidAiPayload({ overall_score: 150 })),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const res = await request(app)
    .post(`/resumes/${doc.id}/analyze`)
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(res.status, 502);
  assert.equal(res.body?.error?.code, "ai_invalid_response");
  assert.equal(store.analyses.size, 0);
});

// C. History
test("GET /resumes/analyses returns only owner history sorted newest first with safe formatting", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const older = makeAnalysisRecord({
    userId: USER_A_ID,
    documentId: doc.id,
    overallScore: 74.5,
    summary: "Older analysis",
    createdAt: new Date("2026-12-27T08:00:00.000Z"),
  });
  const newer = makeAnalysisRecord({
    userId: USER_A_ID,
    documentId: doc.id,
    overallScore: 88,
    summary: "Newer analysis",
    createdAt: new Date("2026-12-28T14:00:00.000Z"),
  });
  const store = createInMemoryStore({
    documents: [doc],
    analyses: [older, newer],
  });
  installMocks(t, store);

  const resA = await request(app)
    .get("/resumes/analyses")
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(resA.status, 200);
  assert.equal(resA.body.analyses.length, 2);
  assert.equal(resA.body.analyses[0].id, newer.id);
  assert.equal(resA.body.analyses[1].id, older.id);
  assert.equal(resA.body.analyses[0].overallScore, 88);
  assert.equal(resA.body.analyses[1].overallScore, 74.5);
  assert.equal(typeof resA.body.analyses[0].overallScore, "number");
  assert.equal(typeof resA.body.analyses[1].overallScore, "number");
  assert.match(resA.body.analyses[0].createdAt, ISO_REGEX);
  assert.match(resA.body.analyses[1].createdAt, ISO_REGEX);
  assert.deepEqual(resA.body.analyses[0].document, {
    id: doc.id,
    originalFilename: doc.originalFilename,
  });
  for (const item of resA.body.analyses) {
    assertNoSensitiveLeak(item, SAMPLE_RESUME_TEXT);
  }

  const resB = await request(app)
    .get("/resumes/analyses")
    .set("Authorization", `Bearer ${tokenB}`);
  assert.equal(resB.status, 200);
  assert.deepEqual(resB.body.analyses, []);
});

// D. Analysis details
test("GET /resumes/analyses/:id returns full detail for owner and enforces ownership and UUID validation", async (t) => {
  const doc = makeDocumentRecord({ userId: USER_A_ID });
  const analysis = makeAnalysisRecord({
    userId: USER_A_ID,
    documentId: doc.id,
    overallScore: 91.25,
  });
  const store = createInMemoryStore({
    documents: [doc],
    analyses: [analysis],
  });
  installMocks(t, store);

  // Owner retrieves full details
  const ownerRes = await request(app)
    .get(`/resumes/analyses/${analysis.id}`)
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(ownerRes.status, 200);
  assert.equal(ownerRes.body.analysis.id, analysis.id);
  assert.equal(ownerRes.body.analysis.overallScore, 91.25);
  assert.equal(typeof ownerRes.body.analysis.overallScore, "number");
  assert.match(ownerRes.body.analysis.createdAt, ISO_REGEX);
  assert.ok(Array.isArray(ownerRes.body.analysis.strengths));
  assert.ok(Array.isArray(ownerRes.body.analysis.weaknesses));
  assert.ok(Array.isArray(ownerRes.body.analysis.suggestions));
  assert.ok(ownerRes.body.analysis.extractedProfile);
  assert.deepEqual(ownerRes.body.analysis.document, {
    id: doc.id,
    originalFilename: doc.originalFilename,
  });
  assertNoSensitiveLeak(ownerRes.body.analysis, SAMPLE_RESUME_TEXT);

  // Another user receives 404
  const otherRes = await request(app)
    .get(`/resumes/analyses/${analysis.id}`)
    .set("Authorization", `Bearer ${tokenB}`);
  assert.equal(otherRes.status, 404);
  assert.equal(otherRes.body?.error?.code, "analysis_not_found");

  // Invalid UUID receives 400
  const invalidIdRes = await request(app)
    .get("/resumes/analyses/not-a-uuid")
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(invalidIdRes.status, 400);
  assert.equal(invalidIdRes.body?.error?.code, "invalid_analysis_id");

  // Nonexistent valid UUID receives 404
  const missingRes = await request(app)
    .get(`/resumes/analyses/${crypto.randomUUID()}`)
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.body?.error?.code, "analysis_not_found");
});
