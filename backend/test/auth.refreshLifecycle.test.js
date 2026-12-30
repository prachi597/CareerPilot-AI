const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { prisma } = require("../src/lib/prisma");
const {
  ROTATION_REUSE_GRACE_MS,
  createUserSession,
  refreshUserSession,
  logoutUser,
} = require("../src/modules/auth/auth.service");
const { hashRefreshToken } = require("../src/utils/tokens");

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makeUser(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    fullName: "Prachi Student",
    email: "student@example.com",
    createdAt: new Date("2026-12-01T08:00:00.000Z"),
    ...overrides,
  };
}

function cloneRow(row) {
  return {
    ...row,
    expiresAt: row.expiresAt instanceof Date ? new Date(row.expiresAt) : row.expiresAt,
    revokedAt: row.revokedAt instanceof Date ? new Date(row.revokedAt) : row.revokedAt,
    createdAt: row.createdAt instanceof Date ? new Date(row.createdAt) : row.createdAt,
  };
}

function pickFields(row, select) {
  if (!select) {
    return cloneRow(row);
  }
  const picked = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled) {
      picked[key] = row[key];
    }
  }
  return picked;
}

function matchesWhere(row, where) {
  if (!where) {
    return true;
  }
  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) {
      continue;
    }
    if (condition === null) {
      if (row[key] !== null) {
        return false;
      }
      continue;
    }
    if (typeof condition === "object" && !(condition instanceof Date)) {
      if (condition.gt instanceof Date) {
        if (!(row[key] instanceof Date) || row[key].getTime() <= condition.gt.getTime()) {
          return false;
        }
        continue;
      }
    }
    if (row[key] !== condition) {
      return false;
    }
  }
  return true;
}

function createTransactionalRefreshStore(users = [], initialTokens = []) {
  const userMap = new Map(users.map((user) => [user.id, { ...user }]));
  let rows = new Map(initialTokens.map((row) => [row.id, cloneRow(row)]));
  const txHistory = [];

  function makeOperations(getTargetRows, hooks = {}) {
    return {
      async create({ data, select }) {
        const targetRows = getTargetRows();
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          userId: data.userId,
          familyId: data.familyId,
          tokenHash: data.tokenHash,
          replacedByTokenId: data.replacedByTokenId ?? null,
          expiresAt: new Date(data.expiresAt),
          revokedAt: data.revokedAt ? new Date(data.revokedAt) : null,
          createdAt: new Date(),
        };
        if (hooks.onCreate) {
          hooks.onCreate(record);
        }
        targetRows.set(id, record);
        return pickFields(record, select);
      },

      async findUnique({ where, include, select }) {
        const targetRows = getTargetRows();
        let found = null;
        if (where.id !== undefined) {
          found = targetRows.get(where.id) || null;
        } else if (where.tokenHash !== undefined) {
          for (const row of targetRows.values()) {
            if (row.tokenHash === where.tokenHash) {
              found = row;
              break;
            }
          }
        }
        if (!found) {
          return null;
        }
        if (include?.user) {
          const user = userMap.get(found.userId);
          return {
            ...cloneRow(found),
            user: user ? pickFields(user, include.user.select) : null,
          };
        }
        return pickFields(found, select);
      },

      async updateMany({ where, data }) {
        const targetRows = getTargetRows();
        if (hooks.onUpdateMany) {
          const override = await hooks.onUpdateMany({ where, data, targetRows });
          if (override !== undefined) {
            return override;
          }
        }
        let count = 0;
        for (const row of targetRows.values()) {
          if (matchesWhere(row, where)) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return { count };
      },
    };
  }

  return {
    get rows() {
      return rows;
    },
    txHistory,
    findByHash(tokenHash) {
      for (const row of rows.values()) {
        if (row.tokenHash === tokenHash) {
          return row;
        }
      }
      return null;
    },
    install(t, hooks = {}) {
      const origCreate = prisma.refreshToken.create;
      const origFindUnique = prisma.refreshToken.findUnique;
      const origUpdateMany = prisma.refreshToken.updateMany;
      const origTransaction = prisma.$transaction;

      const rootOps = makeOperations(() => rows, hooks);
      prisma.refreshToken.create = rootOps.create;
      prisma.refreshToken.findUnique = rootOps.findUnique;
      prisma.refreshToken.updateMany = rootOps.updateMany;

      prisma.$transaction = async (callback) => {
        const snapshot = new Map(
          Array.from(rows.entries(), ([id, row]) => [id, cloneRow(row)])
        );
        const txOps = makeOperations(() => snapshot, hooks);
        try {
          const result = await callback({ refreshToken: txOps });
          // Commit snapshot only when callback resolves without throwing.
          rows = snapshot;
          txHistory.push({ outcome: "committed" });
          return result;
        } catch (error) {
          // Roll back all writes performed inside the failed transaction.
          txHistory.push({ outcome: "rolled_back", errorCode: error?.code });
          throw error;
        }
      };

      t.after(() => {
        prisma.refreshToken.create = origCreate;
        prisma.refreshToken.findUnique = origFindUnique;
        prisma.refreshToken.updateMany = origUpdateMany;
        prisma.$transaction = origTransaction;
      });
    },
  };
}

function assertInvalidRefreshError(error) {
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, "invalid_refresh_token");
  assert.equal(error.message, "Invalid or expired refresh token.");
  return true;
}

test("Scenario 1: createUserSession creates a unique UUID familyId with null replacedByTokenId", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const sessionA = await createUserSession(user);
  const sessionB = await createUserSession(user);

  const rowA = store.findByHash(hashRefreshToken(sessionA.refreshToken));
  const rowB = store.findByHash(hashRefreshToken(sessionB.refreshToken));

  assert.ok(rowA && rowB);
  assert.match(rowA.familyId, UUID_REGEX);
  assert.match(rowB.familyId, UUID_REGEX);
  assert.notEqual(rowA.familyId, rowB.familyId);
  assert.equal(rowA.replacedByTokenId, null);
  assert.equal(rowB.replacedByTokenId, null);
  assert.equal(rowA.revokedAt, null);
  assert.equal(rowB.revokedAt, null);
  assert.equal(typeof sessionA.accessToken, "string");
});

test("Scenario 2: normal rotation preserves familyId and links old token to replacement", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const initial = await createUserSession(user);
  const oldRowBefore = store.findByHash(hashRefreshToken(initial.refreshToken));

  const rotated = await refreshUserSession(initial.refreshToken);

  const oldRowAfter = store.rows.get(oldRowBefore.id);
  const newRow = store.findByHash(hashRefreshToken(rotated.refreshToken));

  assert.ok(newRow);
  assert.notEqual(rotated.refreshToken, initial.refreshToken);
  assert.equal(newRow.familyId, oldRowBefore.familyId);
  assert.equal(newRow.revokedAt, null);
  assert.equal(newRow.replacedByTokenId, null);
  assert.ok(oldRowAfter.revokedAt instanceof Date);
  assert.equal(oldRowAfter.replacedByTokenId, newRow.id);
  assert.deepEqual(rotated.user, user);
  assert.equal(store.txHistory.at(-1).outcome, "committed");
});

test("Scenario 3: replaying a rotated token after grace window commits family revocation and preserves second device", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const deviceA = await createUserSession(user);
  const deviceB = await createUserSession(user);

  const rotatedA = await refreshUserSession(deviceA.refreshToken);
  const oldRowA = store.findByHash(hashRefreshToken(deviceA.refreshToken));
  const activeRowA = store.findByHash(hashRefreshToken(rotatedA.refreshToken));
  const activeRowB = store.findByHash(hashRefreshToken(deviceB.refreshToken));

  // Push revocation timestamp past the configured grace window.
  oldRowA.revokedAt = new Date(Date.now() - ROTATION_REUSE_GRACE_MS - 1_000);

  const txCountBeforeReplay = store.txHistory.length;
  await assert.rejects(
    () => refreshUserSession(deviceA.refreshToken),
    assertInvalidRefreshError
  );

  // Transaction MUST have committed so the revocation persists before 401.
  assert.equal(store.txHistory.length, txCountBeforeReplay + 1);
  assert.equal(store.txHistory.at(-1).outcome, "committed");

  assert.ok(store.rows.get(activeRowA.id).revokedAt instanceof Date);
  assert.equal(store.rows.get(activeRowB.id).revokedAt, null);

  // Compromised family's replacement token is now rejected.
  await assert.rejects(
    () => refreshUserSession(rotatedA.refreshToken),
    assertInvalidRefreshError
  );

  // Second device remains usable.
  const rotatedB = await refreshUserSession(deviceB.refreshToken);
  assert.equal(typeof rotatedB.accessToken, "string");
  assert.equal(
    store.findByHash(hashRefreshToken(rotatedB.refreshToken)).familyId,
    activeRowB.familyId
  );
});

test("Scenario 4: replaying a rotated token within grace window rejects with 401 without revoking the family", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const deviceA = await createUserSession(user);
  const rotatedA = await refreshUserSession(deviceA.refreshToken);
  const oldRowA = store.findByHash(hashRefreshToken(deviceA.refreshToken));
  const activeRowA = store.findByHash(hashRefreshToken(rotatedA.refreshToken));

  // Explicitly ensure elapsed time is within ROTATION_REUSE_GRACE_MS.
  oldRowA.revokedAt = new Date(Date.now() - 1_000);
  const rowCountBefore = store.rows.size;

  await assert.rejects(
    () => refreshUserSession(deviceA.refreshToken),
    assertInvalidRefreshError
  );

  assert.equal(store.rows.size, rowCountBefore);
  assert.equal(store.rows.get(activeRowA.id).revokedAt, null);

  // Active replacement token from Tab A continues to rotate normally.
  const nextA = await refreshUserSession(rotatedA.refreshToken);
  assert.equal(typeof nextA.accessToken, "string");
});

test("Scenario 5: replaying a logged-out token does not revoke other devices", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const deviceA = await createUserSession(user);
  const deviceB = await createUserSession(user);
  const rowB = store.findByHash(hashRefreshToken(deviceB.refreshToken));

  await logoutUser(deviceA.refreshToken);

  const rowA = store.findByHash(hashRefreshToken(deviceA.refreshToken));
  assert.ok(rowA.revokedAt instanceof Date);
  assert.equal(rowA.replacedByTokenId, null);

  // Simulate replay well after grace window.
  rowA.revokedAt = new Date(Date.now() - ROTATION_REUSE_GRACE_MS - 60_000);

  await assert.rejects(
    () => refreshUserSession(deviceA.refreshToken),
    assertInvalidRefreshError
  );

  assert.equal(store.rows.get(rowB.id).revokedAt, null);
});

test("Scenario 6: logout revokes only the matching device family and handles null lookup safely", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const deviceA = await createUserSession(user);
  const deviceB = await createUserSession(user);
  const rotatedA = await refreshUserSession(deviceA.refreshToken);

  const rowA2 = store.findByHash(hashRefreshToken(rotatedA.refreshToken));
  const rowB = store.findByHash(hashRefreshToken(deviceB.refreshToken));

  // Unknown token and empty input are safe no-ops.
  await logoutUser("nonexistent-token");
  await logoutUser("");
  await logoutUser(undefined);
  assert.equal(store.rows.get(rowA2.id).revokedAt, null);
  assert.equal(store.rows.get(rowB.id).revokedAt, null);

  // Logout using device A's current token revokes device A's family only.
  await logoutUser(rotatedA.refreshToken);
  assert.ok(store.rows.get(rowA2.id).revokedAt instanceof Date);
  assert.equal(store.rows.get(rowA2.id).replacedByTokenId, null);
  assert.equal(store.rows.get(rowB.id).revokedAt, null);
});

test("Scenario 7: concurrent refresh race rolls back losing replacement token and leaves no orphan", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  const initialToken = "initial-shared-refresh-token";
  const initialRow = {
    id: crypto.randomUUID(),
    userId: user.id,
    familyId: crypto.randomUUID(),
    tokenHash: hashRefreshToken(initialToken),
    replacedByTokenId: null,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    revokedAt: null,
    createdAt: new Date(),
  };
  store.rows.set(initialRow.id, initialRow);

  // Simulate another request having revoked initialRow between findUnique and updateMany.
  store.install(t, {
    onUpdateMany: async () => ({ count: 0 }),
  });

  const rowsBefore = store.rows.size;
  await assert.rejects(
    () => refreshUserSession(initialToken),
    assertInvalidRefreshError
  );

  assert.equal(store.txHistory.at(-1).outcome, "rolled_back");
  assert.equal(store.rows.size, rowsBefore);
});

test("Scenario 7b: Prisma P2034 write conflict maps safely to 401 invalid_refresh_token", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const origTransaction = prisma.$transaction;
  prisma.$transaction = async () => {
    const err = new Error("Transaction failed due to a write conflict or a deadlock.");
    err.code = "P2034";
    throw err;
  };
  t.after(() => {
    prisma.$transaction = origTransaction;
  });

  await assert.rejects(
    () => refreshUserSession("any-refresh-token"),
    assertInvalidRefreshError
  );
});

test("Scenario 8: unknown and expired tokens return 401 without revoking any family", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const activeSession = await createUserSession(user);
  const activeRow = store.findByHash(hashRefreshToken(activeSession.refreshToken));

  const expiredToken = "expired-refresh-token";
  store.rows.set(crypto.randomUUID(), {
    id: crypto.randomUUID(),
    userId: user.id,
    familyId: activeRow.familyId,
    tokenHash: hashRefreshToken(expiredToken),
    replacedByTokenId: null,
    expiresAt: new Date(Date.now() - 1_000),
    revokedAt: null,
    createdAt: new Date(Date.now() - 10_000),
  });

  await assert.rejects(
    () => refreshUserSession("does-not-exist"),
    assertInvalidRefreshError
  );
  await assert.rejects(
    () => refreshUserSession(expiredToken),
    assertInvalidRefreshError
  );
  await assert.rejects(() => refreshUserSession(""), assertInvalidRefreshError);
  await assert.rejects(() => refreshUserSession(null), assertInvalidRefreshError);

  assert.equal(store.rows.get(activeRow.id).revokedAt, null);
});

test("Scenario 9: preserves existing rotation response shape and error contract", async (t) => {
  const user = makeUser();
  const store = createTransactionalRefreshStore([user]);
  store.install(t);

  const session = await createUserSession(user);
  assert.deepEqual(Object.keys(session).sort(), ["accessToken", "refreshToken"]);

  const rotated = await refreshUserSession(session.refreshToken);
  assert.deepEqual(Object.keys(rotated).sort(), [
    "accessToken",
    "refreshToken",
    "user",
  ]);
  assert.deepEqual(rotated.user, user);
  assert.equal("passwordHash" in rotated.user, false);
});
