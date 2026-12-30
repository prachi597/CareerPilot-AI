const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const { app } = require("../src/app");
const { env } = require("../src/config/env");
const { prisma } = require("../src/lib/prisma");
const { resolveStoragePath } = require("../src/modules/documents/documents.service");

const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const EXTRACTED_TEXT = "Prachi Resume\nBackend Developer\nNode.js and FastAPI";

function createAccessToken(userId, email = "owner@example.com") {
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

function createInMemoryDocumentStore(initialRows = []) {
  const rows = new Map(initialRows.map((row) => [row.id, { ...row }]));

  function pick(row, select) {
    if (!select) {
      return { ...row };
    }
    const result = {};
    for (const key of Object.keys(select)) {
      if (select[key]) {
        result[key] = row[key];
      }
    }
    return result;
  }

  function matches(row, where) {
    if (!where) {
      return true;
    }
    if (where.id !== undefined && row.id !== where.id) {
      return false;
    }
    if (where.userId !== undefined && row.userId !== where.userId) {
      return false;
    }
    if (where.kind !== undefined && row.kind !== where.kind) {
      return false;
    }
    if (where.status !== undefined) {
      if (typeof where.status === "string" && row.status !== where.status) {
        return false;
      }
      if (
        where.status?.in &&
        Array.isArray(where.status.in) &&
        !where.status.in.includes(row.status)
      ) {
        return false;
      }
    }
    return true;
  }

  return {
    rows,
    async findFirst({ where, select }) {
      for (const row of rows.values()) {
        if (matches(row, where)) {
          return pick(row, select);
        }
      }
      return null;
    },
    async updateMany({ where, data }) {
      let count = 0;
      for (const row of rows.values()) {
        if (matches(row, where)) {
          Object.assign(row, data);
          count += 1;
        }
      }
      return { count };
    },
  };
}

async function writeTempPdf(storageKey, content = SAMPLE_PDF) {
  const filePath = resolveStoragePath(storageKey);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  return filePath;
}

async function cleanupFile(filePath) {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
}

function installMocks(t, store, fetchImpl) {
  const origFindFirst = prisma.document.findFirst;
  const origUpdateMany = prisma.document.updateMany;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst = store.findFirst;
  prisma.document.updateMany = store.updateMany;
  globalThis.fetch = fetchImpl;

  t.after(() => {
    prisma.document.findFirst = origFindFirst;
    prisma.document.updateMany = origUpdateMany;
    globalThis.fetch = origFetch;
  });
}

test("POST /documents/resume/:id/extract-text requires auth and valid UUID", async () => {
  const id = crypto.randomUUID();
  const unauthRes = await request(app).post(`/documents/resume/${id}/extract-text`);
  assert.equal(unauthRes.status, 401);

  const token = createAccessToken(crypto.randomUUID());
  const badIdRes = await request(app)
    .post("/documents/resume/not-a-uuid/extract-text")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(badIdRes.status, 400);
  assert.equal(badIdRes.body?.error?.code, "invalid_document_id");
});

test("successful extraction updates DB, avoids returning extractedText, and sends raw PDF with secret", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let capturedCall = null;
  installMocks(t, store, async (url, options) => {
    capturedCall = { url, options };
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 2 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.document.id, docId);
  assert.equal(res.body.document.status, "ready");
  assert.equal(res.body.document.pageCount, 2);
  assert.equal(res.body.document.characterCount, EXTRACTED_TEXT.length);
  assert.equal("extractedText" in res.body.document, false);
  assert.equal("text" in res.body.document, false);

  const saved = store.rows.get(docId);
  assert.equal(saved.status, "ready");
  assert.equal(saved.extractedText, EXTRACTED_TEXT);
  assert.equal(saved.errorMessage, null);

  assert.equal(
    capturedCall.url,
    `${env.aiServiceUrl.replace(/\/+$/, "")}/documents/extract-text`
  );
  assert.equal(capturedCall.url.includes("//documents"), false);
  assert.equal(capturedCall.options.method, "POST");
  assert.equal(capturedCall.options.headers["Content-Type"], "application/pdf");
  assert.equal(
    capturedCall.options.headers["X-AI-Service-Secret"],
    env.aiServiceSecret
  );
  assert.equal(Buffer.isBuffer(capturedCall.options.body), true);
  assert.deepEqual(capturedCall.options.body, SAMPLE_PDF);
  assert.ok(capturedCall.options.signal);
});

test("enforces ownership isolation and returns 404 for missing documents", async (t) => {
  const ownerId = crypto.randomUUID();
  const otherUserId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const missingId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId: ownerId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let fetchCalled = false;
  installMocks(t, store, async () => {
    fetchCalled = true;
    throw new Error("fetch should not be called");
  });

  const otherToken = createAccessToken(otherUserId, "other@example.com");
  const otherRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${otherToken}`);
  assert.equal(otherRes.status, 404);
  assert.equal(otherRes.body?.error?.code, "document_not_found");

  const ownerToken = createAccessToken(ownerId);
  const missingRes = await request(app)
    .post(`/documents/resume/${missingId}/extract-text`)
    .set("Authorization", `Bearer ${ownerToken}`);
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.body?.error?.code, "document_not_found");
  assert.equal(fetchCalled, false);
});

test("already-ready document returns existing metadata without calling AI service", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey: `${crypto.randomUUID()}.pdf`,
      status: "ready",
      extractedText: EXTRACTED_TEXT,
      errorMessage: null,
    },
  ]);

  let fetchCalled = false;
  installMocks(t, store, async () => {
    fetchCalled = true;
    throw new Error("fetch should not be called for ready documents");
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.document.id, docId);
  assert.equal(res.body.document.status, "ready");
  assert.equal(res.body.document.pageCount, null);
  assert.equal(res.body.document.characterCount, EXTRACTED_TEXT.length);
  assert.equal("extractedText" in res.body.document, false);
  assert.equal(fetchCalled, false);
});

test("AI service PDF errors mark document failed and allow retry", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let attempt = 0;
  installMocks(t, store, async () => {
    attempt += 1;
    if (attempt === 1) {
      return new Response(
        JSON.stringify({
          error: {
            code: "encrypted_pdf",
            message: "This PDF is encrypted.",
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const token = createAccessToken(userId);

  const failRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(failRes.status, 422);
  assert.equal(failRes.body?.error?.code, "encrypted_pdf");
  assert.equal(store.rows.get(docId).status, "failed");
  assert.ok(store.rows.get(docId).errorMessage);

  // Retry succeeds from failed state
  const retryRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(retryRes.status, 200);
  assert.equal(retryRes.body.document.status, "ready");
  assert.equal(store.rows.get(docId).status, "ready");
  assert.equal(store.rows.get(docId).errorMessage, null);
});

test("maps AI service connection failures to 502 and timeout to 504", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let mode = "connection";
  installMocks(t, store, async () => {
    if (mode === "connection") {
      throw new TypeError("fetch failed");
    }
    const timeoutErr = new Error("The operation timed out.");
    timeoutErr.name = "TimeoutError";
    throw timeoutErr;
  });

  const token = createAccessToken(userId);

  const connRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(connRes.status, 502);
  assert.equal(connRes.body?.error?.code, "ai_service_unavailable");
  assert.equal(store.rows.get(docId).status, "failed");

  mode = "timeout";
  const timeoutRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(timeoutRes.status, 504);
  assert.equal(timeoutRes.body?.error?.code, "ai_service_timeout");
  assert.equal(store.rows.get(docId).status, "failed");
});

test("prevents concurrent extraction of the same document", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let releaseFetch;
  let markFetchEntered;
  const fetchEntered = new Promise((resolve) => {
    markFetchEntered = resolve;
  });
  let fetchCalls = 0;

  installMocks(t, store, async () => {
    fetchCalls += 1;
    markFetchEntered();
    await new Promise((resolve) => {
      releaseFetch = resolve;
    });
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const token = createAccessToken(userId);

  const firstPromise = (async () =>
    request(app)
      .post(`/documents/resume/${docId}/extract-text`)
      .set("Authorization", `Bearer ${token}`))();

  await fetchEntered;

  const secondRes = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(secondRes.status, 409);
  assert.equal(secondRes.body?.error?.code, "extraction_in_progress");

  releaseFetch();
  const firstRes = await firstPromise;
  assert.equal(firstRes.status, 200);
  assert.equal(firstRes.body.document.status, "ready");
  assert.equal(fetchCalls, 1);
});

test("handles deletion during extraction safely without P2025 error", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  installMocks(t, store, async () => {
    // Simulate concurrent delete while AI extraction is in flight.
    store.rows.delete(docId);
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 404);
  assert.equal(res.body?.error?.code, "document_not_found");
});

test("maps FastAPI unauthorized response to 502 ai_service_auth_error with safe message", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  const rawDetail = "secret-ai-header-mismatch";
  installMocks(t, store, async () => {
    return new Response(
      JSON.stringify({
        error: { code: "unauthorized", message: rawDetail },
      }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 502);
  assert.deepEqual(res.body, {
    error: {
      code: "ai_service_auth_error",
      message: "AI service authentication failed.",
    },
  });
  assert.equal(JSON.stringify(res.body).includes(rawDetail), false);
  assert.equal(store.rows.get(docId).status, "failed");
  assert.ok(store.rows.get(docId).errorMessage);
});

test("maps unknown code, non-JSON error body, and prototype keys to safe 502 ai_service_error", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  let currentFactory = null;
  installMocks(t, store, async () => currentFactory());

  const token = createAccessToken(userId);
  const cases = [
    {
      name: "unknown code",
      secretMarker: "raw-unknown-upstream-msg",
      factory: () =>
        new Response(
          JSON.stringify({
            error: {
              code: "some_unknown_error",
              message: "raw-unknown-upstream-msg",
            },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        ),
    },
    {
      name: "non-JSON error body",
      secretMarker: "raw-html-traceback-marker",
      factory: () =>
        new Response("<html>raw-html-traceback-marker</html>", { status: 502 }),
    },
    {
      name: "prototype key toString",
      secretMarker: "raw-proto-leak",
      factory: () =>
        new Response(
          JSON.stringify({
            error: { code: "toString", message: "raw-proto-leak" },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        ),
    },
    {
      name: "prototype key constructor",
      secretMarker: "raw-constructor-leak",
      factory: () =>
        new Response(
          JSON.stringify({
            error: { code: "constructor", message: "raw-constructor-leak" },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        ),
    },
  ];

  for (const testCase of cases) {
    store.rows.get(docId).status = "uploaded";
    store.rows.get(docId).errorMessage = null;
    currentFactory = testCase.factory;

    const res = await request(app)
      .post(`/documents/resume/${docId}/extract-text`)
      .set("Authorization", `Bearer ${token}`);

    assert.equal(res.status, 502, testCase.name);
    assert.deepEqual(
      res.body,
      {
        error: {
          code: "ai_service_error",
          message: "Unable to extract text from the resume PDF.",
        },
      },
      testCase.name
    );
    assert.equal(
      JSON.stringify(res.body).includes(testCase.secretMarker),
      false,
      testCase.name
    );
    assert.equal(store.rows.get(docId).status, "failed", testCase.name);
    assert.ok(store.rows.get(docId).errorMessage, testCase.name);
  }
});

test("maps invalid HTTP 200 extraction payload to 502 ai_service_invalid_response", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  installMocks(t, store, async () => {
    return new Response(JSON.stringify({ text: "   ", page_count: 0 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 502);
  assert.deepEqual(res.body, {
    error: {
      code: "ai_service_invalid_response",
      message: "AI service returned an invalid response.",
    },
  });
  assert.equal(store.rows.get(docId).status, "failed");
  assert.ok(store.rows.get(docId).errorMessage);
});

test("keeps unexpected internal errors masked as 500 internal_error", async (t) => {
  const userId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const storageKey = `${crypto.randomUUID()}.pdf`;
  const filePath = await writeTempPdf(storageKey);
  t.after(() => cleanupFile(filePath));

  const store = createInMemoryDocumentStore([
    {
      id: docId,
      userId,
      kind: "resume",
      storageKey,
      status: "uploaded",
      extractedText: null,
      errorMessage: null,
    },
  ]);

  const secretInternalMessage = "internal-filesystem-or-db-secret";
  installMocks(t, store, async () => {
    return {
      get ok() {
        throw new Error(secretInternalMessage);
      },
      async json() {
        return null;
      },
    };
  });

  const token = createAccessToken(userId);
  const res = await request(app)
    .post(`/documents/resume/${docId}/extract-text`)
    .set("Authorization", `Bearer ${token}`);

  assert.equal(res.status, 500);
  assert.deepEqual(res.body, {
    error: {
      code: "internal_error",
      message: "Something went wrong.",
    },
  });
  assert.equal(JSON.stringify(res.body).includes(secretInternalMessage), false);
  assert.equal(store.rows.get(docId).status, "failed");
  assert.equal(
    store.rows.get(docId).errorMessage,
    "Unable to extract text from the resume PDF."
  );
});
