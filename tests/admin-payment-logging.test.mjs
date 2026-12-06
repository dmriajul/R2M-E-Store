// Dependency-free logging/response contracts. Execute actual route source and
// extracted non-JSX data/layout logic with isolated dependencies. NOT a React,
// Next runtime, Prisma, database, provider, or production-log integration test.
// node --experimental-vm-modules --test tests/admin-payment-logging.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";

const source = async (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const canary = "PRIVATE-CUSTOMER-EVIDENCE-TRX-PAYLOAD-SECRET-PROVIDER-CAUSE";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
class NextResponse extends Response {
  static json(body, init) {
    return new NextResponse(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
  }
}
class PaymentDecisionConflictError extends Error {
  constructor() {
    super("This order has already changed or is not eligible for this payment action. Refresh and review its current status.");
    this.code = "PAYMENT_DECISION_CONFLICT";
  }
}

async function execute(text, dependencies = {}, globals = {}) {
  const logs = [];
  const context = createContext({ Error, console: { error: (...args) => logs.push(args) }, ...globals });
  const module = new SourceTextModule(stripTypeScriptTypes(text), { context });
  await module.link((specifier) => {
    const exports = specifier === "node:crypto" ? { randomUUID } : dependencies[specifier];
    assert.ok(exports, `Unmocked dependency: ${specifier}`);
    return new SyntheticModule(Object.keys(exports), function () {
      for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
    }, { context });
  });
  await module.evaluate();
  return { exports: module.namespace, logs };
}

function assertSafe(logs, event, label) {
  assert.equal(logs.length, 1);
  assert.equal(logs[0].length, 2);
  assert.equal(logs[0][0], label);
  const fields = logs[0][1];
  assert.deepEqual(Object.keys(fields).sort(), ["correlationId", "event"]);
  assert.equal(fields.event, event);
  assert.match(fields.correlationId, uuid);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE-|UNTRUSTED-|customer@example|01711223344/);
  return fields.correlationId;
}

const errors = {
  Error: () => Object.assign(new Error(canary, { cause: { secret: canary } }), {
    paymentRef: canary, paymentTransactionId: canary, request: { email: "customer@example.invalid", phone: "01711223344" },
  }),
  object: () => ({ message: canary, cause: { token: canary }, query: canary, response: { body: canary } }),
  "uninspectable object": () => Object.defineProperties({}, {
    message: { get() { throw new Error("Error message must not be inspected"); } },
    cause: { get() { throw new Error("Error cause must not be inspected"); } },
    toJSON: { value() { throw new Error("Exception must not be serialized"); } },
  }),
};

async function readProbe(error, mode = "failure") {
  const text = await source("lib/data/admin-orders.ts");
  const start = text.indexOf("export async function getAdminOrders()");
  const end = text.indexOf("/** A single order", start);
  assert.ok(start > 0 && end > start);
  assert.match(text, /import \{ randomUUID \} from "node:crypto"/);
  let calls = 0;
  const h = await execute(`${await source("lib/data/admin-errors.ts")}\n${text.slice(start, end)}`, {}, {
    orderInclude: {}, toAdminOrder: (row) => row,
    requireDatabase: async () => {
      if (mode === "unavailable") throw error;
      return { order: { findMany: async () => { calls++; if (mode === "failure") throw error; return []; } } };
    },
  });
  let result, thrown;
  try { result = await h.exports.getAdminOrders(); } catch (error) { thrown = error; }
  return { ...h, result, thrown, calls };
}

async function layoutProbe(error, mode = "failure") {
  const text = await source("app/admin/layout.tsx");
  const start = text.indexOf("export default async function AdminLayout(");
  const end = text.indexOf("\n  return (", start);
  assert.ok(start > 0 && end > start);
  assert.match(text, /import \{ randomUUID \} from "node:crypto"/);
  let hydrationCalls = 0;
  // Preserve the actual auth/query/catch code; replace ONLY the JSX return with
  // observable collection results. No renderer, hooks, hydration or DOM runs.
  const h = await execute(`import { randomUUID } from "node:crypto";\n${text.slice(start, end)}\nreturn { products, orders, categories }; }`, {}, {
    requireAdminSection: async (section) => {
      assert.equal(section, "dashboard"); if (mode === "unauthorized") throw error;
      return { role: "SUPPORT_MANAGER" };
    },
    getAdminProducts: async () => ["products"], getAdminCategories: async () => ["categories"],
    loadAdminOrderHydration: async (role) => {
      hydrationCalls++; assert.equal(role, "SUPPORT_MANAGER");
      if (mode === "failure") throw error;
      return [];
    },
  });
  let result, thrown;
  try { result = await h.exports.default({ children: null }); } catch (error) { thrown = error; }
  return { ...h, result, thrown, hydrationCalls };
}

async function paymentProbe(action, error, options = {}) {
  let calls = 0;
  const run = async (orderNumber, decision) => {
    calls++; assert.equal(orderNumber, `LL-${canary}`);
    if (action !== "collect-cash") assert.equal(decision, action);
    if (error !== undefined) throw error;
    return action === "collect-cash" ? !options.missing : { order: options.missing ? null : { id: "synthetic-order" } };
  };
  const h = await execute(await source("app/api/admin/orders/[orderNumber]/payment/route.ts"), {
    "next/server": { NextResponse },
    "@/lib/auth": { requireActionRole: async (roles) => {
      assert.deepEqual(roles, ["SUPPORT_MANAGER"]);
      return options.denied ? { ok: false, reason: options.denied, message: "Not authorized" } : { ok: true };
    } },
    "@/lib/rbac": { rolesForPermission: (permission) => { assert.equal(permission, "orders:write"); return ["SUPPORT_MANAGER"]; } },
    "@/lib/data/orders": { PaymentDecisionConflictError, markCashCollected: run, resolveManualPayment: run },
    "@/lib/validations": { paymentsAdminSchema: { safeParse: () => options.invalid
      ? { success: false, error: { issues: [{ message: "Invalid action" }] } }
      : { success: true, data: { action } } } },
  });
  const request = {
    headers: new Headers({ "X-Request-Id": "UNTRUSTED-CORRELATION-ID" }),
    json: async () => { if (options.malformed) throw new Error(canary); return { action, payload: canary }; },
  };
  const response = await h.exports.PATCH(request, { params: Promise.resolve({ orderNumber: `LL-${canary}` }) });
  return { ...h, response, body: await response.json(), calls };
}

for (const [shape, makeError] of Object.entries(errors)) {
  test(`Admin logging: data read/${shape} excludes exception details and preserves safe error`, async () => {
    const h = await readProbe(makeError());
    assertSafe(h.logs, "admin_orders_read_failure", "[admin/orders] Could not load orders");
    assert.equal(h.thrown.name, "AdminDataError");
    assert.equal(h.thrown.message, "Could not load live orders. Check the database connection and retry.");
    assert.equal(h.thrown.cause, undefined); assert.equal(h.calls, 1);
  });
  test(`Admin logging: layout order hydration/${shape} preserves null fallback`, async () => {
    const h = await layoutProbe(makeError());
    assertSafe(h.logs, "admin_order_hydration_failure", "[admin] Could not load orders");
    assert.equal(h.thrown, undefined); assert.equal(h.result.orders, null);
    assert.equal(JSON.stringify(h.result.products), '["products"]');
    assert.equal(JSON.stringify(h.result.categories), '["categories"]');
    assert.equal(h.hydrationCalls, 1);
  });
  for (const action of ["collect-cash", "approve", "reject"]) {
    test(`Admin logging: ${action}/${shape} excludes sensitive values and retains generic 500`, async () => {
      const h = await paymentProbe(action, makeError());
      assertSafe(h.logs, action === "collect-cash" ? "admin_payment_cash_collection_failure" : "admin_payment_decision_failure",
        action === "collect-cash" ? "[admin/payment] Failed to mark cash collected" : "[admin/payment] Failed to resolve the manual payment");
      assert.equal(h.response.status, 500);
      assert.deepEqual(h.body, { data: null, error: "Could not update the order. Please try again.", success: false });
      assert.equal(h.calls, 1);
    });
  }
}

test("Admin logging: all four locations use fresh server-generated UUIDs, never request/exception correlations", async () => {
  const error = Object.assign(new Error(canary), { correlationId: "UNTRUSTED-ERROR-ID" });
  const ids = [];
  for (let i = 0; i < 2; i++) {
    for (const h of [await readProbe(error), await layoutProbe(error), await paymentProbe("collect-cash", error), await paymentProbe("approve", error)]) {
      assert.equal(h.logs.length, 1);
      const id = h.logs[0][1].correlationId; assert.match(id, uuid); ids.push(id);
    }
  }
  assert.equal(new Set(ids).size, 8);
});

test("Admin read: successful reads remain unlogged", async () => {
  const h = await readProbe(undefined, "success");
  assert.equal(h.thrown, undefined); assert.equal(JSON.stringify(h.result), "[]"); assert.equal(h.logs.length, 0);
});
test("Admin read: database acquisition failure still propagates unchanged before the read catch", async () => {
  const error = new Error(canary); const h = await readProbe(error, "unavailable");
  assert.equal(h.thrown, error); assert.equal(h.calls, 0); assert.equal(h.logs.length, 0);
});
test("Admin layout: successful order hydration remains unlogged", async () => {
  const h = await layoutProbe(undefined, "success");
  assert.equal(h.thrown, undefined); assert.equal(JSON.stringify(h.result.orders), "[]"); assert.equal(h.logs.length, 0);
});
test("Admin layout: auth failure still propagates before hydration without logging", async () => {
  const error = new Error(canary); const h = await layoutProbe(error, "unauthorized");
  assert.equal(h.thrown, error); assert.equal(h.hydrationCalls, 0); assert.equal(h.logs.length, 0);
});

for (const action of ["collect-cash", "approve", "reject"]) {
  test(`Admin payment: ${action} preserves database-unavailable 503`, async () => {
    const h = await paymentProbe(action, Object.assign(new Error(canary), { name: "DatabaseUnavailableError" }));
    assert.equal(h.response.status, 503);
    assert.deepEqual(h.body, { data: null, error: "Could not update the order. Please try again.", success: false });
    assert.doesNotMatch(JSON.stringify(h.logs), /PRIVATE-/);
  });
  test(`Admin payment: ${action} preserves controlled conflict 409 without failure logging`, async () => {
    const error = new PaymentDecisionConflictError(); const h = await paymentProbe(action, error);
    assert.equal(h.response.status, 409);
    assert.deepEqual(h.body, { data: null, error: error.message, ...(action === "collect-cash" ? {} : { code: error.code }), success: false });
    assert.equal(h.logs.length, 0);
  });
  test(`Admin payment: ${action} preserves successful 200 without logging`, async () => {
    const h = await paymentProbe(action);
    assert.equal(h.response.status, 200);
    assert.deepEqual(h.body, { data: action === "collect-cash" ? { updated: true } : { id: "synthetic-order" }, error: null, success: true, source: "database" });
    assert.equal(h.calls, 1); assert.equal(h.logs.length, 0);
  });
  test(`Admin payment: ${action} preserves missing-order 404 without logging`, async () => {
    const h = await paymentProbe(action, undefined, { missing: true });
    assert.equal(h.response.status, 404);
    assert.deepEqual(h.body, { data: action === "collect-cash" ? { updated: false } : null, error: "Order not found", success: false, ...(action === "collect-cash" ? { source: "database" } : {}) });
    assert.equal(h.logs.length, 0);
  });
}
for (const [label, options, status, message] of [
  ["unauthenticated", { denied: "unauthenticated" }, 401, "Not authorized"],
  ["forbidden", { denied: "forbidden" }, 403, "Not authorized"],
  ["malformed JSON", { malformed: true }, 400, "Expected a JSON body"],
  ["invalid action", { invalid: true }, 422, "Invalid action"],
]) {
  test(`Admin payment: ${label} response remains unchanged before persistence`, async () => {
    const h = await paymentProbe("approve", undefined, options);
    assert.equal(h.response.status, status);
    assert.deepEqual(h.body, { data: null, error: message, success: false });
    assert.equal(h.calls, 0); assert.equal(h.logs.length, 0);
  });
}

// Shared helper + real extracted payment-action/failure functions. The action's
// permission/schema/data/revalidation boundaries are doubles, not a Next Server
// Action or database integration test. The actual classifier is NOT mocked.
async function classifierProbe() {
  return execute(await source("lib/data/admin-errors.ts"));
}

const unexpectedValues = {
  ...errors,
  string: () => canary,
  null: () => null,
  undefined: () => undefined,
  cyclic: () => { const error = { message: canary }; error.cause = error; return error; },
};
for (const [shape, makeError] of Object.entries(unexpectedValues)) {
  test(`Shared classifier: unexpected ${shape} logs only a fixed event/UUID and returns exact fallback`, async () => {
    const h = await classifierProbe();
    const error = makeError();
    assert.equal(h.exports.describeAdminError(error, "Exact safe fallback"), "Exact safe fallback");
    assertSafe(h.logs, "admin_data_layer_failure", "[admin] Unexpected data-layer failure");
  });
}

test("Shared classifier: trusted AdminDataError retains its message without logging its sensitive cause", async () => {
  const h = await classifierProbe();
  const error = new h.exports.AdminDataError("Expected operator-safe explanation");
  error.cause = { token: canary };
  assert.equal(h.exports.describeAdminError(error, "Fallback"), "Expected operator-safe explanation");
  assert.equal(h.logs.length, 0);
});
const classifiedMessages = {
  P2002: "Another record already uses that unique value",
  P2003: "This record is referenced by existing orders, so it can't be deleted — unpublish it instead",
  P2025: "That record no longer exists — reload the console",
};
for (const [code, message] of Object.entries(classifiedMessages)) {
  test(`Shared classifier: ${code} keeps the existing safe classification without logging`, async () => {
    const h = await classifierProbe();
    assert.equal(h.exports.describeAdminError({ code, message: canary, cause: { token: canary } }, "Fallback"), message);
    assert.equal(h.logs.length, 0);
  });
}

test("Shared classifier: unknown code is not logged and trusted errors still take precedence", async () => {
  const h = await classifierProbe();
  assert.equal(h.exports.describeAdminError({ code: canary, message: canary }, "Fallback"), "Fallback");
  assertSafe(h.logs, "admin_data_layer_failure", "[admin] Unexpected data-layer failure");
  const trusted = new h.exports.AdminDataError("Trusted explanation"); trusted.code = "P2002";
  assert.equal(h.exports.describeAdminError(trusted, "Fallback"), "Trusted explanation");
  assert.equal(h.logs.length, 1);
});

test("Shared classifier: fresh correlations ignore attacker-provided IDs", async () => {
  const h = await classifierProbe();
  const supplied = { correlationId: "UNTRUSTED-CORRELATION", attemptId: "UNTRUSTED-ATTEMPT", message: canary };
  h.exports.describeAdminError(supplied, "Fallback"); h.exports.describeAdminError(supplied, "Fallback");
  assert.equal(h.logs.length, 2);
  const first = assertSafe([h.logs[0]], "admin_data_layer_failure", "[admin] Unexpected data-layer failure");
  const second = assertSafe([h.logs[1]], "admin_data_layer_failure", "[admin] Unexpected data-layer failure");
  assert.notEqual(first, second);
});

async function decisionPathProbe(action, error, mode = "failure") {
  const actions = await source("app/admin/actions.ts");
  assert.match(actions, /import \{ describeAdminError \} from "@\/lib\/data\/admin-errors"/);
  const failureStart = actions.indexOf("function failure<T>(");
  const failureEnd = actions.indexOf("\n/*", failureStart);
  const actionStart = actions.indexOf("export async function decidePaymentAction(");
  const actionEnd = actions.indexOf("/** Appends an internal note", actionStart);
  assert.ok(failureStart > 0 && failureEnd > failureStart && actionStart > 0 && actionEnd > actionStart);
  const orders = await source("lib/data/orders.ts");
  const conflictStart = orders.indexOf("export class PaymentDecisionConflictError extends AdminDataError");
  const conflictEnd = orders.indexOf("/** Prisma's extended unique WHERE", conflictStart);
  assert.ok(conflictStart > 0 && conflictEnd > conflictStart);
  let calls = 0, revalidations = 0, thrown = error;
  const h = await execute(`${await source("lib/data/admin-errors.ts")}\n${orders.slice(conflictStart, conflictEnd)}\n${actions.slice(failureStart, failureEnd)}\n${actions.slice(actionStart, actionEnd)}`, {}, {
    requirePermission: async (permission) => {
      assert.equal(permission, "orders:write");
      return mode === "denied" ? { ok: false, error: "Not authorized" } : { ok: true };
    },
    orderNumberSchema: { safeParse: () => mode === "invalid-order"
      ? { success: false, error: { issues: [{ message: "Invalid order fixture" }] } }
      : { success: true, data: "LL-2026-12345" } },
    paymentDecisionSchema: { safeParse: (decision) => mode === "invalid-action"
      ? { success: false }
      : { success: true, data: decision } },
    decideAdminManualPayment: async (number, decision) => {
      calls++; assert.equal(number, "LL-2026-12345"); assert.equal(decision, action);
      if (mode === "failure" || mode === "conflict") throw thrown;
      return { id: "synthetic-order" };
    },
    revalidateOrderPaths: (number) => { assert.equal(number, "LL-2026-12345"); revalidations++; },
  });
  if (mode === "conflict") thrown = new h.exports.PaymentDecisionConflictError();
  const result = await h.exports.decidePaymentAction("LL-2026-12345", action);
  return { ...h, result: JSON.parse(JSON.stringify(result)), calls, revalidations, thrown };
}

for (const action of ["approve", "reject", "collect-cash"]) {
  for (const [shape, makeError] of Object.entries(errors)) {
    test(`Payment action path: ${action}/${shape} reaches the actual safe classifier and preserves fallback`, async () => {
      const h = await decisionPathProbe(action, makeError());
      assert.deepEqual(h.result, { ok: false, error: "Could not record the payment decision" });
      assertSafe(h.logs, "admin_data_layer_failure", "[admin] Unexpected data-layer failure");
      assert.equal(h.calls, 1); assert.equal(h.revalidations, 0);
    });
  }
  for (const [code, message] of Object.entries(classifiedMessages)) {
    test(`Payment action path: ${action}/${code} preserves classification without logging`, async () => {
      const h = await decisionPathProbe(action, { code, message: canary, cause: { secret: canary } });
      assert.deepEqual(h.result, { ok: false, error: message });
      assert.equal(h.logs.length, 0); assert.equal(h.calls, 1); assert.equal(h.revalidations, 0);
    });
  }
  test(`Payment action path: ${action} preserves the actual controlled conflict message`, async () => {
    const h = await decisionPathProbe(action, undefined, "conflict");
    assert.deepEqual(h.result, { ok: false, error: h.thrown.message });
    assert.equal(h.thrown.code, "PAYMENT_DECISION_CONFLICT");
    assert.equal(h.logs.length, 0); assert.equal(h.revalidations, 0);
  });
  test(`Payment action path: ${action} success returns persisted order and revalidates once`, async () => {
    const h = await decisionPathProbe(action, undefined, "success");
    assert.deepEqual(h.result, { ok: true, source: "database", data: { id: "synthetic-order" } });
    assert.equal(h.calls, 1); assert.equal(h.revalidations, 1); assert.equal(h.logs.length, 0);
  });
}
for (const [mode, message] of [["denied", "Not authorized"], ["invalid-order", "Invalid order fixture"], ["invalid-action", "Unknown payment decision"]]) {
  test(`Payment action path: ${mode} remains rejected before persistence/classification`, async () => {
    const h = await decisionPathProbe("approve", new Error(canary), mode);
    assert.deepEqual(h.result, { ok: false, error: message });
    assert.equal(h.calls, 0); assert.equal(h.revalidations, 0); assert.equal(h.logs.length, 0);
  });
}
