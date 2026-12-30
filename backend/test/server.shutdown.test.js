const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SHUTDOWN_TIMEOUT_MS,
  createShutdownHandler,
} = require("../src/server");

function createFakeLogger() {
  const logs = [];
  const errors = [];
  return {
    logs,
    errors,
    log(...args) {
      logs.push(args.join(" "));
    },
    error(...args) {
      errors.push(args.join(" "));
    },
  };
}

function createFakeTimers() {
  let nextId = 1;
  const scheduled = [];
  const cleared = [];

  return {
    scheduled,
    cleared,
    setTimeoutFn(fn, delay) {
      const handle = {
        id: nextId++,
        fn,
        delay,
        unrefCalled: false,
        unref() {
          handle.unrefCalled = true;
        },
      };
      scheduled.push(handle);
      return handle;
    },
    clearTimeoutFn(handle) {
      cleared.push(handle);
    },
  };
}

test("successful shutdown closes HTTP server before disconnecting Prisma and exits 0", async () => {
  const events = [];
  const exitCodes = [];
  const logger = createFakeLogger();
  const timers = createFakeTimers();

  let resolveClose;
  const fakeServer = {
    close(callback) {
      events.push("server_close_started");
      resolveClose = () => {
        events.push("server_close_finished");
        callback();
      };
    },
  };

  const fakePrisma = {
    async $disconnect() {
      events.push("prisma_disconnect");
    },
  };

  const shutdown = createShutdownHandler(fakeServer, {
    prismaClient: fakePrisma,
    exit: (code) => {
      events.push(`exit_${code}`);
      exitCodes.push(code);
    },
    logger,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  });

  const shutdownPromise = shutdown("SIGTERM");
  assert.deepEqual(events, ["server_close_started"]);
  assert.equal(timers.scheduled.length, 1);
  assert.equal(timers.scheduled[0].delay, SHUTDOWN_TIMEOUT_MS);
  assert.equal(timers.scheduled[0].unrefCalled, true);

  resolveClose();
  await shutdownPromise;

  assert.deepEqual(events, [
    "server_close_started",
    "server_close_finished",
    "prisma_disconnect",
    "exit_0",
  ]);
  assert.deepEqual(exitCodes, [0]);
  assert.equal(timers.cleared.length, 1);
  assert.equal(timers.cleared[0], timers.scheduled[0]);
  assert.equal(logger.errors.length, 0);
});

test("duplicate SIGINT/SIGTERM calls execute shutdown only once", async () => {
  let closeCalls = 0;
  let disconnectCalls = 0;
  const exitCodes = [];
  const logger = createFakeLogger();
  const timers = createFakeTimers();

  let releaseClose;
  const fakeServer = {
    close(callback) {
      closeCalls += 1;
      releaseClose = callback;
    },
  };

  const fakePrisma = {
    async $disconnect() {
      disconnectCalls += 1;
    },
  };

  const shutdown = createShutdownHandler(fakeServer, {
    prismaClient: fakePrisma,
    exit: (code) => exitCodes.push(code),
    logger,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  });

  const first = shutdown("SIGINT");
  const second = shutdown("SIGTERM");
  const third = shutdown("SIGINT");

  releaseClose();
  await Promise.all([first, second, third]);

  assert.equal(closeCalls, 1);
  assert.equal(disconnectCalls, 1);
  assert.deepEqual(exitCodes, [0]);
  assert.equal(timers.scheduled.length, 1);
  assert.equal(timers.cleared.length, 1);
});

test("HTTP server close failure still disconnects Prisma, logs safe reason only, and exits 1", async () => {
  let disconnectCalls = 0;
  const exitCodes = [];
  const logger = createFakeLogger();
  const timers = createFakeTimers();

  const fakeServer = {
    close(callback) {
      const err = new Error("secret-host-or-credential-message");
      err.code = "ERR_SERVER_NOT_RUNNING";
      callback(err);
    },
  };

  const fakePrisma = {
    async $disconnect() {
      disconnectCalls += 1;
    },
  };

  const shutdown = createShutdownHandler(fakeServer, {
    prismaClient: fakePrisma,
    exit: (code) => exitCodes.push(code),
    logger,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  });

  await shutdown("SIGTERM");

  assert.equal(disconnectCalls, 1);
  assert.deepEqual(exitCodes, [1]);
  assert.equal(timers.cleared.length, 1);

  const errorOutput = logger.errors.join("\n");
  assert.equal(errorOutput.includes("ERR_SERVER_NOT_RUNNING"), true);
  assert.equal(errorOutput.includes("secret-host-or-credential-message"), false);
});

test("Prisma disconnect failure logs safe reason without leaking connection strings and exits 1", async () => {
  const exitCodes = [];
  const logger = createFakeLogger();
  const timers = createFakeTimers();

  const fakeServer = {
    close(callback) {
      callback();
    },
  };

  const fakePrisma = {
    async $disconnect() {
      const err = new Error("postgres://dbuser:supersecret@db.internal:5432/app");
      err.name = "PrismaClientKnownRequestError";
      throw err;
    },
  };

  const shutdown = createShutdownHandler(fakeServer, {
    prismaClient: fakePrisma,
    exit: (code) => exitCodes.push(code),
    logger,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  });

  await shutdown("SIGINT");

  assert.deepEqual(exitCodes, [1]);
  assert.equal(timers.cleared.length, 1);

  const errorOutput = logger.errors.join("\n");
  assert.equal(errorOutput.includes("PrismaClientKnownRequestError"), true);
  assert.equal(errorOutput.includes("supersecret"), false);
  assert.equal(errorOutput.includes("postgres://"), false);
});

test("forced shutdown timeout triggers exit 1 when server.close hangs", async () => {
  const exitCodes = [];
  const logger = createFakeLogger();
  const timers = createFakeTimers();

  const fakeServer = {
    close() {
      // Intentionally never invoke callback to simulate hung connections.
    },
  };

  const fakePrisma = {
    async $disconnect() {},
  };

  const shutdown = createShutdownHandler(fakeServer, {
    timeoutMs: 10_000,
    prismaClient: fakePrisma,
    exit: (code) => exitCodes.push(code),
    logger,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
  });

  // Start shutdown (remains pending while server.close hangs).
  shutdown("SIGTERM");

  assert.equal(timers.scheduled.length, 1);
  assert.equal(timers.scheduled[0].delay, 10_000);
  assert.equal(timers.scheduled[0].unrefCalled, true);
  assert.deepEqual(exitCodes, []);

  // Trigger the scheduled forced-shutdown timeout callback.
  timers.scheduled[0].fn();

  assert.deepEqual(exitCodes, [1]);
  assert.ok(
    logger.errors.some((line) => line.includes("timed out")),
    "Expected timeout error log"
  );
});

test("importing server.js does not register SIGINT or SIGTERM listeners", () => {
  // Requiring ../src/server at module top must not leave listeners attached
  // beyond anything the test runner itself registered.
  const sigintCount = process.listenerCount("SIGINT");
  const sigtermCount = process.listenerCount("SIGTERM");

  const reloadedPath = require.resolve("../src/server");
  delete require.cache[reloadedPath];
  require("../src/server");

  assert.equal(process.listenerCount("SIGINT"), sigintCount);
  assert.equal(process.listenerCount("SIGTERM"), sigtermCount);
});
