const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");
const {
  createJobMatch,
  getMatchResults,
  getMatchResultById,
} = require("../src/modules/job-matching/jobMatching.service");

const USER_A = crypto.randomUUID();
const USER_B = crypto.randomUUID();
const SAMPLE_RESUME = "Alex Student\nNode.js, Express, PostgreSQL\nB.Tech CS";
const SAMPLE_JD =
  "Hiring a Backend Developer experienced in Node.js, Express, PostgreSQL, Docker, and writing automated tests.";

function makeDecimal(value) {
  const num = Number(value);
  return {
    toString: () => num.toFixed(2),
    valueOf: () => num,
  };
}

function makeValidAiPayload(overrides = {}) {
  return {
    compatibility_score: 82,
    explanation: "Strong backend API alignment; Docker is missing.",
    matched_skills: ["Node.js", "Express", "PostgreSQL"],
    missing_skills: ["Docker"],
    relevant_experience: {
      summary: "Built CareerPilot AI backend APIs.",
      highlights: ["REST APIs with Express and Prisma"],
    },
    qualification_match: {
      status: "partial",
      summary: "Degree aligns; missing listed Docker experience.",
      matched: ["B.Tech CS"],
      gaps: ["Docker"],
    },
    strengths: ["Solid Node.js and PostgreSQL skills"],
    areas_to_improve: ["Add containerization experience"],
    recommendations: [
      {
        area: "DevOps",
        priority: "high",
        action: "Containerize your backend service with Docker.",
      },
    ],
    model_name: "openai/gpt-oss-120b",
    ...overrides,
  };
}

function pick(row, select, resolveRelation) {
  if (!row) return null;
  if (!select) return { ...row };
  const out = {};
  for (const [k, spec] of Object.entries(select)) {
    if (!spec) continue;
    if (typeof spec === "object" && spec.select && resolveRelation) {
      const rel = resolveRelation(k, row);
      out[k] = rel ? pick(rel, spec.select) : null;
    } else {
      out[k] = row[k];
    }
  }
  return out;
}

function createStore(documents = []) {
  const docs = new Map(documents.map((d) => [d.id, { ...d }]));
  let jobs = new Map();
  let matches = new Map();
  const txEvents = [];

  function resolve(key, row, jMap = jobs) {
    if (key === "document") return docs.get(row.documentId) ?? null;
    if (key === "jobDescription") return jMap.get(row.jobDescriptionId) ?? null;
    return null;
  }

  return {
    docs,
    get jobs() {
      return jobs;
    },
    get matches() {
      return matches;
    },
    txEvents,
    install(t, fetchImpl, hooks = {}) {
      const origDocFind = prisma.document.findFirst;
      const origMatchFindMany = prisma.matchResult.findMany;
      const origMatchFindFirst = prisma.matchResult.findFirst;
      const origTx = prisma.$transaction;
      const origFetch = globalThis.fetch;

      prisma.document.findFirst = async ({ where, select }) => {
        for (const doc of docs.values()) {
          if (where.id && doc.id !== where.id) continue;
          if (where.userId && doc.userId !== where.userId) continue;
          if (where.kind && doc.kind !== where.kind) continue;
          return pick(doc, select);
        }
        return null;
      };

      prisma.matchResult.findMany = async ({ where, orderBy, select }) => {
        const list = [...matches.values()].filter(
          (row) => !where?.userId || row.userId === where.userId
        );
        if (orderBy?.createdAt === "desc") {
          list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        return list.map((row) => pick(row, select, (k, r) => resolve(k, r)));
      };

      prisma.matchResult.findFirst = async ({ where, select }) => {
        for (const row of matches.values()) {
          if (where.id && row.id !== where.id) continue;
          if (where.userId && row.userId !== where.userId) continue;
          return pick(row, select, (k, r) => resolve(k, r));
        }
        return null;
      };

      prisma.$transaction = async (callback) => {
        const nextJobs = new Map(jobs);
        const nextMatches = new Map(matches);
        const tx = {
          jobDescription: {
            async create({ data, select }) {
              const id = crypto.randomUUID();
              const rec = { id, ...data, createdAt: new Date() };
              nextJobs.set(id, rec);
              return pick(rec, select);
            },
          },
          matchResult: {
            async create({ data, select }) {
              if (hooks.onMatchCreate) {
                hooks.onMatchCreate();
              }
              const id = crypto.randomUUID();
              const rec = {
                id,
                ...data,
                compatibilityScore: makeDecimal(data.compatibilityScore),
                createdAt: new Date(),
              };
              nextMatches.set(id, rec);
              return pick(rec, select, (k, r) => resolve(k, r, nextJobs));
            },
          },
        };
        try {
          const result = await callback(tx);
          jobs = nextJobs;
          matches = nextMatches;
          txEvents.push("committed");
          return result;
        } catch (err) {
          txEvents.push("rolled_back");
          throw err;
        }
      };

      globalThis.fetch =
        fetchImpl ??
        (async () => {
          throw new Error("Unexpected fetch call");
        });

      t.after(() => {
        prisma.document.findFirst = origDocFind;
        prisma.matchResult.findMany = origMatchFindMany;
        prisma.matchResult.findFirst = origMatchFindFirst;
        prisma.$transaction = origTx;
        globalThis.fetch = origFetch;
      });
    },
  };
}

test("createJobMatch verifies ownership and ready status before calling AI service", async (t) => {
  const readyDocId = crypto.randomUUID();
  const uploadedDocId = crypto.randomUUID();
  const store = createStore([
    {
      id: readyDocId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "resume.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
    {
      id: uploadedDocId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "draft.pdf",
      status: "uploaded",
      extractedText: null,
    },
  ]);

  let fetchCalled = false;
  store.install(t, async () => {
    fetchCalled = true;
    throw new Error("Should not call AI service");
  });

  await assert.rejects(
    () =>
      createJobMatch(USER_B, {
        documentId: readyDocId,
        jobDescription: SAMPLE_JD,
        targetRole: "Backend Developer",
        company: "Acme",
      }),
    (err) => err.statusCode === 404 && err.code === "document_not_found"
  );

  await assert.rejects(
    () =>
      createJobMatch(USER_A, {
        documentId: uploadedDocId,
        jobDescription: SAMPLE_JD,
        targetRole: "Backend Developer",
        company: null,
      }),
    (err) => err.statusCode === 409 && err.code === "document_not_ready"
  );

  assert.equal(fetchCalled, false);
  assert.equal(store.jobs.size, 0);
  assert.equal(store.matches.size, 0);
});

test("createJobMatch calls FastAPI with secret and persists JobDescription + MatchResult atomically", async (t) => {
  const docId = crypto.randomUUID();
  const store = createStore([
    {
      id: docId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "alex_resume.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
  ]);

  let captured = null;
  store.install(t, async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify(makeValidAiPayload()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const match = await createJobMatch(USER_A, {
    documentId: docId,
    jobDescription: SAMPLE_JD,
    targetRole: "Backend Developer",
    company: "Acme Corp",
  });

  assert.equal(
    captured.url,
    `${env.aiServiceUrl.replace(/\/+$/, "")}/jobs/match`
  );
  assert.equal(
    captured.options.headers["X-AI-Service-Secret"],
    env.aiServiceSecret
  );
  assert.deepEqual(JSON.parse(captured.options.body), {
    resume_text: SAMPLE_RESUME,
    job_description: SAMPLE_JD,
    target_role: "Backend Developer",
    company: "Acme Corp",
  });

  assert.deepEqual(store.txEvents, ["committed"]);
  assert.equal(store.jobs.size, 1);
  assert.equal(store.matches.size, 1);
  assert.equal(match.compatibilityScore, 82);
  assert.equal(match.jobDescription.title, "Backend Developer");
  assert.equal(match.jobDescription.company, "Acme Corp");
  assert.equal(match.document.originalFilename, "alex_resume.pdf");
  assert.equal("userId" in match, false);
});

test("createJobMatch rolls back JobDescription when MatchResult creation fails", async (t) => {
  const docId = crypto.randomUUID();
  const store = createStore([
    {
      id: docId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "alex_resume.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
  ]);

  store.install(
    t,
    async () =>
      new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    {
      onMatchCreate() {
        const err = new Error("Simulated DB failure");
        err.code = "P2003";
        throw err;
      },
    }
  );

  await assert.rejects(
    () =>
      createJobMatch(USER_A, {
        documentId: docId,
        jobDescription: SAMPLE_JD,
        targetRole: null,
        company: null,
      }),
    (err) => err.statusCode === 404 && err.code === "document_not_found"
  );

  assert.deepEqual(store.txEvents, ["rolled_back"]);
  assert.equal(store.jobs.size, 0);
  assert.equal(store.matches.size, 0);
});

test("createJobMatch maps AI prototype keys, invalid JSON, and timeout safely without saving", async (t) => {
  const docId = crypto.randomUUID();
  const store = createStore([
    {
      id: docId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "alex_resume.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
  ]);

  let mode = "proto";
  store.install(t, async () => {
    if (mode === "proto") {
      return new Response(
        JSON.stringify({
          error: { code: "constructor", message: "raw-leak" },
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
    if (mode === "bad_json") {
      return new Response("not-json", { status: 200 });
    }
    const err = new Error("timed out");
    err.name = "TimeoutError";
    throw err;
  });

  await assert.rejects(
    () =>
      createJobMatch(USER_A, {
        documentId: docId,
        jobDescription: SAMPLE_JD,
        targetRole: null,
        company: null,
      }),
    (err) =>
      err.statusCode === 502 &&
      err.code === "ai_invalid_response" &&
      !err.message.includes("raw-leak")
  );

  mode = "bad_json";
  await assert.rejects(
    () =>
      createJobMatch(USER_A, {
        documentId: docId,
        jobDescription: SAMPLE_JD,
        targetRole: null,
        company: null,
      }),
    (err) => err.statusCode === 502 && err.code === "ai_invalid_response"
  );

  mode = "timeout";
  await assert.rejects(
    () =>
      createJobMatch(USER_A, {
        documentId: docId,
        jobDescription: SAMPLE_JD,
        targetRole: null,
        company: null,
      }),
    (err) => err.statusCode === 504 && err.code === "ai_service_timeout"
  );

  assert.equal(store.jobs.size, 0);
  assert.equal(store.matches.size, 0);
});

test("getMatchResults and getMatchResultById isolate user data", async (t) => {
  const docId = crypto.randomUUID();
  const store = createStore([
    {
      id: docId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "alex_resume.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
  ]);

  store.install(
    t,
    async () =>
      new Response(JSON.stringify(makeValidAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
  );

  const created = await createJobMatch(USER_A, {
    documentId: docId,
    jobDescription: SAMPLE_JD,
    targetRole: "Backend Developer",
    company: "Acme Corp",
  });

  const listA = await getMatchResults(USER_A);
  const listB = await getMatchResults(USER_B);
  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, created.id);
  assert.equal("rawText" in listA[0].jobDescription, false);
  assert.deepEqual(listB, []);

  const detailA = await getMatchResultById(USER_A, created.id);
  assert.equal(detailA.id, created.id);
  assert.equal(detailA.jobDescription.rawText, SAMPLE_JD);

  await assert.rejects(
    () => getMatchResultById(USER_B, created.id),
    (err) => err.statusCode === 404 && err.code === "match_not_found"
  );
});
