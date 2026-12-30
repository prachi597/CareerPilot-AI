const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const { app } = require("../src/app");
const { prisma } = require("../src/lib/prisma");
const {
  extractResumeText,
  recoverStaleProcessingResumes,
  resolveStoragePath,
} = require("../src/modules/documents/documents.service");
const { startServer } = require("../src/server");

const STALE_PROCESSING_MESSAGE =
  "Text extraction was interrupted before completion. Please retry extraction.";
const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const EXTRACTED_TEXT = "Prachi Resume\nBackend Developer\nNode.js and PostgreSQL";

function createInMemoryDocumentStore(initialRows = []) {
  const rows = new Map(initialRows.map((row) => [row.id, { ...row }]));
  const updateCalls = [];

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
    updateCalls,
    async findFirst({ where, select }) {
      for (const row of rows.values()) {
        if (matches(row, where)) {
          return pick(row, select);
        }
      }
      return null;
    },
    async updateMany({ where, data }) {
      updateCalls.push({ where, data });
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

function installMocks(t, store, fetchImpl) {
  const origFindFirst = prisma.document.findFirst;
  const origUpdateMany = prisma.document.updateMany;
  const origFetch = globalThis.fetch;

  prisma.document.findFirst = store.findFirst;
  prisma.document.updateMany = store.updateMany;
  if (fetchImpl) {
    globalThis.fetch = fetchImpl;
  }

  t.after(() => {
    prisma.document.findFirst = origFindFirst;
    prisma.document.updateMany = origUpdateMany;
    globalThis.fetch = origFetch;
  });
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

test("recoverStaleProcessingResumes resets only processing resumes and leaves other rows untouched", async (t) => {
  const userId = crypto.randomUUID();
  const stuckResumeId = crypto.randomUUID();
  const uploadedResumeId = crypto.randomUUID();
  const readyResumeId = crypto.randomUUID();
  const failedResumeId = crypto.randomUUID();
  const companyDocId = crypto.randomUUID();
  const jdDocId = crypto.randomUUID();

  const store = createInMemoryDocumentStore([
    {
      id: stuckResumeId,
      userId,
      kind: "resume",
      status: "processing",
      errorMessage: null,
      extractedText: null,
    },
    {
      id: uploadedResumeId,
      userId,
      kind: "resume",
      status: "uploaded",
      errorMessage: null,
      extractedText: null,
    },
    {
      id: readyResumeId,
      userId,
      kind: "resume",
      status: "ready",
      errorMessage: null,
      extractedText: EXTRACTED_TEXT,
    },
    {
      id: failedResumeId,
      userId,
      kind: "resume",
      status: "failed",
      errorMessage: "Existing failure reason.",
      extractedText: null,
    },
    {
      id: companyDocId,
      userId,
      kind: "company_doc",
      status: "processing",
      errorMessage: null,
      extractedText: null,
    },
    {
      id: jdDocId,
      userId,
      kind: "job_description_file",
      status: "processing",
      errorMessage: null,
      extractedText: null,
    },
  ]);

  installMocks(t, store);

  const count = await recoverStaleProcessingResumes();
  assert.equal(count, 1);

  assert.deepEqual(store.updateCalls[0], {
    where: {
      kind: "resume",
      status: "processing",
    },
    data: {
      status: "failed",
      errorMessage: STALE_PROCESSING_MESSAGE,
    },
  });
  assert.equal("createdAt" in store.updateCalls[0].where, false);

  assert.equal(store.rows.get(stuckResumeId).status, "failed");
  assert.equal(
    store.rows.get(stuckResumeId).errorMessage,
    STALE_PROCESSING_MESSAGE
  );

  assert.equal(store.rows.get(uploadedResumeId).status, "uploaded");
  assert.equal(store.rows.get(uploadedResumeId).errorMessage, null);

  assert.equal(store.rows.get(readyResumeId).status, "ready");
  assert.equal(store.rows.get(readyResumeId).extractedText, EXTRACTED_TEXT);
  assert.equal(store.rows.get(readyResumeId).errorMessage, null);

  assert.equal(store.rows.get(failedResumeId).status, "failed");
  assert.equal(
    store.rows.get(failedResumeId).errorMessage,
    "Existing failure reason."
  );

  assert.equal(store.rows.get(companyDocId).status, "processing");
  assert.equal(store.rows.get(jdDocId).status, "processing");
});

test("recoverStaleProcessingResumes handles count 0 and repeated calls safely", async (t) => {
  const userId = crypto.randomUUID();
  const stuckId = crypto.randomUUID();
  const emptyStore = createInMemoryDocumentStore([]);

  installMocks(t, emptyStore);
  assert.equal(await recoverStaleProcessingResumes(), 0);

  emptyStore.rows.set(stuckId, {
    id: stuckId,
    userId,
    kind: "resume",
    status: "processing",
    errorMessage: null,
    extractedText: null,
  });

  assert.equal(await recoverStaleProcessingResumes(), 1);
  assert.equal(await recoverStaleProcessingResumes(), 0);
  assert.equal(emptyStore.rows.get(stuckId).status, "failed");
  assert.equal(emptyStore.rows.get(stuckId).errorMessage, STALE_PROCESSING_MESSAGE);
});

test("recovered failed resume can be retried through normal extraction flow", async (t) => {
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
      status: "processing",
      errorMessage: null,
      extractedText: null,
    },
  ]);

  installMocks(t, store, async () => {
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const recovered = await recoverStaleProcessingResumes();
  assert.equal(recovered, 1);
  assert.equal(store.rows.get(docId).status, "failed");

  const result = await extractResumeText(userId, docId);
  assert.equal(result.alreadyExtracted, false);
  assert.equal(result.document.status, "ready");
  assert.equal(result.document.pageCount, 1);
  assert.equal(store.rows.get(docId).status, "ready");
  assert.equal(store.rows.get(docId).extractedText, EXTRACTED_TEXT);
  assert.equal(store.rows.get(docId).errorMessage, null);
});

test("successful finalization only updates when document is still processing", async (t) => {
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
      errorMessage: null,
      extractedText: null,
    },
  ]);

  installMocks(t, store, async () => {
    // Simulate state changing out of "processing" before extraction finishes.
    store.rows.get(docId).status = "failed";
    store.rows.get(docId).errorMessage = STALE_PROCESSING_MESSAGE;
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  await assert.rejects(
    () => extractResumeText(userId, docId),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "extraction_interrupted");
      return true;
    }
  );

  // Finalization attempted to match status: "processing" and did not overwrite failed state.
  const finalUpdate = store.updateCalls[store.updateCalls.length - 1];
  assert.equal(finalUpdate.where.status, "processing");
  assert.equal(store.rows.get(docId).status, "failed");
  assert.equal(store.rows.get(docId).extractedText, null);
  assert.equal(store.rows.get(docId).errorMessage, STALE_PROCESSING_MESSAGE);
});

test("successful finalization returns existing ready result if document became ready", async (t) => {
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
      errorMessage: null,
      extractedText: null,
    },
  ]);

  installMocks(t, store, async () => {
    store.rows.get(docId).status = "ready";
    store.rows.get(docId).extractedText = "Already finalized text";
    return new Response(
      JSON.stringify({ text: "Late text", page_count: 1 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const result = await extractResumeText(userId, docId);
  assert.equal(result.alreadyExtracted, true);
  assert.equal(result.document.status, "ready");
  assert.equal(result.document.characterCount, "Already finalized text".length);
  assert.equal(store.rows.get(docId).extractedText, "Already finalized text");
});

test("failure finalization only updates when document is still processing", async (t) => {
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
      errorMessage: null,
      extractedText: null,
    },
  ]);

  installMocks(t, store, async () => {
    // Simulate document completing via another path before this failure lands.
    store.rows.get(docId).status = "ready";
    store.rows.get(docId).extractedText = EXTRACTED_TEXT;
    return new Response(
      JSON.stringify({ error: { code: "encrypted_pdf" } }),
      { status: 422, headers: { "Content-Type": "application/json" } }
    );
  });

  await assert.rejects(
    () => extractResumeText(userId, docId),
    (error) => {
      assert.equal(error.statusCode, 422);
      assert.equal(error.code, "encrypted_pdf");
      return true;
    }
  );

  const failUpdate = store.updateCalls[store.updateCalls.length - 1];
  assert.equal(failUpdate.where.status, "processing");
  assert.equal(store.rows.get(docId).status, "ready");
  assert.equal(store.rows.get(docId).extractedText, EXTRACTED_TEXT);
  assert.equal(store.rows.get(docId).errorMessage, null);
});

test("normal extraction success and failure flows remain intact with processing guards", async (t) => {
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
      errorMessage: null,
      extractedText: null,
    },
  ]);

  let mode = "fail";
  installMocks(t, store, async () => {
    if (mode === "fail") {
      return new Response(
        JSON.stringify({ error: { code: "invalid_pdf" } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ text: EXTRACTED_TEXT, page_count: 2 }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  await assert.rejects(
    () => extractResumeText(userId, docId),
    (error) => {
      assert.equal(error.statusCode, 400);
      assert.equal(error.code, "invalid_pdf");
      return true;
    }
  );
  assert.equal(store.rows.get(docId).status, "failed");
  assert.ok(store.rows.get(docId).errorMessage);

  mode = "succeed";
  const result = await extractResumeText(userId, docId);
  assert.equal(result.alreadyExtracted, false);
  assert.equal(result.document.status, "ready");
  assert.equal(result.document.pageCount, 2);
  assert.equal(store.rows.get(docId).status, "ready");
  assert.equal(store.rows.get(docId).extractedText, EXTRACTED_TEXT);
  assert.equal(store.rows.get(docId).errorMessage, null);
});

test("startServer awaits recovery before calling app.listen", async (t) => {
  const events = [];
  let releaseRecovery;
  const recoveryGate = new Promise((resolve) => {
    releaseRecovery = resolve;
  });

  const origUpdateMany = prisma.document.updateMany;
  const origListen = app.listen;

  prisma.document.updateMany = async () => {
    events.push("recovery_started");
    await recoveryGate;
    events.push("recovery_finished");
    return { count: 2 };
  };

  const fakeServer = { close() {} };
  app.listen = (port, cb) => {
    events.push("listen_called");
    if (typeof cb === "function") {
      cb();
    }
    return fakeServer;
  };

  t.after(() => {
    prisma.document.updateMany = origUpdateMany;
    app.listen = origListen;
  });

  const startupPromise = startServer();
  // Yield to the event loop so startServer reaches the recovery await.
  await Promise.resolve();

  assert.deepEqual(events, ["recovery_started"]);

  releaseRecovery();
  const server = await startupPromise;
  assert.equal(server, fakeServer);
  assert.deepEqual(events, [
    "recovery_started",
    "recovery_finished",
    "listen_called",
  ]);
});

test("startServer exits with code 1 and does not listen when recovery fails", async (t) => {
  const origUpdateMany = prisma.document.updateMany;
  const origListen = app.listen;
  const origExit = process.exit;
  const origConsoleError = console.error;

  let listenCalled = false;
  let exitCode = null;
  const logged = [];

  prisma.document.updateMany = async () => {
    const err = new Error("postgres://secret-user:secret-pass@db/careerpilot");
    err.code = "P1001";
    throw err;
  };

  app.listen = () => {
    listenCalled = true;
    return { close() {} };
  };

  process.exit = (code) => {
    exitCode = code;
  };

  console.error = (...args) => {
    logged.push(args.join(" "));
  };

  t.after(() => {
    prisma.document.updateMany = origUpdateMany;
    app.listen = origListen;
    process.exit = origExit;
    console.error = origConsoleError;
  });

  const result = await startServer();
  assert.equal(result, null);
  assert.equal(listenCalled, false);
  assert.equal(exitCode, 1);

  const combinedLog = logged.join("\n");
  assert.equal(combinedLog.includes("P1001"), true);
  assert.equal(combinedLog.includes("secret-pass"), false);
  assert.equal(combinedLog.includes("postgres://"), false);
});
