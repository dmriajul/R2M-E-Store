import assert from "node:assert/strict";
import { test } from "node:test";

let sequence = 0;

async function loadHealth(
  context: import("node:test").TestContext,
  requireDatabase: (query: (db: { order: { findFirst(args: unknown): Promise<unknown> } }) => Promise<unknown>) => Promise<unknown>,
  getPrismaErrorCode: (error: unknown) => string | null,
) {
  context.mock.module("../lib/prisma", {
    namedExports: { requireDatabase, getPrismaErrorCode, isDatabaseConfigured: () => true },
  });
  sequence += 1;
  return import(`../lib/system-health-database?health-test=${sequence}`);
}

test("live database probe returns latency and caches a successful query", async (context) => {
  let calls = 0;
  const health = await loadHealth(context, async (query) => {
    calls += 1;
    await query({ order: { findFirst: async (args) => { assert.deepEqual(args, { select: { id: true, paymentTransactionId: true, paymentSenderNumber: true } }); return { id: "order-id" }; } } });
  }, () => null);

  const first = await health.getDatabaseHealth();
  const second = await health.getDatabaseHealth();

  assert.equal(first.status, "connected");
  assert.equal(first.errorCode, null);
  assert.equal(typeof first.latencyMs, "number");
  assert.equal(second, first);
  assert.equal(calls, 1);
});

test("connection-pool and schema errors are classified without exposing raw errors", async (context) => {
  const secret = "postgresql://user:private-password@db.example/store";
  const health = await loadHealth(context, async () => {
    throw Object.assign(new Error(secret), { code: "P2024" });
  }, (error) => (error as { code?: string }).code ?? null);

  const result = await health.getDatabaseHealth();
  assert.equal(result.status, "unavailable");
  assert.equal(result.errorCode, "P2024");
  assert.match(result.detail, /connection pool/i);
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("schema mismatch is distinguished from a connection failure", async (context) => {
  const health = await loadHealth(context, async () => {
    throw Object.assign(new Error("private database detail"), { code: "P2022" });
  }, (error) => (error as { code?: string }).code ?? null);

  const result = await health.getDatabaseHealth();
  assert.equal(result.status, "degraded");
  assert.equal(result.errorCode, "P2022");
  assert.match(result.detail, /schema columns are missing/i);
});

test("concurrent requests share one live database query", async (context) => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const health = await loadHealth(context, async (query) => {
    calls += 1;
    await gate;
    await query({ order: { findFirst: async () => ({ id: "order-id" }) } });
  }, () => null);

  const first = health.getDatabaseHealth();
  const second = health.getDatabaseHealth();
  release();
  const [a, b] = await Promise.all([first, second]);

  assert.equal(calls, 1);
  assert.equal(a.status, "connected");
  assert.equal(b, a);
});
