const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { app } = require("../src/app");
const { prisma } = require("../src/lib/prisma");

test("GET /health reports a live database", async () => {
  const response = await request(app).get("/health");

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    status: "ok",
    service: "careerpilot-api",
    database: "up",
  });
});

test.after(async () => {
  await prisma.$disconnect();
});
