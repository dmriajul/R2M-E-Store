// NEVER uses DATABASE_URL. Disabled unless BOTH the explicit CLI approval and a
// dedicated disposable local target are supplied. No test here runs in npm test.
// Future authorized run only:
//   node tests/payment-evidence-postgres.integration.mjs --allow-disposable-postgres
// Requires MUKRA_PR54_DISPOSABLE_DATABASE_URL, psql, a dedicated non-superuser
// mukra_pr54_test role and a disposable database mukra_pr54_disposable_<suffix>.
// Catalog/migration + PostgreSQL SSI contract tests, NOT a Next/Prisma E2E test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const enabled = process.argv.includes("--allow-disposable-postgres");
const migration = readFileSync(new URL("../prisma/changes/20261204_order_payment_evidence.sql", import.meta.url), "utf8");

function disposableTarget() {
  let url;
  try { url = new URL(process.env.MUKRA_PR54_DISPOSABLE_DATABASE_URL ?? ""); }
  catch { throw new Error("An explicit disposable PostgreSQL target is required (value suppressed)"); }
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol), "PostgreSQL protocol required");
  assert.ok(["127.0.0.1", "[::1]"].includes(url.hostname), "Only explicit loopback IPs are allowed");
  assert.ok(url.port && url.port !== "5432", "Dedicated non-default local port required");
  assert.match(url.pathname, /^\/mukra_pr54_disposable_[a-z0-9_]+$/, "Disposable database name required");
  assert.equal(decodeURIComponent(url.username), "mukra_pr54_test", "Dedicated non-superuser test role required");
  assert.equal(url.search, "", "Connection query/options/service overrides are forbidden");
  assert.equal(url.hash, "", "URL fragments are forbidden");
  if (process.env.DATABASE_URL) {
    let app;
    try { app = new URL(process.env.DATABASE_URL); } catch { throw new Error("Cannot establish isolation from application target"); }
    assert.ok(app.hostname !== url.hostname || (app.port || "5432") !== url.port || app.pathname !== url.pathname,
      "Disposable target must not be the application target");
  }
  // Whitelist child environment; do not inherit PGHOSTADDR, PGSERVICE,
  // PGOPTIONS, .psqlrc or any application/provider configuration.
  return {
    PATH: process.env.PATH ?? "", HOME: "/nonexistent-pr54-test-home",
    PGHOST: url.hostname.replace(/^\[|\]$/g, ""), PGPORT: url.port,
    PGDATABASE: url.pathname.slice(1), PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: "disable", PGCONNECT_TIMEOUT: "5",
  };
}
const args = ["-X", "-w", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
function psql(env, sql, success = true) {
  const result = spawnSync("psql", args, { env, input: sql, encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024 });
  assert.equal(Boolean(result.error), false, "psql unavailable or timed out (details suppressed)");
  if (success) assert.equal(result.status, 0, "Disposable SQL failed (driver output suppressed)");
  else assert.notEqual(result.status, 0, "Incompatible catalog object was unexpectedly accepted");
  return result.stdout.trim();
}

// Phase-one markers ensure BOTH SERIALIZABLE snapshots have read the predicate
// before either writer is released. No sleep-based claim of concurrency proof.
function overlappingTransaction(env, schema, trx, reference, stockId) {
  const child = spawn("psql", args, { env, stdio: ["pipe", "pipe", "pipe"] });
  let output = "", errors = "", readyResolve, readyReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const timer = setTimeout(() => { child.kill(); readyReject(new Error("Disposable transaction timed out")); }, 10000);
  child.stdout.on("data", (chunk) => { output += chunk; if (output.includes("PR54_READY")) readyResolve(); });
  child.stderr.on("data", (chunk) => { errors += chunk; });
  child.on("error", () => readyReject(new Error("psql could not start")));
  const exited = new Promise((resolve) => child.on("close", (code) => {
    clearTimeout(timer); readyReject(new Error("Transaction exited before barrier"));
    resolve({ code, serializationFailure: /40001|40P01/.test(errors) });
  }));
  // All identifiers and values below are generated constants, never user input.
  child.stdin.write(`\\set VERBOSITY sqlstate\nBEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT count(*) FROM ${schema}."Order" WHERE "paymentRef" = '${reference}';
SELECT 'PR54_READY';\n`);
  return { ready, exited, finish: () => child.stdin.end(`
UPDATE ${schema}."Stock" SET quantity = quantity - 1 WHERE id = ${stockId} AND quantity > 0;
INSERT INTO ${schema}."Order" ("paymentRef", "paymentTransactionId") VALUES ('${reference}', '${trx}');
COMMIT;\n`), cancel: () => child.kill() };
}

test("PR54 disposable PostgreSQL migration/SSI contracts", {
  skip: !enabled && "Explicit disposable-target approval absent; NO database connection or SQL execution",
}, async (t) => {
  const env = disposableTarget();
  assert.equal(psql(env, "SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = current_user;"), "f", "Test role must not be privileged");
  async function fixture(run) {
    const schema = `pr54_${randomUUID().replaceAll("-", "")}`;
    psql(env, `CREATE SCHEMA ${schema}; CREATE TABLE ${schema}."Order" (id bigserial PRIMARY KEY, "paymentRef" text);`);
    const apply = (success = true) => psql(env, `SET mukra.payment_evidence_schema = '${schema}';\n${migration}`, success);
    try { await run(schema, apply); }
    finally { psql(env, `DROP SCHEMA ${schema} CASCADE;`); }
  }
  await t.test("clean apply/rerun preserves legacy rows and multiple NULL TrxIDs", () => fixture(async (s, apply) => {
    psql(env, `INSERT INTO ${s}."Order" ("paymentRef") VALUES ('legacy');`);
    apply(); apply();
    psql(env, `INSERT INTO ${s}."Order" ("paymentTransactionId") VALUES (NULL), (NULL), ('UNIQUE123');`);
    assert.equal(psql(env, `SELECT count(*) FROM ${s}."Order";`), "4");
    psql(env, `INSERT INTO ${s}."Order" ("paymentTransactionId") VALUES ('UNIQUE123');`, false);
  }));
  await t.test("same-name constraint on unrelated table cannot suppress target constraint", () => fixture(async (s, apply) => {
    psql(env, `CREATE TABLE ${s}.other (n int CONSTRAINT "Order_paymentTransactionId_normalized_chk" CHECK (n > 0));`);
    apply();
    psql(env, `INSERT INTO ${s}."Order" ("paymentTransactionId") VALUES ('bad');`, false);
  }));
  for (const [name, setup] of [
    ["wrong column type", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" integer`],
    ["wrong check expression", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" text; ALTER TABLE SCHEMA."Order" ADD CONSTRAINT "Order_paymentTransactionId_normalized_chk" CHECK (true)`],
    ["unvalidated check", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" text; ALTER TABLE SCHEMA."Order" ADD CONSTRAINT "Order_paymentTransactionId_normalized_chk" CHECK ("paymentTransactionId" IS NULL OR "paymentTransactionId" ~ '^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$') NOT VALID`],
    ["same-name non-index", `CREATE TABLE SCHEMA."Order_paymentTransactionId_key" (n int)`],
    ["non-unique index", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" text; CREATE INDEX "Order_paymentTransactionId_key" ON SCHEMA."Order" ("paymentTransactionId")`],
    ["wrong index column", `CREATE UNIQUE INDEX "Order_paymentTransactionId_key" ON SCHEMA."Order" (id)`],
    ["wrong index table", `CREATE TABLE SCHEMA.other (n int); CREATE UNIQUE INDEX "Order_paymentTransactionId_key" ON SCHEMA.other (n)`],
    ["partial index", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" text; CREATE UNIQUE INDEX "Order_paymentTransactionId_key" ON SCHEMA."Order" ("paymentTransactionId") WHERE "paymentTransactionId" IS NOT NULL`],
    ["expression index", `CREATE UNIQUE INDEX "Order_paymentTransactionId_key" ON SCHEMA."Order" (lower("paymentRef"))`],
    ["equivalent differently named index", `ALTER TABLE SCHEMA."Order" ADD COLUMN "paymentTransactionId" text; CREATE UNIQUE INDEX different_name ON SCHEMA."Order" ("paymentTransactionId")`],
  ]) {
    await t.test(`rejects ${name} and rolls back added sender column`, () => fixture(async (s, apply) => {
      psql(env, setup.replaceAll("SCHEMA", s) + ";"); apply(false);
      assert.equal(psql(env, `SELECT count(*) FROM pg_attribute WHERE attrelid = '${s}."Order"'::regclass AND attname = 'paymentSenderNumber' AND NOT attisdropped;`), "0");
    }));
  }
  await t.test("missing explicit schema fails instead of using search_path", () => fixture(async (s) => {
    psql(env, `SET search_path = ${s};\n${migration}`, false);
  }));
  await t.test("overlapping SSI claim aborts one writer and rolls back stock", () => fixture(async (s, apply) => {
    apply(); psql(env, `CREATE TABLE ${s}."Stock" (id int PRIMARY KEY, quantity int); INSERT INTO ${s}."Stock" VALUES (1, 10), (2, 10);`);
    // Distinct stock rows and TrxIDs avoid manufacturing the abort through
    // a stock-row collision or uniqueness violation: the evidence predicate
    // is what both snapshots read and both inserts would violate.
    const transactions = [overlappingTransaction(env, s, "TRXONE123", "same-ref", 1), overlappingTransaction(env, s, "TRXTWO123", "same-ref", 2)];
    try {
      await Promise.all(transactions.map((tx) => tx.ready)); transactions.forEach((tx) => tx.finish());
      const results = await Promise.all(transactions.map((tx) => tx.exited));
      assert.equal(results.filter((result) => result.code === 0).length, 1);
      assert.equal(results.filter((result) => result.code !== 0 && result.serializationFailure).length, 1);
      assert.equal(psql(env, `SELECT sum(quantity) FROM ${s}."Stock";`), "19");
      assert.equal(psql(env, `SELECT count(*) FROM ${s}."Order";`), "1");
    } finally { transactions.forEach((tx) => tx.cancel()); }
  }));
});
