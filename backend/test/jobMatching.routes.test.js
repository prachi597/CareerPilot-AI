const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");

const USER_A = crypto.randomUUID();
const USER_B = crypto.randomUUID();
const SAMPLE_JD =
  "Looking for a Backend Engineer skilled in Node.js, Express, PostgreSQL, Docker, and automated testing.";
const SAMPLE_RESUME = "Alex Student\nNode.js, Express, PostgreSQL\nB.Tech CS";

function createToken(userId, email = "student@example.com") {
  return jwt.sign({ sub: userId, email }, env.jwtAccessSecret, {
    algorithm: "HS256",
    expiresIn: "5m",
    issuer: "careerpilot-api",
    audience: "careerpilot-client",
  });
}

function makeDecimal(val) {
  const num = Number(val);
  return { toString: () => num.toFixed(2), valueOf: () => num };
}

function makeAiPayload() {
  return {
    compatibility_score: 85,
    explanation: "Strong alignment on core backend stack.",
    matched_skills: ["Node.js", "Express", "PostgreSQL"],
    missing_skills: ["Docker"],
    relevant_experience: {
      summary: "Built backend REST APIs.",
      highlights: ["CareerPilot AI"],
    },
    qualification_match: {
      status: "partial",
      summary: "Degree matches; containerization missing.",
      matched: ["B.Tech CS"],
      gaps: ["Docker"],
    },
    strengths: ["Strong REST API skills"],
    areas_to_improve: ["Add Docker experience"],
    recommendations: [
      {
        area: "DevOps",
        priority: "high",
        action: "Deploy a containerized API with Docker.",
      },
    ],
    model_name: "openai/gpt-oss-120b",
  };
}

function pick(row, select, resolveRel) {
  if (!row) return null;
  if (!select) return { ...row };
  const out = {};
  for (const [k, spec] of Object.entries(select)) {
    if (!spec) continue;
    if (typeof spec === "object" && spec.select && resolveRel) {
      const rel = resolveRel(k, row);
      out[k] = rel ? pick(rel, spec.select) : null;
    } else {
      out[k] = row[k];
    }
  }
  return out;
}

function installRouteMocks(t, docs = [], fetchImpl = null) {
  const docMap = new Map(docs.map((d) => [d.id, { ...d }]));
  let jobMap = new Map();
  let matchMap = new Map();

  const origDocFind = prisma.document.findFirst;
  const origMatchFindMany = prisma.matchResult.findMany;
  const origMatchFindFirst = prisma.matchResult.findFirst;
  const origTx = prisma.$transaction;
  const origFetch = globalThis.fetch;

  function resolve(k, row, jMap = jobMap) {
    if (k === "document") return docMap.get(row.documentId) ?? null;
    if (k === "jobDescription") return jMap.get(row.jobDescriptionId) ?? null;
    return null;
  }

  prisma.document.findFirst = async ({ where, select }) => {
    for (const d of docMap.values()) {
      if (where.id && d.id !== where.id) continue;
      if (where.userId && d.userId !== where.userId) continue;
      if (where.kind && d.kind !== where.kind) continue;
      return pick(d, select);
    }
    return null;
  };

  prisma.matchResult.findMany = async ({ where, orderBy, select }) => {
    const list = [...matchMap.values()].filter(
      (r) => !where?.userId || r.userId === where.userId
    );
    if (orderBy?.createdAt === "desc") {
      list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }
    return list.map((r) => pick(r, select, (k, row) => resolve(k, row)));
  };

  prisma.matchResult.findFirst = async ({ where, select }) => {
    for (const r of matchMap.values()) {
      if (where.id && r.id !== where.id) continue;
      if (where.userId && r.userId !== where.userId) continue;
      return pick(r, select, (k, row) => resolve(k, row));
    }
    return null;
  };

  prisma.$transaction = async (cb) => {
    const nextJobs = new Map(jobMap);
    const nextMatches = new Map(matchMap);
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
          const id = crypto.randomUUID();
          const rec = {
            id,
            ...data,
            compatibilityScore: makeDecimal(data.compatibilityScore),
            createdAt: new Date(),
          };
          nextMatches.set(id, rec);
          return pick(rec, select, (k, row) => resolve(k, row, nextJobs));
        },
      },
    };
    const res = await cb(tx);
    jobMap = nextJobs;
    matchMap = nextMatches;
    return res;
  };

  globalThis.fetch =
    fetchImpl ??
    (async () =>
      new Response(JSON.stringify(makeAiPayload()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));

  t.after(() => {
    prisma.document.findFirst = origDocFind;
    prisma.matchResult.findMany = origMatchFindMany;
    prisma.matchResult.findFirst = origMatchFindFirst;
    prisma.$transaction = origTx;
    globalThis.fetch = origFetch;
  });

  return { jobMap: () => jobMap, matchMap: () => matchMap };
}

test("all job-matching endpoints require authentication", async () => {
  const postRes = await request(app).post("/jobs/match").send({});
  assert.equal(postRes.status, 401);

  const listRes = await request(app).get("/jobs/matches");
  assert.equal(listRes.status, 401);

  const detailRes = await request(app).get(
    `/jobs/matches/${crypto.randomUUID()}`
  );
  assert.equal(detailRes.status, 401);
});

test("POST /jobs/match, GET /jobs/matches, and GET /jobs/matches/:id enforce full flow and isolation", async (t) => {
  const docId = crypto.randomUUID();
  installRouteMocks(t, [
    {
      id: docId,
      userId: USER_A,
      kind: "resume",
      originalFilename: "alex.pdf",
      status: "ready",
      extractedText: SAMPLE_RESUME,
    },
  ]);

  const tokenA = createToken(USER_A, "a@example.com");
  const tokenB = createToken(USER_B, "b@example.com");

  // Validation error
  const badRes = await request(app)
    .post("/jobs/match")
    .set("Authorization", `Bearer ${tokenA}`)
    .send({ documentId: "bad-id", jobDescription: "short" });
  assert.equal(badRes.status, 400);
  assert.equal(badRes.body?.error?.code, "invalid_document_id");

  // Create match
  const createRes = await request(app)
    .post("/jobs/match")
    .set("Authorization", `Bearer ${tokenA}`)
    .send({
      documentId: docId,
      jobDescription: SAMPLE_JD,
      targetRole: "Backend Engineer",
      company: "Acme Corp",
    });

  assert.equal(createRes.status, 201);
  assert.equal(createRes.body?.match?.compatibilityScore, 85);
  assert.equal(createRes.body?.match?.jobDescription?.company, "Acme Corp");
  assert.equal("userId" in createRes.body.match, false);
  const matchId = createRes.body.match.id;

  // History isolation
  const histA = await request(app)
    .get("/jobs/matches")
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(histA.status, 200);
  assert.equal(histA.body.matches.length, 1);
  assert.equal(histA.body.matches[0].id, matchId);

  const histB = await request(app)
    .get("/jobs/matches")
    .set("Authorization", `Bearer ${tokenB}`);
  assert.equal(histB.status, 200);
  assert.deepEqual(histB.body.matches, []);

  // Detail isolation and UUID validation
  const detailA = await request(app)
    .get(`/jobs/matches/${matchId}`)
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(detailA.status, 200);
  assert.equal(detailA.body.match.id, matchId);

  const detailB = await request(app)
    .get(`/jobs/matches/${matchId}`)
    .set("Authorization", `Bearer ${tokenB}`);
  assert.equal(detailB.status, 404);
  assert.equal(detailB.body?.error?.code, "match_not_found");

  const invalidId = await request(app)
    .get("/jobs/matches/not-a-uuid")
    .set("Authorization", `Bearer ${tokenA}`);
  assert.equal(invalidId.status, 400);
  assert.equal(invalidId.body?.error?.code, "invalid_match_id");
});

test("POST /jobs/match enforces per-user rate limit (10 req / 15 min) with same-IP isolation", async (t) => {
  installRouteMocks(t, []);

  const rateUserA = crypto.randomUUID();
  const rateUserB = crypto.randomUUID();
  const tokenRateA = createToken(rateUserA, "ratea@example.com");
  const tokenRateB = createToken(rateUserB, "rateb@example.com");

  for (let i = 1; i <= 10; i += 1) {
    const res = await request(app)
      .post("/jobs/match")
      .set("Authorization", `Bearer ${tokenRateA}`)
      .send({});
    assert.equal(res.status, 400, `request ${i} should not be rate-limited`);
  }

  const blocked = await request(app)
    .post("/jobs/match")
    .set("Authorization", `Bearer ${tokenRateA}`)
    .send({});
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body?.error?.code, "too_many_requests");
  assert.equal(typeof blocked.headers["ratelimit"], "string");

  // User B on the same IP is unaffected.
  const allowedB = await request(app)
    .post("/jobs/match")
    .set("Authorization", `Bearer ${tokenRateB}`)
    .send({});
  assert.equal(allowedB.status, 400);
});
