/**
 * System Health & Alerts — lib/alert.ts (raise/persist), lib/data/system-alerts.ts
 * (list/resolve), RBAC wiring and the SUPER_ADMIN-only page/action.
 *
 * The database is an in-memory `SystemAlert` double that models the unique
 * `fingerprint` index and atomic updates; this proves the app-side contract
 * (one atomic upsert per occurrence, conditional resolve), not PostgreSQL itself.
 */
import assert from "node:assert/strict";
import { afterEach, test, type TestContext } from "node:test";
import type { PrismaDelegate, PrismaLikeClient } from "../lib/prisma";
import type * as AlertModule from "../lib/alert";
import type * as SystemAlertsModule from "../lib/data/system-alerts";
import type * as AlertActionsModule from "../app/admin/alerts/actions";

const originalEnv = { ...process.env };
const scope = globalThis as typeof globalThis & {
  prisma?: PrismaLikeClient;
  prismaUnavailable?: boolean;
};
const TEST_DATABASE_URL = "postgresql://alerts:test@db.invalid:5432/alerts";

afterEach(() => {
  process.env = { ...originalEnv };
  delete scope.prisma;
  delete scope.prismaUnavailable;
});

/* -------------------------------------------------------------------------- */
/*  Doubles                                                                   */
/* -------------------------------------------------------------------------- */

interface AlertRow {
  id: string;
  fingerprint: string;
  module: string;
  code: string;
  severity: string;
  message: string;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  lastCorrelationId: string | null;
  resolved: boolean;
  resolvedAt: Date | null;
  resolvedById: string | null;
}

type Data = Record<string, unknown>;

function prismaError(code: string): Error {
  return Object.assign(new Error(`synthetic ${code} PRIVATE-DETAIL postgresql://user:secret@host`), { code });
}

/** Applies a Prisma-style `data` object (supports `{ increment }`). */
function apply(row: AlertRow, data: Data): void {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === "object" && !(value instanceof Date) && "increment" in value) {
      (row as unknown as Data)[key] = (row as unknown as Record<string, number>)[key]! + (value as { increment: number }).increment;
    } else {
      (row as unknown as Data)[key] = value;
    }
  }
}

function matches(row: AlertRow, where: Data): boolean {
  return Object.entries(where).every(([key, value]) => {
    const actual = (row as unknown as Data)[key];
    if (value instanceof Date) return actual instanceof Date && actual.getTime() === value.getTime();
    return actual === value;
  });
}

function createAlertTable() {
  const rows = new Map<string, AlertRow>(); // keyed by fingerprint — the unique index
  const calls = { upsert: 0, updateMany: 0, findMany: 0, findUnique: 0, writes: [] as Data[] };
  let seq = 0;
  const hooks: { beforeUpsert?: () => Promise<void> | void; upsertError?: () => Error | undefined } = {};

  const delegate = {
    async upsert(args: unknown) {
      calls.upsert += 1;
      const { where, create, update } = args as { where: { fingerprint: string }; create: Data; update: Data };
      calls.writes.push(create, update);
      await hooks.beforeUpsert?.();
      const error = hooks.upsertError?.();
      if (error) throw error;
      // Native INSERT … ON CONFLICT DO UPDATE: atomic in one step.
      const existing = rows.get(where.fingerprint);
      if (existing) {
        apply(existing, update);
        return { id: existing.id };
      }
      seq += 1;
      const row: AlertRow = {
        id: `alert_${seq}`,
        resolved: false,
        resolvedAt: null,
        resolvedById: null,
        lastCorrelationId: null,
        count: 1,
        ...(create as Partial<AlertRow>),
      } as AlertRow;
      rows.set(row.fingerprint, row);
      return { id: row.id };
    },
    async updateMany(args: unknown) {
      calls.updateMany += 1;
      const { where, data } = args as { where: Data; data: Data };
      calls.writes.push(data);
      let count = 0;
      for (const row of rows.values()) {
        if (matches(row, where)) {
          apply(row, data);
          count += 1;
        }
      }
      return { count };
    },
    async findMany(args?: unknown) {
      calls.findMany += 1;
      const where = ((args ?? {}) as { where?: Data }).where ?? {};
      return [...rows.values()].filter((row) => matches(row, where)).map((row) => ({ ...row }));
    },
    async findUnique(args: unknown) {
      calls.findUnique += 1;
      const { where } = args as { where: { id: string } };
      const row = [...rows.values()].find((entry) => entry.id === where.id);
      return row ? { ...row } : null;
    },
  };
  return { rows, calls, hooks, delegate: delegate as unknown as PrismaDelegate };
}

function installClient(systemAlert?: PrismaDelegate): void {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  delete scope.prismaUnavailable;
  scope.prisma = { systemAlert } as unknown as PrismaLikeClient;
}

function captureConsole(context: TestContext) {
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];
  context.mock.method(console, "warn", (...args: unknown[]) => { warnings.push(args); });
  context.mock.method(console, "error", (...args: unknown[]) => { errors.push(args); });
  return { warnings, errors, all: () => [...warnings, ...errors] };
}

let alertSeq = 0;
/** Loads a fresh lib/alert.ts whose `deferAfter` queues tasks for the test to run. */
async function loadAlert(context: TestContext, options: { deferThrows?: boolean } = {}) {
  const tasks: Array<() => Promise<void>> = [];
  context.mock.module("../lib/defer", {
    namedExports: {
      deferAfter: (task: () => Promise<void>) => {
        if (options.deferThrows) throw new Error("after() scheduling failed");
        tasks.push(task);
      },
    },
  });
  alertSeq += 1;
  const alert = (await import(`../lib/alert?bust=${alertSeq}`)) as typeof AlertModule;
  const runTasks = async () => {
    while (tasks.length > 0) await tasks.shift()!();
  };
  return { alert, tasks, runTasks };
}

/**
 * Loads `count` independent lib/alert.ts module instances — each with its own
 * module state, like separate serverless instances — sharing one table and one
 * queue of deferred tasks (one mock per test; node:test cannot re-mock).
 */
async function loadAlertInstances(context: TestContext, count: number) {
  const tasks: Array<() => Promise<void>> = [];
  context.mock.module("../lib/defer", {
    namedExports: { deferAfter: (task: () => Promise<void>) => { tasks.push(task); } },
  });
  const instances: Array<typeof AlertModule> = [];
  for (let index = 0; index < count; index += 1) {
    alertSeq += 1;
    instances.push((await import(`../lib/alert?bust=${alertSeq}`)) as typeof AlertModule);
  }
  /** Starts every queued task at once and waits for all — truly concurrent writes. */
  const runConcurrently = async () => { await Promise.all(tasks.splice(0).map((task) => task())); };
  return { instances, tasks, runConcurrently };
}

/** Yields to the event loop so concurrently started writes interleave. */
const interleave = () => new Promise<void>((resolve) => setImmediate(resolve));

let dataSeq = 0;
async function loadSystemAlerts() {
  dataSeq += 1;
  return (await import(`../lib/data/system-alerts?bust=${dataSeq}`)) as typeof SystemAlertsModule;
}

function unpersisted(lines: unknown[][]) {
  return lines
    .map((args) => args[1] as { event?: string; reason?: string; code?: string } | undefined)
    .filter((line) => line?.event === "system_alert_unpersisted");
}

/* -------------------------------------------------------------------------- */
/*  Registry & sanitization                                                   */
/* -------------------------------------------------------------------------- */

test("registry: fixed codes satisfy the SQL CHECK shapes and carry no runtime placeholders", async (context) => {
  const { alert } = await loadAlert(context);
  for (const [code, definition] of Object.entries(alert.SYSTEM_ALERTS)) {
    assert.match(code, /^[A-Z][A-Z0-9_]{2,63}$/);
    assert.match(definition.module, /^[a-z]{2,32}$/);
    assert.ok(definition.message.length >= 1 && definition.message.length <= 300, code);
    assert.doesNotMatch(definition.message, /\$\{|\{\w+\}|%s/);
    assert.ok(["INFO", "WARNING", "CRITICAL"].includes(definition.severity));
    assert.equal(alert.systemAlertFingerprint(code as AlertModule.SystemAlertCode), `${definition.module}.${code}`);
  }
  // Database outages and missing legacy local screenshots are log-only, and the
  // latter is never CRITICAL.
  assert.equal(alert.SYSTEM_ALERTS.DATABASE_UNAVAILABLE.persist, false);
  assert.equal(alert.SYSTEM_ALERTS.PAYMENT_EVIDENCE_LOCAL_FILE_MISSING.persist, false);
  assert.equal(alert.SYSTEM_ALERTS.PAYMENT_EVIDENCE_LOCAL_FILE_MISSING.severity, "INFO");
  assert.equal(alert.SYSTEM_ALERTS.PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE.severity, "CRITICAL");
});

test("sanitization: only server-generated hex/UUID correlation ids pass; anything else is replaced", async (context) => {
  const { alert } = await loadAlert(context);
  const uuid = "3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b";
  assert.equal(alert.sanitizeCorrelationId(uuid), uuid);
  assert.equal(alert.sanitizeCorrelationId("A".repeat(32)), "a".repeat(32));
  for (const hostile of ["LL-2026-12345", "TRX8XK2LQ9", "+8801711223344", "x\nINJECTED", "https://res.cloudinary.com/x", `${uuid} `, 42, null, undefined, {}]) {
    const result = alert.sanitizeCorrelationId(hostile);
    assert.match(result, /^[a-f0-9]{32}$/);
    assert.notEqual(result, hostile);
  }
});

test("sanitization: the log line and stored row hold only registry fields and a safe correlation id", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const { alert, runTasks } = await loadAlert(context);
  const canary = "PRIVATE-TRX-SENDER-01711223344-SIGNED-URL-TOKEN";

  alert.raiseSystemAlert("CHECKOUT_ORDER_PERSISTENCE_FAILED", { correlationId: canary });
  await runTasks();

  assert.equal(logs.errors.length, 1); // CRITICAL → console.error
  const [prefix, line] = logs.errors[0] as [string, Record<string, unknown>];
  assert.equal(prefix, "[system-alert]");
  assert.deepEqual(Object.keys(line).sort(), ["code", "correlationId", "event", "module", "severity"]);
  assert.deepEqual(
    { event: line.event, module: line.module, code: line.code, severity: line.severity },
    { event: "system_alert", module: "checkout", code: "CHECKOUT_ORDER_PERSISTENCE_FAILED", severity: "CRITICAL" },
  );
  assert.match(String(line.correlationId), /^[a-f0-9]{32}$/);

  const row = table.rows.get("checkout.CHECKOUT_ORDER_PERSISTENCE_FAILED")!;
  assert.equal(row.message, alert.SYSTEM_ALERTS.CHECKOUT_ORDER_PERSISTENCE_FAILED.message);
  assert.equal(row.lastCorrelationId, line.correlationId);
  assert.doesNotMatch(JSON.stringify([...logs.all(), ...table.calls.writes]), /PRIVATE-|01711223344|SIGNED-URL/);
});

test("isDatabaseOutage: connectivity failures yes; schema drift (P2021/P2022) and other errors no", async (context) => {
  const { alert } = await loadAlert(context);
  const outage = (cause?: unknown) => Object.assign(new Error("db"), { name: "DatabaseUnavailableError", cause });
  assert.equal(alert.isDatabaseOutage(outage()), true);
  assert.equal(alert.isDatabaseOutage(outage(prismaError("P1001"))), true);
  assert.equal(alert.isDatabaseOutage(outage(prismaError("P2024"))), true);
  assert.equal(alert.isDatabaseOutage(outage(prismaError("P2021"))), false);
  assert.equal(alert.isDatabaseOutage(outage(prismaError("P2022"))), false);
  assert.equal(alert.isDatabaseOutage(new Error("boom")), false);
  assert.equal(alert.isDatabaseOutage(null), false);
  assert.equal(alert.isDatabaseOutage("DatabaseUnavailableError"), false);
});

/* -------------------------------------------------------------------------- */
/*  Never throws / fail-safe persistence                                      */
/* -------------------------------------------------------------------------- */

test("never throws: unknown codes, hostile options, a throwing console and a throwing scheduler", async (context) => {
  const { alert } = await loadAlert(context, { deferThrows: true });
  context.mock.method(console, "warn", () => { throw new Error("console broken"); });
  context.mock.method(console, "error", () => { throw new Error("console broken"); });
  assert.doesNotThrow(() => alert.raiseSystemAlert("NOT_A_CODE" as AlertModule.SystemAlertCode));
  assert.doesNotThrow(() => alert.raiseSystemAlert("CHECKOUT_SERVICE_FAILED", null as unknown as { correlationId?: string }));
  assert.doesNotThrow(() => alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED", { correlationId: { toString() { throw new Error("x"); } } as unknown as string }));
  assert.equal(alert.raiseSystemAlert("UPLOAD_PROVIDER_FAILED"), undefined);
});

test("failed after() scheduling: the sanitized log line is still written and the failure is reported", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const { alert } = await loadAlert(context, { deferThrows: true });

  assert.doesNotThrow(() => alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED"));
  assert.equal(logs.warnings[0]?.[0], "[system-alert]");
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["scheduling_failed"]);
  assert.equal(table.calls.upsert, 0);

  // No state is held after a failed schedule: a later raise tries again.
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  assert.equal(unpersisted(logs.warnings).length, 1); // throttled per reason
});

test("missing DATABASE_URL: no client is built, nothing throws, reason 'unconfigured' is logged", async (context) => {
  const logs = captureConsole(context);
  delete process.env.DATABASE_URL;
  const { alert, tasks, runTasks } = await loadAlert(context);
  alert.raiseSystemAlert("PAYMENT_EVIDENCE_UPLOAD_FAILED");
  assert.equal(tasks.length, 1);
  await assert.doesNotReject(runTasks());
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["unconfigured"]);
  assert.equal(logs.errors.some((args) => String(args[0]).startsWith("[prisma]")), false);
});

test("unavailable Prisma client: init failure or a stale client without the SystemAlert delegate", async (context) => {
  const logs = captureConsole(context);
  process.env.DATABASE_URL = "mysql://not-postgres.invalid/db"; // getPrisma throws DatabaseUnavailableError
  const { alert, runTasks } = await loadAlert(context);
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  await assert.doesNotReject(runTasks());

  alert.resetSystemAlertStateForTests(); // lift the per-reason log throttle
  installClient(undefined); // generated before the model existed
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  await assert.doesNotReject(runTasks());

  const reasons = unpersisted(logs.warnings).map((line) => line?.reason);
  assert.deepEqual(reasons, ["client_unavailable", "client_unavailable"]);
  assert.doesNotMatch(JSON.stringify(logs.all()), /mysql:|not-postgres/);
});

test("failed persistence: a write error is reported by category only, never the raw error", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  table.hooks.upsertError = () => prismaError("P1001");
  installClient(table.delegate);
  const { alert, runTasks } = await loadAlert(context);

  alert.raiseSystemAlert("UPLOAD_PROVIDER_FAILED");
  await assert.doesNotReject(runTasks());
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["write_failed"]);
  assert.doesNotMatch(JSON.stringify(logs.all()), /PRIVATE-DETAIL|secret@host|P1001/);
});

test("missing table (P2021): reported as table_missing, writes back off for 60 s, then resume", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  table.hooks.upsertError = () => prismaError("P2021");
  installClient(table.delegate);
  const { alert, runTasks } = await loadAlert(context);
  context.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });

  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  await runTasks();
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  alert.raiseSystemAlert("UPLOAD_PROVIDER_FAILED");
  await runTasks();
  assert.equal(table.calls.upsert, 1); // backed off instead of failing per occurrence
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["table_missing"]);

  // Still inside the window just before 60 s.
  context.mock.timers.tick(59_999);
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  await runTasks();
  assert.equal(table.calls.upsert, 1);

  // The SQL change has been applied; after the 60 s window writes resume.
  table.hooks.upsertError = undefined;
  context.mock.timers.tick(1);
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  await runTasks();
  assert.equal(table.calls.upsert, 2);
  assert.equal(table.rows.get("media.MEDIA_UPLOAD_FAILED")!.count, 1);
});

test("timeout: a hung write releases after SYSTEM_ALERT_WRITE_TIMEOUT_MS without throwing", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  table.hooks.beforeUpsert = () => new Promise<void>(() => {}); // never settles
  installClient(table.delegate);
  const { alert, tasks } = await loadAlert(context);
  context.mock.timers.enable({ apis: ["setTimeout"] });

  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  const running = tasks.shift()!();
  context.mock.timers.tick(alert.SYSTEM_ALERT_WRITE_TIMEOUT_MS);
  await assert.doesNotReject(running);
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["timeout"]);
});

test("log-only codes: DATABASE_UNAVAILABLE is logged but never scheduled or written", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const { alert, tasks } = await loadAlert(context);
  alert.raiseSystemAlert("DATABASE_UNAVAILABLE", { correlationId: "3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b" });
  assert.equal(tasks.length, 0);
  assert.equal(table.calls.upsert, 0);
  assert.equal((logs.errors[0]?.[1] as { code?: string }).code, "DATABASE_UNAVAILABLE");
});

/* -------------------------------------------------------------------------- */
/*  Dedup, atomic increment, reopen                                           */
/* -------------------------------------------------------------------------- */

test("counting: N concurrent identical occurrences give count N in one row via per-occurrence atomic increments", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  table.hooks.beforeUpsert = interleave; // every write overlaps every other
  installClient(table.delegate);
  const { alert, tasks } = await loadAlert(context);

  for (let index = 0; index < 25; index += 1) alert.raiseSystemAlert("CHECKOUT_RETRY_EXHAUSTED");
  assert.equal(tasks.length, 25); // each occurrence owns its deferred write
  await Promise.all(tasks.splice(0).map((task) => task()));

  assert.equal(table.rows.size, 1);
  assert.equal(table.calls.upsert, 25);
  const row = table.rows.get("checkout.CHECKOUT_RETRY_EXHAUSTED")!;
  assert.equal(row.count, 25);
  assert.equal(row.code, "CHECKOUT_RETRY_EXHAUSTED");
  assert.equal(row.severity, "WARNING");
  // Never read-modify-write and never an absolute count from instance memory:
  // the update is always `increment: 1` and an insert always starts at 1.
  for (let index = 0; index < table.calls.writes.length; index += 2) {
    assert.equal(table.calls.writes[index]!.count, 1);
    assert.deepEqual(table.calls.writes[index + 1]!.count, { increment: 1 });
  }
  assert.equal(table.calls.findMany + table.calls.findUnique, 0);
});

test("counting: occurrences raised while another write is in flight get their own writes (nothing coalesced or lost)", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  let release!: () => void;
  let first = true;
  table.hooks.beforeUpsert = () => {
    if (!first) return;
    first = false;
    return new Promise<void>((resolve) => { release = resolve; });
  };
  installClient(table.delegate);
  const { alert, tasks } = await loadAlert(context);

  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  const running = tasks.shift()!();
  await interleave();
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  assert.equal(tasks.length, 2);
  const others = Promise.all(tasks.splice(0).map((task) => task()));
  await interleave();
  assert.equal(table.rows.get("media.MEDIA_UPLOAD_FAILED")!.count, 2); // later writes don't wait
  release();
  await Promise.all([running, others]);

  assert.equal(table.calls.upsert, 3);
  assert.equal(table.rows.get("media.MEDIA_UPLOAD_FAILED")!.count, 3);
});

test("counting across serverless instances: concurrent occurrences on separate instances all count", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  table.hooks.beforeUpsert = interleave;
  installClient(table.delegate);
  const { instances, tasks, runConcurrently } = await loadAlertInstances(context, 3);

  // 3 instances × 4 occurrences each, interleaved; instance memory holds no counts.
  for (let round = 0; round < 4; round += 1) {
    for (const instance of instances) instance.raiseSystemAlert("UPLOAD_PROVIDER_FAILED");
  }
  assert.equal(tasks.length, 12);
  await runConcurrently();

  assert.equal(table.rows.size, 1);
  assert.equal(table.rows.get("uploads.UPLOAD_PROVIDER_FAILED")!.count, 12);
});

test("counting across instances: a lost first-insert race (P2002) completes with one atomic increment", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const { instances, runConcurrently } = await loadAlertInstances(context, 2);
  const fingerprint = "payments.PAYMENT_EVIDENCE_UPLOAD_FAILED";
  // Non-native upsert path: both instances see "no row"; instance A's insert
  // wins and instance B's insert hits the unique index (P2002).
  let upserts = 0;
  table.hooks.beforeUpsert = interleave;
  table.hooks.upsertError = () => {
    upserts += 1;
    return upserts === 2 ? prismaError("P2002") : undefined;
  };

  instances[0]!.raiseSystemAlert("PAYMENT_EVIDENCE_UPLOAD_FAILED");
  instances[1]!.raiseSystemAlert("PAYMENT_EVIDENCE_UPLOAD_FAILED");
  await runConcurrently();

  assert.equal(table.rows.size, 1);
  assert.equal(table.calls.updateMany, 1);
  assert.deepEqual(table.calls.writes.at(-1)!.count, { increment: 1 });
  assert.equal(table.rows.get(fingerprint)!.count, 2);
});

test("counting: a failed write loses only its own occurrence and is reported by category", async (context) => {
  const logs = captureConsole(context);
  const table = createAlertTable();
  let upserts = 0;
  table.hooks.upsertError = () => {
    upserts += 1;
    return upserts === 3 ? prismaError("P1001") : undefined;
  };
  installClient(table.delegate);
  const { alert, tasks, runTasks } = await loadAlert(context);

  for (let index = 0; index < 5; index += 1) alert.raiseSystemAlert("MEDIA_UPLOAD_FAILED");
  assert.equal(tasks.length, 5);
  await assert.doesNotReject(runTasks());

  assert.equal(table.calls.upsert, 5);
  assert.equal(table.rows.get("media.MEDIA_UPLOAD_FAILED")!.count, 4);
  assert.deepEqual(unpersisted(logs.warnings).map((line) => line?.reason), ["write_failed"]);
  assert.doesNotMatch(JSON.stringify(logs.all()), /PRIVATE-DETAIL|secret@host|P1001/);
});

test("reopen: a recurrence after resolution re-opens the same row and clears the resolution", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const { alert, runTasks } = await loadAlert(context);

  alert.raiseSystemAlert("MEDIA_PROVIDER_AUTH_FAILED");
  await runTasks();
  const row = table.rows.get("media.MEDIA_PROVIDER_AUTH_FAILED")!;
  Object.assign(row, { resolved: true, resolvedAt: new Date(), resolvedById: "super-admin" });

  alert.raiseSystemAlert("MEDIA_PROVIDER_AUTH_FAILED");
  await runTasks();

  assert.equal(table.rows.size, 1);
  assert.equal(row.count, 2);
  assert.equal(row.resolved, false);
  assert.equal(row.resolvedAt, null);
  assert.equal(row.resolvedById, null);
});

/* -------------------------------------------------------------------------- */
/*  Data layer: list / counts / resolve                                       */
/* -------------------------------------------------------------------------- */

function seedRow(table: ReturnType<typeof createAlertTable>, overrides: Partial<AlertRow> = {}): AlertRow {
  const row: AlertRow = {
    id: "alert_1",
    fingerprint: "checkout.CHECKOUT_SERVICE_FAILED",
    module: "checkout",
    code: "CHECKOUT_SERVICE_FAILED",
    severity: "CRITICAL",
    message: "stored text that must not be shown",
    count: 3,
    firstSeenAt: new Date("2026-12-01T00:00:00.000Z"),
    lastSeenAt: new Date("2026-12-06T08:30:00.123Z"),
    lastCorrelationId: "a".repeat(32),
    resolved: false,
    resolvedAt: null,
    resolvedById: null,
    ...overrides,
  };
  table.rows.set(row.fingerprint, row);
  return row;
}

test("resolve: resolves only the occurrence shown; a concurrent recurrence keeps the alert open", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const row = seedRow(table);
  const data = await loadSystemAlerts();
  const { alert, runTasks } = await loadAlert(context);
  const shown = { id: row.id, count: row.count, lastSeenAt: row.lastSeenAt.toISOString(), resolvedById: "super-admin" };

  // The failure recurs after the operator opened the page…
  alert.raiseSystemAlert("CHECKOUT_SERVICE_FAILED");
  await runTasks();
  assert.equal(row.count, 4);

  // …so resolving the stale view must not resolve the newer occurrence.
  assert.equal(await data.resolveSystemAlert(shown), "recurred");
  assert.equal(row.resolved, false);

  const fresh = { ...shown, count: row.count, lastSeenAt: row.lastSeenAt.toISOString() };
  assert.equal(await data.resolveSystemAlert(fresh), "resolved");
  assert.equal(row.resolved, true);
  assert.equal(row.resolvedById, "super-admin");
  assert.ok(row.resolvedAt instanceof Date);
  assert.equal(await data.resolveSystemAlert(fresh), "already_resolved");
  assert.equal(await data.resolveSystemAlert({ ...fresh, id: "missing" }), "not_found");
});

test("resolve: the conditional update is a single atomic updateMany guarded by open + count + lastSeenAt", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  const row = seedRow(table);
  const data = await loadSystemAlerts();
  let captured: Data | undefined;
  const original = table.delegate.updateMany.bind(table.delegate);
  context.mock.method(table.delegate, "updateMany", async (args: unknown) => {
    captured = (args as { where: Data }).where;
    return original(args);
  });
  await data.resolveSystemAlert({ id: row.id, count: 3, lastSeenAt: row.lastSeenAt.toISOString(), resolvedById: "sa" });
  assert.deepEqual(Object.keys(captured!).sort(), ["count", "id", "lastSeenAt", "resolved"]);
  assert.equal(captured!.resolved, false);
});

test("list: registry copy replaces stored text; open alerts sort by severity; counts are per severity", async (context) => {
  captureConsole(context);
  const table = createAlertTable();
  installClient(table.delegate);
  seedRow(table);
  seedRow(table, { id: "alert_2", fingerprint: "media.MEDIA_UPLOAD_FAILED", module: "media", code: "MEDIA_UPLOAD_FAILED", severity: "WARNING", lastSeenAt: new Date("2026-12-06T09:00:00.000Z") });
  seedRow(table, { id: "alert_3", fingerprint: "uploads.UPLOAD_PROVIDER_FAILED", module: "uploads", code: "UPLOAD_PROVIDER_FAILED", severity: "WARNING", resolved: true, resolvedAt: new Date() });
  const data = await loadSystemAlerts();
  const { alert } = await loadAlert(context);

  const { storage, alerts } = await data.listSystemAlerts();
  assert.equal(storage, "ok");
  assert.deepEqual(alerts.map((entry) => entry.id), ["alert_1", "alert_2", "alert_3"]);
  assert.equal(alerts[0]!.message, alert.SYSTEM_ALERTS.CHECKOUT_SERVICE_FAILED.message);
  assert.doesNotMatch(JSON.stringify(alerts), /stored text/);

  const { counts } = await data.getUnresolvedSystemAlertCounts();
  assert.deepEqual(counts, { CRITICAL: 1, WARNING: 1, INFO: 0 });
});

test("list/resolve degrade without throwing: unconfigured, stale client, missing table, outage", async (context) => {
  captureConsole(context);
  const data = await loadSystemAlerts();
  const resolveInput = { id: "alert_1", count: 1, lastSeenAt: new Date().toISOString(), resolvedById: "sa" };

  delete process.env.DATABASE_URL;
  assert.equal((await data.listSystemAlerts()).storage, "unconfigured");
  assert.equal(await data.resolveSystemAlert(resolveInput), "unconfigured");

  installClient(undefined);
  assert.equal((await data.listSystemAlerts()).storage, "not_initialised");

  const missing = createAlertTable();
  context.mock.method(missing.delegate, "findMany", async () => { throw prismaError("P2021"); });
  context.mock.method(missing.delegate, "updateMany", async () => { throw prismaError("P2021"); });
  installClient(missing.delegate);
  assert.deepEqual(await data.listSystemAlerts(), { storage: "not_initialised", alerts: [] });
  assert.equal((await data.getUnresolvedSystemAlertCounts()).storage, "not_initialised");
  assert.equal(await data.resolveSystemAlert(resolveInput), "not_initialised");

  const down = createAlertTable();
  context.mock.method(down.delegate, "findMany", async () => { throw prismaError("P1001"); });
  installClient(down.delegate);
  assert.equal((await data.listSystemAlerts()).storage, "unavailable");
});

test("config checks report presence only and never echo a value", async (context) => {
  captureConsole(context);
  process.env.AUTH_SECRET = "s".repeat(40) + "-SECRET-CANARY";
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.CLOUDINARY_CLOUD_NAME = "cloud-canary";
  process.env.CLOUDINARY_API_KEY = "key-canary";
  process.env.CLOUDINARY_API_SECRET = "secret-canary";
  delete process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const data = await loadSystemAlerts();
  const checks = data.getSystemConfigChecks();
  assert.deepEqual(checks.map((check) => check.key), ["database", "auth", "cloudinary", "payment-evidence"]);
  assert.ok(checks.every((check) => check.ok));
  assert.doesNotMatch(JSON.stringify(checks), /CANARY|canary|alerts:test|db\.invalid/);
});

/* -------------------------------------------------------------------------- */
/*  RBAC: SUPER_ADMIN-only section, page and action                           */
/* -------------------------------------------------------------------------- */

const SUPER = { id: "sa-1", name: "Super", email: "sa@example.invalid", role: "SUPER_ADMIN" as const };

test("RBAC: the alerts section and system:read permission are SUPER_ADMIN only, at the edge too", async () => {
  const rbac = await import("../lib/rbac");
  assert.deepEqual(rbac.PERMISSION_ROLES["system:read"], ["SUPER_ADMIN"]);
  assert.deepEqual(rbac.SECTION_ROLES.alerts, ["SUPER_ADMIN"]);
  assert.equal(rbac.sectionForPath("/admin/alerts"), "alerts");
  assert.equal(rbac.sectionForPath("/admin/alerts/anything"), "alerts");
  assert.equal(rbac.pathForSection("alerts"), "/admin/alerts");
  for (const role of ["INVENTORY_MANAGER", "SEO_MANAGER", "SUPPORT_MANAGER"] as const) {
    assert.equal(rbac.canAccessSection(role, "alerts"), false, role);
    assert.equal(rbac.can(role, "system:read"), false, role);
  }
  assert.equal(rbac.can("CUSTOMER", "system:read"), false);
  assert.equal(rbac.can("ADMIN", "system:read"), true); // legacy ADMIN → SUPER_ADMIN

  const { navForRole } = await import("../components/admin/admin-nav");
  const hrefs = (role: Parameters<typeof navForRole>[0]) => navForRole(role).flatMap((section) => section.items.map((item) => item.href));
  assert.ok(hrefs("SUPER_ADMIN").includes("/admin/alerts"));
  for (const role of ["INVENTORY_MANAGER", "SEO_MANAGER", "SUPPORT_MANAGER"] as const) assert.ok(!hrefs(role).includes("/admin/alerts"));
});

let actionSeq = 0;
async function loadAction(context: TestContext, gate: (roles: readonly string[]) => unknown) {
  const resolveCalls: unknown[] = [];
  const revalidated: string[] = [];
  const gateCalls: Array<readonly string[]> = [];
  context.mock.module("../lib/auth", {
    namedExports: { requireActionRole: async (roles: readonly string[]) => { gateCalls.push(roles); return gate(roles); } },
  });
  context.mock.module("../lib/data/system-alerts", {
    namedExports: { resolveSystemAlert: async (input: unknown) => { resolveCalls.push(input); return "resolved"; } },
  });
  context.mock.module("next/cache", { namedExports: { revalidatePath: (path: string) => { revalidated.push(path); } } });
  actionSeq += 1;
  const action = (await import(`../app/admin/alerts/actions?bust=${actionSeq}`)) as typeof AlertActionsModule;
  return { action, resolveCalls, revalidated, gateCalls };
}

const VALID_INPUT = { id: "clx1alert", count: 2, lastSeenAt: "2026-12-06T08:30:00.123Z" };

test("action: unauthenticated and non-super-admin callers are refused before any write", async (context) => {
  const denied = await loadAction(context, () => ({ ok: false, reason: "forbidden", message: "Not allowed" }));
  const result = await denied.action.resolveSystemAlertAction(VALID_INPUT);
  assert.deepEqual(result, { ok: false, outcome: "unauthorized", error: "Not allowed" });
  assert.equal(denied.resolveCalls.length, 0);
  assert.deepEqual(denied.gateCalls, [["SUPER_ADMIN"]]);
});

test("action: SUPER_ADMIN resolves with validated input and the verified operator id only", async (context) => {
  const allowed = await loadAction(context, (roles) => (roles.includes("SUPER_ADMIN") ? { ok: true, user: SUPER } : { ok: false, message: "no" }));
  for (const bad of [null, "id", { ...VALID_INPUT, id: "" }, { ...VALID_INPUT, id: "x'; DROP" }, { ...VALID_INPUT, count: 0 }, { ...VALID_INPUT, count: 1.5 }, { ...VALID_INPUT, lastSeenAt: "yesterday" }]) {
    const result = await allowed.action.resolveSystemAlertAction(bad);
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.outcome, "invalid");
  }
  assert.equal(allowed.resolveCalls.length, 0);

  const result = await allowed.action.resolveSystemAlertAction({ ...VALID_INPUT, resolvedById: "attacker" });
  assert.deepEqual(result, { ok: true, outcome: "resolved" });
  assert.deepEqual(allowed.resolveCalls, [{ ...VALID_INPUT, resolvedById: SUPER.id }]);
  assert.deepEqual(allowed.revalidated.sort(), ["/admin", "/admin/alerts"]);
});

test("page + layout: gated by requireAdminSection('alerts') before any alert read", async (context) => {
  const sections: string[] = [];
  let listed = 0;
  context.mock.module("../lib/auth", {
    namedExports: {
      requireAdminSection: async (section: string) => {
        sections.push(section);
        throw new Error("NEXT_REDIRECT:/unauthorized");
      },
    },
  });
  context.mock.module("../lib/data/system-alerts", {
    namedExports: {
      listSystemAlerts: async () => { listed += 1; return { storage: "ok", alerts: [] }; },
      getSystemConfigChecks: () => [],
      resolveSystemAlert: async () => "resolved",
    },
  });
  const page = await import(`../app/admin/alerts/page?bust=${++actionSeq}`);
  const layout = await import(`../app/admin/alerts/layout?bust=${actionSeq}`);
  await assert.rejects(page.default(), /NEXT_REDIRECT/);
  await assert.rejects(layout.default({ children: null }), /NEXT_REDIRECT/);
  assert.deepEqual(sections, ["alerts", "alerts"]);
  assert.equal(listed, 0);
});

test("dashboard: the System Health card is attached only for SUPER_ADMIN (live role)", async (context) => {
  let role = "SUPPORT_MANAGER";
  context.mock.module("../lib/auth", {
    namedExports: { requireAdminSection: async () => ({ ...SUPER, role }) },
  });
  const dashboard = await import(`../app/admin/page?bust=${++actionSeq}`);
  const support = (await dashboard.default()) as { props: { systemHealth?: unknown } };
  assert.equal(support.props.systemHealth, undefined);
  role = "SUPER_ADMIN";
  const superAdmin = (await dashboard.default()) as { props: { systemHealth?: unknown } };
  assert.ok(superAdmin.props.systemHealth);
});
