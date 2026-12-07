// Dependency-free source contract tests. SDK/auth/database/network boundaries are
// mocked; these do NOT prove live Cloudinary privacy, Next routing, or PostgreSQL.
// Run: node --experimental-vm-modules --test tests/private-payment-evidence.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, mkdir, mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import * as fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { SourceTextModule, SyntheticModule, createContext } from "node:vm";
import * as crypto from "node:crypto";
import { stripTypeScriptTypes } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
class NextResponse extends Response {
  static json(data, init) { return new NextResponse(JSON.stringify(data), { ...init, headers: { "Content-Type": "application/json", ...init?.headers } }); }
}
class NextRequest extends Request { get nextUrl() { return new URL(this.url); } }

async function harness() {
  const temp = await mkdtemp(path.join(tmpdir(), "mukra-private-test-"));
  const state = { user: null, orders: new Map(), uploads: [], downloads: [], remoteRequests: [], cloudUploads: [], stock: 50, localOpens: [], unlinks: [], cloudDeletes: [], warnings: [], errors: [], alerts: [], env: { AUTH_SECRET: "isolated-payment-evidence-signing-secret-2026" } };
  const context = createContext({ URL, Response, Request, Headers, AbortSignal, Uint8Array, Buffer, FormData, File, TextEncoder, Date, structuredClone,
    console: { ...console, warn: (...args) => state.warnings.push(args), error: (...args) => state.errors.push(args) },
    process: { env: state.env, cwd: () => temp, pid: process.pid },
    fetch: async (url, options) => { state.remoteRequests.push({ url: String(url), options }); return state.fetch ? state.fetch(url, options) : new Response(png, { headers: { "content-type": "image/png" } }); },
  });
  const gate = (roles) => !state.user ? { ok: false, reason: "unauthenticated" } : !roles.includes(state.user.role) ? { ok: false, reason: "forbidden" } : { ok: true, user: state.user };
  const db = { order: {
    findUnique: async ({ where }) => { state.lookedUp = where.orderNumber; return state.orders.get(where.orderNumber) ?? null; },
    findFirst: async ({ where }) => [...state.orders.values()].find((row) => Object.entries(where).every(([key, value]) => row[key] === value)) ?? null,
    create: async ({ data }) => {
      const row = { ...data, id: `order-${state.orders.size + 1}` };
      state.orders.set(data.orderNumber, row); return row;
    },
  }, product: {
    findUnique: async () => ({ id: "product-1", name: "Dress", variants: [] }),
    updateMany: async ({ where, data }) => { if (state.stock < where.stock.gte) return { count: 0 }; state.stock -= data.stock.decrement; return { count: 1 }; },
  } };
  let transactionQueue = Promise.resolve();
  db.$transaction = async (operation, options) => {
    state.transactionOptions = options;
    (state.transactionAttempts ??= []).push(options);
    state.beforeTransaction?.();
    // Deliberately serialized contract double, NOT PostgreSQL SSI proof.
    const run = transactionQueue.then(async () => {
      const orders = new Map(state.orders); const stock = state.stock;
      try {
        const result = await operation(db);
        const failure = state.transactionFailures?.shift() ?? state.transactionFailure;
        if (failure) throw failure;
        return result;
      } catch (error) { state.orders = orders; state.stock = stock; throw error; }
    });
    transactionQueue = run.catch(() => {}); return run;
  };
  const mocks = {
    "server-only": {},
    "node:timers/promises": { setTimeout: async (ms) => { (state.delays ??= []).push(ms); state.afterRetryDelay?.(); } },
    "node:fs/promises": { ...fs,
      open: async (file, flags, ...args) => {
        if (flags !== "wx") return fs.open(file, flags, ...args);
        state.localOpens.push(file);
        if (state.openFailure) throw state.openFailure;
        const handle = await fs.open(file, flags, ...args);
        return {
          stat: async (...args) => { if (state.identityFailure) throw state.identityFailure; return handle.stat(...args); },
          writeFile: async (bytes) => {
            if (state.writeFailure) {
              await handle.writeFile(bytes.subarray(0, 4));
              throw state.writeFailure;
            }
            await handle.writeFile(bytes);
            state.afterPaymentWrite?.();
          },
          close: () => handle.close(),
        };
      },
      lstat: async (file, ...args) => { await state.beforeCleanup?.(file); return fs.lstat(file, ...args); },
      unlink: async (file) => {
        state.unlinks.push(file);
        if (state.cleanupFailure) throw state.cleanupFailure;
        return fs.unlink(file);
      },
    },
    "node:crypto": { ...crypto, randomUUID: () => state.uuids?.shift() ?? crypto.randomUUID() },
    "@/lib/site": { CATEGORY_META: { dresses: { gradient: "test", emoji: "dress" } } },
    "@/lib/cart": { computeTotals: (items) => { const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0); return { subtotal, shipping: 80, discount: 0, giftWrap: 0, total: subtotal + 80 }; }, lookupCoupon: () => null },
    "@/lib/data/products": { toProductCategory: () => "dresses", findProductsByIds: async () => { state.catalogueCalls = (state.catalogueCalls ?? 0) + 1; return ({ products: [{ id: "product-1", name: "Dress", price: 100, category: "dresses", stock: 50, variants: [] }] }); } },
    "@/lib/data/coupons": { validateCoupon: async () => null },
    "@/lib/validations": { normalizeTransactionId: (value) => { state.validationCalls = (state.validationCalls ?? 0) + 1; return value?.trim().toUpperCase() ?? null; }, normalizeSenderNumber: (value) => value || null, isMerchantReceiverNumber: () => false },
    "@/lib/data/admin-orders": { getAdminOrders: async () => { state.orderHydrationCalls = (state.orderHydrationCalls ?? 0) + 1; return [{ paymentTransactionId: "SENSITIVE-TRX", paymentSenderNumber: "+8801711223344", paymentRef: "/api/admin/orders/LL-2026-12345/evidence" }]; } },
    "next/server": { NextResponse, NextRequest },
    "@/lib/auth": { requireActionRole: async (roles) => gate(roles), getVerifiedSessionUser: async () => state.user,
      requireRole: (_session, roles) => gate(roles) },
    "@/lib/prisma": { getPrismaErrorCode: (error) => error?.code ?? null, requireDatabase: async (callback) => { state.databaseCalls = (state.databaseCalls ?? 0) + 1; return callback(db); } },
    "@/lib/data/media": { MediaError: class extends Error {}, deleteManagedImage: async () => { throw Error("No deletes in tests"); } },
    // System alerts are a no-op here; occurrences are only recorded for assertions.
    "@/lib/alert": { raiseSystemAlert: (code, options) => { state.alerts.push({ code, correlationId: options?.correlationId }); },
      isDatabaseOutage: (error) => error?.name === "DatabaseUnavailableError" },
    "@/lib/cloudinary": {
      uploadBuffer: async (_bytes, options) => { state.uploads.push(options); if (state.uploadError) throw state.uploadError; state.afterCloudUpload?.(); return state.uploadResult ?? { public_id: `${options.folder}/${options.public_id}`, type: options.type, format: "png", bytes: png.length, secure_url: "https://res.cloudinary.com/approved/image/authenticated/NEVER-EXPOSE.png" }; },
      uploadToCloudinary: async (_file, folder) => { state.cloudUploads.push(folder); if (state.cloudUploadFails) return null; return { url: `https://res.cloudinary.com/approved/image/upload/${folder}/return.png`, provider: "cloudinary" }; },
      destroyImage: async (...args) => { state.cloudDeletes.push(args); throw Error("Unexpected remote delete"); },
      cloudinary: { uploader: { destroy: async (...args) => { state.cloudDeletes.push(args); throw Error("Unexpected remote delete"); } },
        api: { delete_resources_by_asset_ids: async (...args) => { state.cloudDeletes.push(args); throw Error("Unexpected remote delete"); } }, utils: { private_download_url: (publicId, format, options) => { state.downloads.push({ publicId, format, options }); return state.signedUrl ?? `https://api.cloudinary.com/v1_1/${options.cloud_name}/image/download?signature=SECRET&expires_at=${options.expires_at}`; } } },
    },
  };
  const modules = new Map();
  async function make(specifier, parent = path.join(root, "__entry.ts")) {
    const key = mocks[specifier] ? specifier : specifier.startsWith("node:") ? specifier
      : specifier.startsWith("@/") ? path.join(root, specifier.slice(2)) + ".ts" : path.resolve(path.dirname(parent), specifier);
    if (modules.has(key)) return modules.get(key);
    if (mocks[specifier] || specifier.startsWith("node:")) {
      const exports = mocks[specifier] ?? await import(specifier);
      const module = new SyntheticModule(Object.keys(exports), function () { for (const [name, value] of Object.entries(exports)) this.setExport(name, value); }, { context, identifier: key });
      modules.set(key, module); return module;
    }
    let source = await readFile(key, "utf8");
    // Test-only access to the private helper, to assert original error identity.
    if (state.exposeLocalSave && key === path.join(root, "app/api/upload/route.ts")) source += "\nexport { saveLocally };";
    const module = new SourceTextModule(stripTypeScriptTypes(source), { context, identifier: key,
      importModuleDynamically: async (specifier, referencing) => {
        const child = await make(specifier, referencing.identifier);
        if (child.status === "unlinked") await child.link((s, ref) => make(s, ref.identifier));
        if (child.status === "linked") await child.evaluate();
        return child;
      },
    });
    modules.set(key, module); return module;
  }
  async function load(file) {
    const module = await make(path.join(root, file));
    if (module.status === "unlinked") await module.link((s, ref) => make(s, ref.identifier));
    if (module.status === "linked") await module.evaluate();
    return module.namespace;
  }
  function staff(role = "SUPPORT_MANAGER") { state.user = { id: "staff", role, name: "Test", email: "staff@example.invalid" }; }
  function cloud() { Object.assign(state.env, { CLOUDINARY_CLOUD_NAME: "approved", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret" }); }
  async function local(filename = "proof.png") { await mkdir(path.join(temp, ".uploads/payments"), { recursive: true }); await writeFile(path.join(temp, ".uploads/payments", filename), png); }
  return { temp, state, context, load, staff, cloud, local, close: () => rm(temp, { recursive: true, force: true }) };
}
const localRequest = (route, segments) => route.GET(new NextRequest("https://shop.invalid/uploads/" + segments.join("/")), { params: Promise.resolve({ path: segments }) });
const evidenceRequest = (route, number = "LL-2026-12345", query = "") => route.GET(new NextRequest("https://shop.invalid/api/admin/orders/" + number + "/evidence" + query), { params: Promise.resolve({ orderNumber: number }) });
function privateHeaders(response) {
  assert.match(response.headers.get("cache-control"), /private/);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("cdn-cache-control"), "no-store");
  assert.equal(response.headers.get("vercel-cdn-cache-control"), "no-store");
  assert.equal(response.headers.get("vary"), "Cookie");
}
async function withHarness(callback) { const h = await harness(); try { await callback(h); } finally { await h.close(); } }

for (const segments of [["payments", "proof.png"], ["mukra", "payments", "proof.png"]]) {
  test(`local private access: ${segments.join("/")}`, () => withHarness(async (h) => {
    const route = await h.load("app/uploads/[...path]/route.ts"); await h.local();
    let res = await localRequest(route, segments); assert.equal(res.status, 401); privateHeaders(res);
    for (const role of ["CUSTOMER", "INVENTORY_MANAGER", "SEO_MANAGER"]) { h.staff(role); res = await localRequest(route, segments); assert.equal(res.status, 403); privateHeaders(res); }
    for (const role of ["SUPER_ADMIN", "SUPPORT_MANAGER"]) { h.staff(role); res = await localRequest(route, segments); assert.equal(res.status, 200); privateHeaders(res); assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png); }
  }));
}

test("local serving rejects traversal, nested paths, unsupported images and symlink escapes", () => withHarness(async (h) => {
  const route = await h.load("app/uploads/[...path]/route.ts"); h.staff(); await h.local();
  for (const segments of [["payments", "..", "products", "proof.png"], ["payments", "%2e%2e", "proof.png"], ["payments", "%252e%252e.png"], ["mukra", ".", "payments", "proof.png"], ["payments", "nested", "proof.png"], ["payments", "a.svg"], ["payments", "a\\b.png"]]) {
    const res = await localRequest(route, segments); assert.equal(res.status, 404, segments.join("/")); privateHeaders(res);
  }
  await writeFile(path.join(h.temp, "outside.png"), png);
  await symlink(path.join(h.temp, "outside.png"), path.join(h.temp, ".uploads/payments/link.png"));
  assert.equal((await localRequest(route, ["payments", "link.png"])).status, 404);
}));

test("unrelated public products remain accessible, but cannot alias private payment files", () => withHarness(async (h) => {
  const route = await h.load("app/uploads/[...path]/route.ts"); await h.local();
  const dir = path.join(h.temp, ".uploads/products"); await mkdir(dir); await writeFile(path.join(dir, "public.png"), png);
  let res = await localRequest(route, ["products", "public.png"]); assert.equal(res.status, 200); assert.match(res.headers.get("cache-control"), /public/);
  await symlink(path.join(h.temp, ".uploads/payments/proof.png"), path.join(dir, "private.png"));
  res = await localRequest(route, ["products", "private.png"]); assert.equal(res.status, 404);
}));

test("order endpoint authenticates before database/storage access", () => withHarness(async (h) => {
  const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts");
  let res = await evidenceRequest(route); assert.equal(res.status, 401); privateHeaders(res);
  h.staff("CUSTOMER"); res = await evidenceRequest(route); assert.equal(res.status, 403); privateHeaders(res);
  assert.equal(h.state.databaseCalls, undefined); assert.equal(h.state.remoteRequests.length, 0);
}));

test("order endpoint binds evidence to the persisted requested order, ignoring attacker URL selectors", () => withHarness(async (h) => {
  const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts"); h.staff(); await h.local();
  for (const paymentRef of ["/uploads/payments/proof.png", "/uploads/mukra/payments/proof.png"]) {
    h.state.orders.set("LL-2026-12345", { paymentRef, paymentMethod: "BKASH" });
    const res = await evidenceRequest(route, "LL-2026-12345", "?url=https://evil.invalid/proof.png&filename=other.png");
    assert.equal(res.status, 200); privateHeaders(res); assert.equal(h.state.lookedUp, "LL-2026-12345"); assert.equal(h.state.remoteRequests.length, 0);
  }
  assert.equal((await evidenceRequest(route, "LL-2026-99999")).status, 404);
  for (const paymentRef of ["https://evil.invalid/a.png", "/uploads/returns/a.png", "/uploads/mukra/payments/%2e%2e/a.png"]) {
    h.state.orders.set("LL-2026-12345", { paymentRef, paymentMethod: "BKASH" }); assert.equal((await evidenceRequest(route)).status, 404);
  }
  h.state.orders.set("LL-2026-12345", { paymentRef: "/uploads/payments/proof.png", paymentMethod: "COD" });
  assert.equal((await evidenceRequest(route)).status, 404);
}));

test("authenticated Cloudinary uploads return only an opaque reference", () => withHarness(async (h) => {
  h.cloud(); const server = await h.load("lib/payment-evidence-server.ts");
  const result = await server.uploadPrivatePaymentEvidence(Buffer.from(png));
  assert.equal(h.state.uploads.length, 1); const options = h.state.uploads[0];
  assert.equal(options.type, "authenticated"); assert.equal(options.overwrite, false); assert.equal(options.folder, "mukra/payments");
  assert.match(result.url, /^cloudinary:authenticated:approved\/mukra\/payments\//);
  assert.doesNotMatch(JSON.stringify(result), /https:|test-secret|test-key|signature|NEVER-EXPOSE/);
  h.state.uploadResult = { public_id: "mukra/payments/public", format: "png", type: "upload" };
  await assert.rejects(server.uploadPrivatePaymentEvidence(Buffer.from(png)));
}));

for (const reference of ["cloudinary:authenticated:approved/mukra/payments/private-id.png", "https://res.cloudinary.com/approved/image/upload/v123/mukra/payments/legacy.png"]) {
  test(`server-only signed delivery: ${reference.startsWith("cloudinary:") ? "new authenticated" : "legacy public asset"}`, () => withHarness(async (h) => {
    h.cloud(); h.staff(); const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts");
    h.state.orders.set("LL-2026-12345", { paymentRef: reference, paymentMethod: "NAGAD" });
    const res = await evidenceRequest(route); assert.equal(res.status, 200); privateHeaders(res);
    assert.equal(res.headers.get("location"), null); assert.equal(res.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), png);
    const signed = h.state.downloads[0]; assert.equal(signed.options.type, reference.startsWith("cloudinary:") ? "authenticated" : "upload");
    assert.ok(signed.options.expires_at <= Math.floor(Date.now() / 1000) + 60);
    assert.equal(h.state.remoteRequests[0].options.redirect, "error"); assert.equal(h.state.remoteRequests[0].options.cache, "no-store");
    assert.equal(h.state.orders.get("LL-2026-12345").paymentRef, reference, "No legacy record rewrite or asset migration");
  }));
}

test("Cloudinary policy fails closed on missing/conflicting config and wrong accounts", () => withHarness(async (h) => {
  const server = await h.load("lib/payment-evidence-server.ts");
  assert.throws(() => server.paymentCloudinaryPolicy()); h.cloud();
  h.state.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "different";
  assert.throws(() => server.paymentCloudinaryPolicy()); assert.equal(h.state.uploads.length, 0);
  h.state.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "approved";
  assert.equal(server.paymentCloudinaryPolicy().cloudName, "approved");
  assert.equal(server.normalizeServerPaymentScreenshotUrl("https://res.cloudinary.com/other/image/upload/a.png"), null);
}));

test("exact server/browser mismatch: structural validation is environment-independent; only server authorizes cloud policy", () => withHarness(async (h) => {
  h.cloud(); h.state.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "different";
  const shared = await h.load("lib/payment-evidence.ts"); const server = await h.load("lib/payment-evidence-server.ts");
  const url = "https://res.cloudinary.com/approved/image/upload/mukra/payments/proof.png";
  const serverStructural = shared.normalizePaymentScreenshotUrl(url); h.context.window = {};
  assert.equal(shared.normalizePaymentScreenshotUrl(url), serverStructural);
  assert.throws(() => server.normalizeServerPaymentScreenshotUrl(url));
  const endpoint = shared.adminPaymentEvidenceUrl("#LL-2026-12345", url);
  assert.equal(endpoint, "/api/admin/orders/LL-2026-12345/evidence");
  assert.equal(shared.adminPaymentEvidenceUrl("#LL-2026-12345", endpoint), endpoint);
  assert.equal(shared.adminPaymentEvidenceUrl("#LL-2026-12345", "/api/admin/orders/LL-2026-99999/evidence"), null);
}));

test("Cloudinary endpoint rejects wrong account, SDK URL redirects/SSRF, non-images and oversized bodies", () => withHarness(async (h) => {
  h.cloud(); h.staff(); const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts");
  h.state.orders.set("LL-2026-12345", { paymentRef: "cloudinary:authenticated:other/mukra/payments/a.png", paymentMethod: "BKASH" });
  assert.equal((await evidenceRequest(route)).status, 404); assert.equal(h.state.remoteRequests.length, 0);
  h.state.orders.set("LL-2026-12345", { paymentRef: "cloudinary:authenticated:approved/mukra/payments/a.png", paymentMethod: "BKASH" });
  h.state.signedUrl = "https://evil.invalid/a"; assert.equal((await evidenceRequest(route)).status, 503); assert.equal(h.state.remoteRequests.length, 0);
  delete h.state.signedUrl;
  h.state.fetch = () => new Response("<script>bad</script>", { headers: { "content-type": "text/html" } }); assert.equal((await evidenceRequest(route)).status, 503);
  h.state.fetch = () => new Response(new Uint8Array(5 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } }); assert.equal((await evidenceRequest(route)).status, 503);
  h.state.fetch = () => { throw Error("redirect disallowed"); }; const res = await evidenceRequest(route); assert.equal(res.status, 503); privateHeaders(res);
}));

function formRequest(purpose, orderId) {
  const form = new FormData(); form.append("file", new File([png], "proof.png", { type: "image/png" }));
  form.append("folder", `mukra/${purpose === "return" ? "returns" : purpose === "hero" ? "hero" : "payments"}`);
  if (orderId) form.append("orderId", orderId);
  return new NextRequest(`https://shop.invalid/api/upload?purpose=${purpose}`, { method: "POST", body: form });
}

test("upload authentication/purpose restrictions and private payment response", () => withHarness(async (h) => {
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 401);
  h.staff("CUSTOMER"); assert.equal((await route.POST(formRequest("hero"))).status, 403);
  assert.equal((await route.POST(formRequest("bad"))).status, 403);
  let res = await route.POST(formRequest("payment")); assert.equal(res.status, 201); privateHeaders(res);
  let body = await res.json(); assert.match(body.data.url, /^payment-evidence:v1\./);
  h.cloud(); res = await route.POST(formRequest("payment")); assert.equal(res.status, 201); privateHeaders(res);
  body = await res.json(); assert.match(body.data.url, /^payment-evidence:v1\./); assert.doesNotMatch(JSON.stringify(body), /secure_url|https:|test-secret|test-key/);
}));

test("existing return ownership and delivery checks remain; returns do not use private payment upload", () => withHarness(async (h) => {
  h.cloud(); h.staff("CUSTOMER"); const route = await h.load("app/api/upload/route.ts");
  h.state.orders.set("LL-2026-12345", { id: "return-order", userId: "other", status: "DELIVERED" });
  assert.equal((await route.POST(formRequest("return", "return-order"))).status, 403);
  h.state.orders.get("LL-2026-12345").userId = "staff"; h.state.orders.get("LL-2026-12345").status = "SHIPPED";
  assert.equal((await route.POST(formRequest("return", "return-order"))).status, 403);
  h.state.orders.get("LL-2026-12345").status = "DELIVERED";
  const res = await route.POST(formRequest("return", "return-order")); assert.equal(res.status, 201);
  assert.equal(h.state.uploads.length, 0); assert.deepEqual(h.state.cloudUploads, ["mukra/returns"]);
}));

test("customer confirmation has acknowledgement, no stored image; admin images cannot use public optimization", async () => {
  const confirmation = await readFile(path.join(root, "components/checkout/StepConfirmation.tsx"), "utf8");
  assert.doesNotMatch(confirmation, /<Image|src=|next\/image/); assert.match(confirmation, /Payment evidence submitted/);
  for (const filename of ["components/admin/ScreenshotViewer.tsx", "components/admin/OrderDetailSheet.tsx"]) {
    const text = await readFile(path.join(root, filename), "utf8"); assert.match(text, /adminPaymentEvidenceUrl/); assert.match(text, /unoptimized/); assert.doesNotMatch(text, /imageDeliveryProps|normalizePaymentScreenshotUrl/);
  }
  const payment = await readFile(path.join(root, "components/checkout/StepPayment.tsx"), "utf8");
  assert.match(payment, /src=\{localPreview\}/); assert.doesNotMatch(payment, /src=\{screenshotUrl/);
  const config = await readFile(path.join(root, "next.config.ts"), "utf8");
  assert.match(config, /\/uploads\/payments\/:path\*/); assert.match(config, /\/uploads\/mukra\/payments\/:path\*/); assert.match(config, /Vercel-CDN-Cache-Control/);
});

for (const [name, config] of [
  ["partial server credentials", { CLOUDINARY_CLOUD_NAME: "approved" }],
  ["public name alone", { NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "different" }],
  ["present but empty credentials", { CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "" }],
  ["unsupported URL alone", { CLOUDINARY_URL: "cloudinary://unused" }],
  ["conflicting cloud names", { CLOUDINARY_CLOUD_NAME: "approved", CLOUDINARY_API_KEY: "test", CLOUDINARY_API_SECRET: "test", NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "different" }],
]) {
  test(`R-02: ${name} fails at cloud policy with a valid signing secret, before any storage`, () => withHarness(async (h) => {
    h.staff("CUSTOMER"); Object.assign(h.state.env, config);
    const authorization = await h.load("lib/payment-evidence-authorization.ts");
    assert.doesNotThrow(() => authorization.assertPaymentEvidenceAuthorizationConfigured());
    const server = await h.load("lib/payment-evidence-server.ts");
    assert.throws(() => server.paymentEvidenceUsesCloudinary());
    const route = await h.load("app/api/upload/route.ts");
    const res = await route.POST(formRequest("payment"));
    assert.equal(res.status, 503); privateHeaders(res);
    assert.doesNotMatch(await res.text(), /test-secret|cloudinary:\/\//);
    assert.equal(h.state.uploads.length, 0); assert.equal(h.state.cloudUploads.length, 0);
    assert.equal(h.state.localOpens.length, 0); assert.equal(h.state.unlinks.length, 0);
    assert.equal(h.state.cloudDeletes.length, 0);
    await assert.rejects(fs.stat(path.join(h.temp, ".uploads")), { code: "ENOENT" });
  }));
}

test("R-02: fully absent Cloudinary configuration and valid signing secret use local payment storage", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  const server = await h.load("lib/payment-evidence-server.ts");
  assert.equal(server.paymentEvidenceUsesCloudinary(), false);
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 201); privateHeaders(res);
  const body = await res.json(); assert.equal(body.data.provider, "local");
  assert.equal(h.state.localOpens.length, 1); assert.equal(h.state.uploads.length, 0);
  assert.equal(body.data.cleanupPaymentUpload, undefined);
}));

test("R-02: complete matching Cloudinary configuration and valid signing secret use authenticated remote storage", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.cloud(); h.state.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "approved";
  const server = await h.load("lib/payment-evidence-server.ts");
  assert.equal(server.paymentEvidenceUsesCloudinary(), true);
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 201); privateHeaders(res);
  const body = await res.json(); assert.equal(body.data.provider, "cloudinary");
  assert.equal(h.state.uploads.length, 1); assert.equal(h.state.localOpens.length, 0);
  assert.equal(h.state.unlinks.length, 0); assert.equal(h.state.cloudDeletes.length, 0);
}));

test("R-02: missing signing secret fails before storage even with complete valid Cloudinary configuration", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.cloud(); delete h.state.env.AUTH_SECRET;
  const server = await h.load("lib/payment-evidence-server.ts");
  assert.equal(server.paymentEvidenceUsesCloudinary(), true);
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.equal(h.state.uploads.length, 0); assert.equal(h.state.localOpens.length, 0);
}));

test("legacy reference compatibility, canonical aliases, and strict reference rejection", () => withHarness(async (h) => {
  const shared = await h.load("lib/payment-evidence.ts");
  assert.equal(shared.normalizePaymentScreenshotUrl("/uploads/payments/proof_123-xyz.PNG"), "/uploads/mukra/payments/proof_123-xyz.PNG");
  const transformed = "https://res.cloudinary.com/approved/image/upload/f_auto,q_auto/v123/mukra/payments/proof.png?_a=legacy";
  const parsed = shared.parsePaymentEvidenceReference(transformed);
  assert.equal(parsed.publicId, "mukra/payments/proof"); assert.equal(parsed.format, "png");
  for (const value of ["//evil.invalid/a.png", "https://res.cloudinary.com.evil.invalid/approved/image/upload/a.png", "https://user@res.cloudinary.com/approved/image/upload/a.png", "https://res.cloudinary.com/approved/video/upload/a.png", "https://res.cloudinary.com/approved/image/upload/%252e%252e/a.png", "/uploads/mukra/payments/a.svg", "/uploads/payments/a.png?x=1"]) assert.equal(shared.parsePaymentEvidenceReference(value), null, value);
  await h.local("proof_123-xyz.PNG"); h.staff();
  const route = await h.load("app/uploads/[...path]/route.ts");
  assert.equal((await localRequest(route, ["payments", "proof_123-xyz.PNG"])).headers.get("content-type"), "image/png");
}));

for (const role of ["INVENTORY_MANAGER", "SEO_MANAGER", "SUPPORT_MANAGER", "SUPER_ADMIN"]) {
  test(`F-01: serialized admin hydration authorizes order data before loading (${role})`, () => withHarness(async (h) => {
    const { loadAdminOrderHydration } = await h.load("lib/data/admin-order-hydration.ts");
    const orders = await loadAdminOrderHydration(role);
    const serialized = JSON.stringify({ orders });
    if (["INVENTORY_MANAGER", "SEO_MANAGER"].includes(role)) {
      assert.equal(serialized, '{"orders":[]}');
      assert.doesNotMatch(serialized, /SENSITIVE-TRX|8801711223344|paymentRef|paymentTransactionId|paymentSenderNumber/);
      assert.equal(h.state.orderHydrationCalls, undefined);
    } else {
      assert.match(serialized, /SENSITIVE-TRX/); assert.equal(h.state.orderHydrationCalls, 1);
    }
    const layout = await readFile(path.join(root, "app/admin/layout.tsx"), "utf8");
    assert.match(layout, /loadAdminOrderHydration\(user.role\)/);
    assert.doesNotMatch(layout, /getAdminOrders\(/);
  }));
}

function walletInput(authorization, transactionId = "PAYMENT-123") {
  return {
    items: [{ productId: "product-1", name: "Dress", color: "Black", size: "M", quantity: 1, price: 100 }],
    contact: { name: "Test", email: "test@example.invalid", phone: "+8801711223344" },
    shipping: { address: "Test", city: "Dhaka", zip: "1205", country: "Bangladesh", method: "standard", giftWrap: false },
    payment: { method: "BKASH", senderNumber: "+8801711223344", transactionId, screenshotUrl: authorization },
  };
}
const uploader = { id: "customer-a", name: "Test", email: "test@example.invalid" };
function signClaim(h, claim) {
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url");
  const mac = crypto.createHmac("sha256", h.state.env.AUTH_SECRET).update("mukra:payment-evidence-upload:v1:" + payload).digest("base64url");
  return `payment-evidence:v1.${payload}.${mac}`;
}

test("F-02: uploader-bound payment authorization rejects foreign, wrong-purpose, fabricated, tampered and expired submissions", () => withHarness(async (h) => {
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const ref = "/uploads/mukra/payments/proof.png";
  const valid = authorization.authorizePaymentEvidenceUpload(ref, uploader.id);
  const claim = JSON.parse(Buffer.from(valid.split(".")[1], "base64url").toString());
  const wrongPurpose = signClaim(h, { ...claim, purpose: "return" });
  const expired = signClaim(h, { ...claim, issuedAt: claim.issuedAt - 7201, expiresAt: claim.expiresAt - 7201 });
  const fabricated = valid.slice(0, -8) + "AAAAAAAA";
  for (const [token, user] of [[valid, { ...uploader, id: "customer-b" }], [wrongPurpose, uploader], [expired, uploader], [fabricated, uploader], [ref, uploader], ["/uploads/returns/proof.png", uploader], ["https://res.cloudinary.com/approved/image/authenticated/mukra/returns/foreign.png", uploader]]) {
    await assert.rejects(createOrder(walletInput(token), user), /screenshot authorization/);
  }
  assert.throws(() => authorization.authorizePaymentEvidenceUpload("/uploads/returns/proof.png", uploader.id));
  assert.equal(h.state.orders.size, 0); assert.equal(h.state.stock, 50);
  const result = await createOrder(walletInput(valid), uploader);
  assert.equal(result.order.paymentRef, ref);
  assert.equal(h.state.orders.size, 1); assert.equal(h.state.stock, 49);
  assert.equal(h.state.transactionOptions.isolationLevel, "Serializable");
}));

test("F-02: one reference cannot be reused across orders, including concurrent attempts and cancelled orders", () => withHarness(async (h) => {
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const ref = "/uploads/mukra/payments/replay.png";
  const token = authorization.authorizePaymentEvidenceUpload(ref, uploader.id);
  const results = await Promise.allSettled([createOrder(walletInput(token, "TRX-ONE"), uploader), createOrder(walletInput(token, "TRX-TWO"), uploader)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  assert.equal(h.state.orders.size, 1); assert.equal(h.state.stock, 49);
  [...h.state.orders.values()][0].status = "CANCELLED";
  const newTokenSameReference = authorization.authorizePaymentEvidenceUpload(ref, uploader.id);
  await assert.rejects(createOrder(walletInput(newTokenSameReference, "TRX-THREE"), uploader), /already used/);
  assert.equal(h.state.stock, 49);
}));

test("F-02: serialization failure rolls back both order attachment and stock; no unsafe lower-isolation fallback", () => withHarness(async (h) => {
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const token = authorization.authorizePaymentEvidenceUpload("/uploads/mukra/payments/rollback.png", uploader.id);
  h.state.transactionFailure = { code: "P2034" };
  await assert.rejects(createOrder(walletInput(token), uploader), (error) => error.code === "ORDER_TRANSACTION_RETRY_EXHAUSTED");
  assert.equal(h.state.orders.size, 0); assert.equal(h.state.stock, 50);
  delete h.state.transactionFailure;
  await createOrder(walletInput(token), uploader);
  assert.equal(h.state.orders.size, 1); assert.equal(h.state.stock, 49);
  assert.equal(h.state.transactionOptions.isolationLevel, "Serializable");
}));

test("F-02: only completed payment uploads issue authorizations; missing signing configuration fails closed", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  const route = await h.load("app/api/upload/route.ts");
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const response = await route.POST(formRequest("payment")); assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.data.publicId, undefined);
  const reference = authorization.verifyPaymentEvidenceUpload(body.data.url, "staff");
  assert.match(reference, /^\/uploads\/mukra\/payments\//);
  assert.throws(() => authorization.verifyPaymentEvidenceUpload(body.data.url, "other-customer"));
  delete h.state.env.AUTH_SECRET;
  const unavailable = await route.POST(formRequest("payment")); assert.equal(unavailable.status, 503); privateHeaders(unavailable);
}));

test("F-03: concurrent same-name payment uploads retain distinct bytes, retry UUID collisions and cannot replace an order's evidence", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  h.context.Date = class extends Date { static now() { return 1800000000000; } };
  const route = await h.load("app/api/upload/route.ts");
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  h.state.uuids = [ids[0], ids[0], ids[1]];
  const byteSets = [Uint8Array.from([...png, 1]), Uint8Array.from([...png, 2])];
  async function upload(bytes) {
    const form = new FormData(); form.append("file", new File([bytes], "same-receipt.png", { type: "image/png" }));
    const res = await route.POST(new NextRequest("https://shop.invalid/api/upload?purpose=payment", { method: "POST", body: form }));
    assert.equal(res.status, 201); const body = await res.json();
    return authorization.verifyPaymentEvidenceUpload(body.data.url, "staff");
  }
  const refs = await Promise.all(byteSets.map(upload)); assert.notEqual(refs[0], refs[1]);
  const server = await h.load("lib/payment-evidence-server.ts");
  for (let i = 0; i < refs.length; i += 1) assert.deepEqual((await server.readLocalPaymentEvidence(refs[i].split("/").at(-1))).bytes, byteSets[i]);
  // Attach the first file, then force another attempted collision with its ID.
  h.state.orders.set("LL-2026-12345", { paymentMethod: "BKASH", paymentRef: refs[0] });
  h.state.uuids = [refs[0].split("/").at(-1).slice(0, -4), "33333333-3333-4333-8333-333333333333"];
  await upload(Uint8Array.from([...png, 3]));
  h.staff(); const endpoint = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts");
  assert.deepEqual(new Uint8Array(await (await evidenceRequest(endpoint)).arrayBuffer()), byteSets[0]);
}));

test("F-03: exhausted filename collisions fail without overwriting existing evidence", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  const id = "11111111-1111-4111-8111-111111111111";
  await h.local(`${id}.png`); h.state.uuids = Array(5).fill(id);
  const route = await h.load("app/api/upload/route.ts");
  const response = await route.POST(formRequest("payment"));
  assert.equal(response.status, 503);
  assert.deepEqual(new Uint8Array(await readFile(path.join(h.temp, ".uploads/payments", `${id}.png`))), png);
}));

test("F-02: authenticated cloud upload authorization is accepted only for its uploader; legacy bare submissions are rejected", () => withHarness(async (h) => {
  h.cloud(); h.staff("CUSTOMER");
  const route = await h.load("app/api/upload/route.ts");
  const response = await route.POST(formRequest("payment")); assert.equal(response.status, 201);
  const body = await response.json();
  const { createOrder } = await h.load("lib/data/orders.ts");
  const result = await createOrder(walletInput(body.data.url), { ...uploader, id: "staff" });
  assert.match(result.order.paymentRef, /^cloudinary:authenticated:approved\/mukra\/payments\//);
  const shared = await h.load("lib/payment-evidence.ts");
  assert.equal(shared.normalizePaymentEvidenceSubmission(result.order.paymentRef), null);
  assert.equal(shared.normalizePaymentEvidenceSubmission("/uploads/mukra/payments/old.png"), null);
  const validation = await readFile(path.join(root, "lib/validations.ts"), "utf8");
  assert.match(validation, /normalizePaymentEvidenceSubmission\(values.screenshotUrl\)/);
  assert.match(validation, /normalizePaymentEvidenceSubmission\(payment.screenshotUrl\)/);
}));

test("F-02: existing dependency-backed fixtures produce verifiable synthetic upload authorizations", () => withHarness(async (h) => {
  const fixture = await h.load("tests/support/payment-evidence.ts");
  const authorization = await h.load("lib/payment-evidence-authorization.ts");
  const ref = "/uploads/mukra/payments/fixture.png";
  assert.equal(authorization.verifyPaymentEvidenceUpload(fixture.paymentAuthorizationFixture(ref), "user-1"), ref);
}));

test("F-02 regression: COD ignores stray wallet evidence and retains its existing transaction behavior", () => withHarness(async (h) => {
  delete h.state.env.AUTH_SECRET;
  const { createOrder } = await h.load("lib/data/orders.ts");
  const input = walletInput("not-an-authorization"); input.payment.method = "COD";
  const result = await createOrder(input, uploader);
  assert.equal(result.order.paymentRef, undefined);
  assert.equal(result.order.paymentTransactionId, undefined);
  assert.equal(result.order.paymentSenderNumber, undefined);
  assert.equal(h.state.transactionOptions, undefined);
  assert.equal(h.state.stock, 49);
  const row = [...h.state.orders.values()][0];
  assert.equal(row.paymentRef, null); assert.equal(row.paymentTransactionId, null); assert.equal(row.paymentSenderNumber, null);
}));

// R-01 exercises actual exclusive file creation/removal in isolated temp dirs.
test("R-01: partial local write is removed and original write error is preserved", () => withHarness(async (h) => {
  h.state.exposeLocalSave = true;
  const original = Object.assign(new Error("synthetic original write failure"), { code: "EIO" });
  h.state.writeFailure = original;
  const { saveLocally } = await h.load("app/api/upload/route.ts");
  await assert.rejects(saveLocally(Buffer.from(png), "payments", "png", "proof.png"), (error) => error === original);
  assert.equal(h.state.localOpens.length, 1);
  assert.deepEqual(h.state.unlinks, h.state.localOpens);
  assert.deepEqual(await fs.readdir(path.join(h.temp, ".uploads/payments")), []);
}));

test("R-01: authorization failure after successful local storage removes only this upload", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); await h.local("existing.png");
  h.state.afterPaymentWrite = () => { delete h.state.env.AUTH_SECRET; };
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.match((await res.json()).error, /authorization is unavailable/);
  assert.deepEqual(h.state.unlinks, h.state.localOpens);
  assert.deepEqual(await fs.readdir(path.join(h.temp, ".uploads/payments")), ["existing.png"]);
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(h.temp, ".uploads/payments/existing.png"))), png);
}));

test("R-01: cleanup failure logs no private details and cannot replace the original write error", () => withHarness(async (h) => {
  h.state.exposeLocalSave = true;
  const original = Object.assign(new Error("synthetic original write failure"), { code: "EIO" });
  h.state.writeFailure = original;
  h.state.cleanupFailure = Object.assign(new Error("PRIVATE-PATH credential=NEVER-LOG"), { code: "EACCES" });
  const { saveLocally } = await h.load("app/api/upload/route.ts");
  await assert.rejects(saveLocally(Buffer.from(png), "payments", "png", "proof.png"), (error) => error === original);
  assert.equal(h.state.unlinks.length, 1);
  assert.deepEqual([...await fs.readFile(h.state.localOpens[0])], [...png.slice(0, 4)]);
  assert.match(JSON.stringify(h.state.warnings), /cleanup failed/);
  assert.doesNotMatch(JSON.stringify(h.state.warnings), /PRIVATE-PATH|NEVER-LOG|credential|payments\//);
}));

test("R-01: authorization error response survives cleanup failure", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  h.state.afterPaymentWrite = () => { delete h.state.env.AUTH_SECRET; };
  h.state.cleanupFailure = new Error("PRIVATE-PATH credential=NEVER-LOG");
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.match((await res.json()).error, /authorization is unavailable/);
  assert.equal(h.state.unlinks.length, 1);
  assert.match(JSON.stringify(h.state.warnings), /cleanup failed/);
  assert.doesNotMatch(JSON.stringify(h.state.warnings), /PRIVATE-PATH|NEVER-LOG|credential/);
}));

test("R-01: EEXIST collision target is never cleaned up after a later attempt fails", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  const oldId = "11111111-1111-4111-8111-111111111111";
  const newId = "22222222-2222-4222-8222-222222222222";
  await h.local(`${oldId}.png`); h.state.uuids = [oldId, newId];
  h.state.writeFailure = new Error("synthetic write failure");
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 503);
  assert.deepEqual(h.state.unlinks, [path.join(h.temp, `.uploads/payments/${newId}.png`)]);
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(h.temp, `.uploads/payments/${oldId}.png`))), png);
}));

test("R-01: exhausted EEXIST collisions never attempt cleanup", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); const id = "11111111-1111-4111-8111-111111111111";
  await h.local(`${id}.png`); h.state.uuids = Array(5).fill(id);
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 503);
  assert.equal(h.state.unlinks.length, 0);
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(h.temp, `.uploads/payments/${id}.png`))), png);
}));

test("R-01: cleanup refuses a replacement file whose inode is not owned by this attempt", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.state.afterPaymentWrite = () => { delete h.state.env.AUTH_SECRET; };
  h.state.beforeCleanup = async (file) => {
    await fs.rename(file, `${file}.original`);
    await fs.writeFile(file, "replacement-not-owned");
  };
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 503);
  assert.equal(h.state.unlinks.length, 0);
  assert.equal(await fs.readFile(h.state.localOpens[0], "utf8"), "replacement-not-owned");
  assert.match(JSON.stringify(h.state.warnings), /ownership changed/);
}));

for (const [name, result] of [
  ["foreign returned ID", { public_id: "mukra/payments/EXISTING-DO-NOT-DELETE", type: "authenticated", format: "png" }],
  ["wrong delivery type", { type: "upload" }],
  ["invalid reference format", { format: "html" }],
  ["existing asset collision", { existing: true }],
]) {
  test(`R-01: ${name} fails closed without unverified Cloudinary deletion (documented orphan limitation)`, () => withHarness(async (h) => {
    h.staff("CUSTOMER"); h.cloud();
    // Use the UUID selected by production for all fields not deliberately invalid.
    const id = "11111111-1111-4111-8111-111111111111"; h.state.uuids = [id];
    h.state.uploadResult = { public_id: `mukra/payments/${id}`, type: "authenticated", format: "png", ...result };
    const route = await h.load("app/api/upload/route.ts");
    const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
    assert.equal(h.state.uploads.length, 1); assert.equal(h.state.uploads[0].overwrite, false);
    assert.equal(h.state.cloudDeletes.length, 0); assert.equal(h.state.unlinks.length, 0);
    assert.match(JSON.stringify(h.state.warnings), /safe cleanup unavailable/);
    assert.doesNotMatch(JSON.stringify(h.state.warnings), /EXISTING-DO-NOT-DELETE|test-secret|test-key|approved/);
    assert.doesNotMatch(await res.text(), /EXISTING-DO-NOT-DELETE|test-secret|test-key/);
  }));
}

test("R-01: cloud storage followed by authorization failure reports orphan limitation without unsafe deletion", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.cloud();
  h.state.afterCloudUpload = () => { delete h.state.env.AUTH_SECRET; };
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.match((await res.json()).error, /authorization is unavailable/);
  assert.equal(h.state.uploads.length, 1); assert.equal(h.state.cloudDeletes.length, 0);
  assert.match(JSON.stringify(h.state.warnings), /cleanup unavailable; an orphan may remain/);
  assert.doesNotMatch(JSON.stringify(h.state.warnings), /test-secret|test-key|approved|payments\//);
}));

test("R-01: failure before exclusive open establishes ownership never attempts cleanup", () => withHarness(async (h) => {
  h.staff("CUSTOMER");
  const id = "11111111-1111-4111-8111-111111111111";
  await h.local(`${id}.png`); h.state.uuids = [id];
  h.state.openFailure = Object.assign(new Error("synthetic denied open"), { code: "EACCES" });
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 503);
  assert.equal(h.state.localOpens.length, 1); assert.equal(h.state.unlinks.length, 0);
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(h.temp, `.uploads/payments/${id}.png`))), png);
}));

test("R-01: unavailable file identity refuses unsafe cleanup and preserves the original failure", () => withHarness(async (h) => {
  h.state.exposeLocalSave = true;
  const original = new Error("synthetic stat failure"); h.state.identityFailure = original;
  const { saveLocally } = await h.load("app/api/upload/route.ts");
  await assert.rejects(saveLocally(Buffer.from(png), "payments", "png", "proof.png"), (error) => error === original);
  assert.equal(h.state.unlinks.length, 0);
  assert.match(JSON.stringify(h.state.warnings), /identity unavailable/);
}));

for (const purpose of ["hero", "return"]) {
  test(`R-01 regression: ${purpose} local uploads retain legacy naming and do not acquire payment cleanup`, () => withHarness(async (h) => {
    // Neither non-payment flow should depend on a payment signing secret.
    delete h.state.env.AUTH_SECRET;
    h.staff(purpose === "hero" ? "SEO_MANAGER" : "CUSTOMER");
    h.state.orders.set("LL-2026-12345", { id: "return-order", userId: "staff", status: "DELIVERED" });
    const route = await h.load("app/api/upload/route.ts");
    const res = await route.POST(formRequest(purpose, purpose === "return" ? "return-order" : undefined));
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.match(body.data.url, new RegExp(`^/uploads/${purpose === "return" ? "returns" : "hero"}/[0-9]+-proof\\.png$`));
    assert.equal(body.data.cleanupPaymentUpload, undefined);
    assert.equal(h.state.localOpens.length, 0); assert.equal(h.state.unlinks.length, 0);
  }));
}

// PR #54 remediation: deterministic contract doubles are NOT PostgreSQL SSI.
test("M1: P2034 retries the whole wallet operation, revalidates, and deducts stock once", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/retry.png", uploader.id);
  h.state.transactionFailures = [{ code: "P2034" }, { code: "P2034" }];
  const result = await createOrder(walletInput(token), uploader);
  assert.equal(h.state.transactionAttempts.length, 3);
  assert.ok(h.state.transactionAttempts.every((options) => options.isolationLevel === "Serializable"));
  assert.equal(h.state.catalogueCalls, 3); assert.equal(h.state.validationCalls, 3);
  assert.equal(h.state.delays.length, 2);
  assert.ok(h.state.delays[0] >= 50 && h.state.delays[0] <= 100);
  assert.ok(h.state.delays[1] >= 100 && h.state.delays[1] <= 200);
  assert.equal(h.state.stock, 49); assert.equal(h.state.orders.size, 1);
  assert.equal(result.order.total, 180);
}));

test("M1: exhaustion is bounded and sanitized, with no durable writes", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder, OrderTransactionRetryExhaustedError } = await h.load("lib/data/orders.ts");
  h.state.transactionFailure = Object.assign(new Error("PRIVATE database invocation sender=NEVER-LOG"), { code: "P2034" });
  const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/exhaust.png", uploader.id);
  await assert.rejects(createOrder(walletInput(token), uploader), (error) => {
    assert.ok(error instanceof OrderTransactionRetryExhaustedError);
    assert.doesNotMatch(error.message, /PRIVATE|NEVER-LOG|P2034/); return true;
  });
  assert.equal(h.state.transactionAttempts.length, 3); assert.equal(h.state.delays.length, 2);
  assert.equal(h.state.orders.size, 0); assert.equal(h.state.stock, 50);
}));

for (const code of ["P2002", "P2003", "P1001", "ECONNRESET"]) {
  test(`M1: ${code} is never retried, including unknown commit outcomes`, () => withHarness(async (h) => {
    const auth = await h.load("lib/payment-evidence-authorization.ts");
    const { createOrder } = await h.load("lib/data/orders.ts");
    h.state.transactionFailure = { code, meta: { target: ["paymentTransactionId"] } };
    const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/nonretry.png", uploader.id);
    await assert.rejects(createOrder(walletInput(token), uploader));
    assert.equal(h.state.transactionAttempts.length, 1); assert.equal(h.state.delays, undefined);
    assert.equal(h.state.stock, 50); assert.equal(h.state.orders.size, 0);
  }));
}

test("M1: receipt expiry during backoff prevents the next transaction", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/expiry.png", uploader.id);
  h.state.transactionFailures = [{ code: "P2034" }];
  h.state.afterRetryDelay = () => { h.context.Date = class extends Date { static now() { return Date.now() + 7201000; } }; };
  await assert.rejects(createOrder(walletInput(token), uploader), /authorization/);
  assert.equal(h.state.transactionAttempts.length, 1); assert.equal(h.state.stock, 50);
}));

test("M1: evidence claimed during backoff is rejected on retry", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const ref = "/uploads/mukra/payments/claimed.png";
  const token = auth.authorizePaymentEvidenceUpload(ref, uploader.id);
  h.state.transactionFailures = [{ code: "P2034" }];
  h.state.afterRetryDelay = () => h.state.orders.set("other", { paymentRef: ref });
  await assert.rejects(createOrder(walletInput(token), uploader), /already used/);
  assert.equal(h.state.transactionAttempts.length, 2); assert.equal(h.state.orders.size, 1);
  assert.equal(h.state.stock, 50);
}));

test("M1: uniqueness after a serialization abort remains duplicate-TrxID, never another retry", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder, DuplicateTransactionIdError } = await h.load("lib/data/orders.ts");
  const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/unique.png", uploader.id);
  h.state.transactionFailures = [{ code: "P2034" }, { code: "P2002", meta: { target: ["paymentTransactionId"] } }];
  await assert.rejects(createOrder(walletInput(token), uploader), (error) => error instanceof DuplicateTransactionIdError);
  assert.equal(h.state.transactionAttempts.length, 2); assert.equal(h.state.delays.length, 1);
  assert.equal(h.state.stock, 50); assert.equal(h.state.orders.size, 0);
}));

test("M1: foreign authorization and disabled SSLCommerz never enter a transaction", () => withHarness(async (h) => {
  const auth = await h.load("lib/payment-evidence-authorization.ts");
  const { createOrder } = await h.load("lib/data/orders.ts");
  const token = auth.authorizePaymentEvidenceUpload("/uploads/mukra/payments/foreign.png", "someone-else");
  await assert.rejects(createOrder(walletInput(token), uploader), /authorization/);
  const input = walletInput(token); input.payment.method = "SSLCOMMERZ";
  await assert.rejects(createOrder(input, uploader), /unavailable/);
  assert.equal(h.state.transactionAttempts, undefined);
}));

for (const [status, outcome] of [[400, "provider_rejected"], [429, "provider_rejected"], [408, "ambiguous"], [503, "ambiguous"], [null, "ambiguous"]]) {
  test(`M2: safe correlated diagnostics for ${status ?? "unknown transport failure"}`, () => withHarness(async (h) => {
    h.staff("CUSTOMER"); h.cloud();
    const canary = "PRIVATE-SENDER-TRX-SIGNED-URL-SECRET";
    h.state.uploadError = Object.assign(new Error(canary), { httpCode: status, response: { secret: canary } });
    const route = await h.load("app/api/upload/route.ts");
    const response = await route.POST(formRequest("payment"));
    assert.equal(response.status, 503); privateHeaders(response);
    assert.equal(h.state.warnings.length, 1);
    const event = h.state.warnings[0][1];
    assert.match(event.attemptId, /^[a-f0-9]{32}$/);
    assert.equal(event.stage, "upload"); assert.equal(event.outcome, outcome);
    assert.deepEqual(Object.keys(event).sort(), ["attemptId", "event", "outcome", "stage", ...(status === null ? [] : ["status"])].sort());
    assert.doesNotMatch(JSON.stringify(h.state.warnings) + await response.text(), new RegExp(`${canary}|test-secret|test-key|approved|payments/`));
    assert.equal(h.state.cloudDeletes.length, 0);
  }));
}

test("M2: stored-unclaimed diagnostics retain safe correlation and do not delete", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.cloud(); h.state.afterCloudUpload = () => { delete h.state.env.AUTH_SECRET; };
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 503);
  assert.equal(h.state.warnings.length, 1);
  assert.equal(h.state.warnings[0][1].stage, "authorization");
  assert.equal(h.state.warnings[0][1].outcome, "stored_unclaimed");
  assert.match(h.state.warnings[0][1].attemptId, /^[a-f0-9]{32}$/);
  assert.equal(h.state.cloudDeletes.length, 0);
}));

test("L1: new private files/directories are restrictive, existing modes remain unchanged", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 201);
  const bucket = path.join(h.temp, ".uploads/payments");
  assert.equal((await fs.stat(bucket)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(h.state.localOpens[0])).mode & 0o777, 0o600);
  const before = (await fs.stat(bucket)).mode;
  await h.local("legacy.png"); const oldMode = (await fs.stat(path.join(bucket, "legacy.png"))).mode;
  assert.equal((await route.POST(formRequest("payment"))).status, 201);
  assert.equal((await fs.stat(bucket)).mode, before);
  assert.equal((await fs.stat(path.join(bucket, "legacy.png"))).mode, oldMode);
}));

test("L1: pre-existing legacy directory/file modes are not tightened", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); await h.local("legacy.png");
  const bucket = path.join(h.temp, ".uploads/payments");
  const directoryMode = (await fs.stat(bucket)).mode;
  const fileMode = (await fs.stat(path.join(bucket, "legacy.png"))).mode;
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 201);
  assert.equal((await fs.stat(bucket)).mode, directoryMode);
  assert.equal((await fs.stat(path.join(bucket, "legacy.png"))).mode, fileMode);
  assert.equal((await fs.stat(h.state.localOpens[0])).mode & 0o777, 0o600);
}));

test("L2: migration source requires explicit schema and catalog definitions (SQL NOT executed)", async () => {
  const sql = await readFile(path.join(root, "prisma/changes/20261204_order_payment_evidence.sql"), "utf8");
  for (const required of ["mukra.payment_evidence_schema", "conrelid = target_table", "connamespace", "conkey", "convalidated", "pg_get_expr", "indrelid", "indisunique", "indisvalid", "indisready", "indnkeyatts", "indnatts", "indpred", "indexprs", "indnullsnotdistinct", "attnotnull"]) assert.ok(sql.includes(required), required);
  assert.match(sql, /Incompatible existing transaction-ID index definition/);
  assert.doesNotMatch(sql, /CREATE UNIQUE INDEX IF NOT EXISTS/);
  assert.doesNotMatch(sql, /CREATE\s+(?:UNIQUE\s+)?INDEX[^;]*\("paymentRef"\)/i);
});

// Execute the actual non-JSX handlers/effect in memory. This does not substitute
// for the separate React/JSDOM tests or a real Next/browser navigation test.
async function uploadLifecycleProbe(initialDraft) {
  const source = await readFile(path.join(root, "components/checkout/StepPayment.tsx"), "utf8");
  const effect = source.slice(source.indexOf("  useEffect(() => {"), source.indexOf("  const totals ="));
  const handlers = source.slice(source.indexOf("  const setEvidenceAuthorization ="), source.indexOf("  const merchantNumbers ="));
  assert.ok(effect.includes("uploadGeneration.current += 1")); assert.ok(handlers.includes("isCurrent"));
  assert.ok(source.includes("defaultValues: payment ??"));
  assert.ok(source.includes("handleSubmit(prepareSubmission())(event)"));
  const state = {
    receipt: initialDraft?.screenshotUrl ?? "prior-receipt", draft: initialDraft ? structuredClone(initialDraft) : null,
    preview: null, uploading: false, writes: 0, toasts: [], revoked: [], pending: [], orders: [],
  };
  let cleanup, effectSetup, serial = 0;
  const setPayment = (value) => { state.draft = structuredClone(value); state.afterDraftWrite?.(); };
  const context = createContext({
    AbortController, Error, FormData: class { append() {} }, MAX_SCREENSHOT_BYTES: 2097152,
    language: "en", t: () => "error", humanFileSize: () => "2MB", method: "BKASH",
    submittingRef: { current: false }, uploadGeneration: { current: 0 }, uploadController: { current: null },
    uploadingRef: { current: false }, acceptedAuthorization: { current: state.receipt },
    previewUrl: { current: null }, mounted: { current: true }, items: [], shipping: null, contact: null, coupon: null,
    isManualPayment: (method) => ["BKASH", "NAGAD", "ROCKET"].includes(method),
    useEffect: (effect) => { effectSetup = effect; cleanup = effect(); },
    useCheckoutStore: { getState: () => ({ payment: state.draft, setPayment }) }, setPayment,
    URL: { createObjectURL: () => `blob:probe-${++serial}`, revokeObjectURL: (url) => state.revoked.push(url) },
    setValue: (_key, value) => { state.writes++; state.receipt = value; },
    setLocalPreview: (value) => { state.writes++; state.preview = value; },
    setUploading: (value) => { state.writes++; state.uploading = value; },
    setPlacing: () => {}, setSubmitError: () => {}, setError: () => {},
    toast: { success: () => state.toasts.push("success"), error: () => state.toasts.push("error") },
    fetch: (url, options) => {
      if (url === "/api/orders") {
        state.orders.push(JSON.parse(options.body));
        return Promise.resolve({ ok: false, status: 503, json: async () => ({ error: "Synthetic order failure" }) });
      }
      return new Promise((resolve, reject) => state.pending.push({ resolve, reject, options }));
    },
  });
  const module = new SourceTextModule(stripTypeScriptTypes(`${effect}\n${handlers}\nexport { handleScreenshot, removeScreenshot, prepareSubmission };`), { context });
  await module.link(() => { throw Error("Unexpected import"); }); await module.evaluate();
  const start = () => module.namespace.handleScreenshot({ type: "image/png", size: 8 });
  const finish = (index, receipt) => state.pending[index].resolve({ ok: true, json: async () => ({ data: { url: receipt, provider: "local" } }) });
  return {
    state, start, finish, remove: module.namespace.removeScreenshot, prepare: module.namespace.prepareSubmission,
    unmount: () => cleanup(), replayEffects: () => { cleanup(); cleanup = effectSetup(); },
  };
}

test("M3: removal wins over pending success even when abort is ignored", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); p.remove();
  assert.equal(p.state.pending[0].options.signal.aborted, true);
  p.finish(0, "old"); await first;
  assert.equal(p.state.receipt, ""); assert.equal(p.state.preview, null);
  assert.equal(p.state.uploading, false); assert.equal(p.state.toasts.length, 0);
});
test("M3: replacement clears old authorization and stale finally cannot clear newer busy state", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); const second = p.start();
  assert.equal(p.state.receipt, ""); assert.equal(p.state.preview, "blob:probe-2");
  p.finish(0, "old"); await first;
  assert.equal(p.state.uploading, true); assert.equal(p.state.toasts.length, 0);
  p.finish(1, "new"); await second;
  assert.equal(p.state.receipt, "new"); assert.equal(p.state.uploading, false);
  assert.deepEqual(p.state.revoked, ["blob:probe-1"]);
});
test("M3: older success after newer success cannot replace the new receipt or preview", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); const second = p.start();
  p.finish(1, "new"); await second; p.finish(0, "old"); await first;
  assert.equal(p.state.receipt, "new"); assert.equal(p.state.preview, "blob:probe-2");
  assert.deepEqual(p.state.toasts, ["success"]);
});
test("M3: failed request after removal is silent and cannot restore state", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); p.remove();
  p.state.pending[0].reject(new Error("late failure")); await first;
  assert.equal(p.state.receipt, ""); assert.equal(p.state.preview, null); assert.equal(p.state.toasts.length, 0);
});
test("M3: unmount aborts/revokes and late completion makes no state or toast writes", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); p.unmount();
  const writes = p.state.writes; p.finish(0, "old"); await first;
  assert.equal(p.state.writes, writes); assert.equal(p.state.toasts.length, 0);
  assert.equal(p.state.pending[0].options.signal.aborted, true);
  assert.deepEqual(p.state.revoked, ["blob:probe-1"]);
});
test("M3: old failure cannot clear newer success; failed replacement cannot reuse a prior receipt", async () => {
  const p = await uploadLifecycleProbe(); const first = p.start(); const second = p.start();
  p.finish(1, "new"); await second; p.state.pending[0].reject(new Error("old")); await first;
  assert.equal(p.state.receipt, "new"); assert.deepEqual(p.state.toasts, ["success"]);
  const third = p.start(); p.state.pending[2].reject(new Error("replacement failed")); await third;
  assert.equal(p.state.receipt, ""); assert.equal(p.state.preview, null);
});

test("M4: actual confirmation state selection prevents repeat-payment instructions", async () => {
  const source = await readFile(path.join(root, "components/checkout/StepConfirmation.tsx"), "utf8");
  const selection = source.slice(source.indexOf("  const evidenceSubmitted ="), source.indexOf("  /** Method-specific"));
  assert.ok(source.includes("{needsTransfer ? ("));
  const module = new SourceTextModule(stripTypeScriptTypes(`export function select(wallet: boolean, payment: { status: string; screenshotUrl?: string }) { ${selection} return { needsTransfer, walletHeading, walletMessage }; }`));
  await module.link(() => {}); await module.evaluate();
  for (const status of ["UNPAID", "PENDING", "PAID", "FAILED", "REFUNDED"]) {
    for (const evidence of [false, true]) {
      const result = module.namespace.select(true, { status, ...(evidence ? { screenshotUrl: "PRIVATE-REFERENCE" } : {}) });
      assert.equal(result.needsTransfer, status === "UNPAID" && !evidence);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE-REFERENCE/);
      if (evidence && !["FAILED", "REFUNDED"].includes(status)) assert.match(result.walletMessage, /do not send the payment again/);
    }
  }
  assert.equal(module.namespace.select(false, { status: "UNPAID" }).needsTransfer, false);
});

const draftEvidence = () => ({ method: "BKASH", senderNumber: "+8801711223344", transactionId: "DRAFT12345", screenshotUrl: "receipt-A", confirmed: true });

for (const action of ["remove", "replace"]) {
  test(`M3 follow-up: failed submission -> ${action} -> navigate away -> return cannot restore saved evidence`, async () => {
    const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
    await p.prepare()(draft); // Synthetic order-service failure, after saving the draft.
    assert.equal(p.state.orders.length, 1); assert.equal(p.state.draft.screenshotUrl, "receipt-A");
    const pending = action === "replace" ? p.start() : undefined;
    if (action === "remove") p.remove();
    assert.equal(p.state.receipt, "");
    assert.deepEqual(p.state.draft, { ...draft, screenshotUrl: "" }, "Unrelated draft fields must be preserved");
    p.unmount();
    const returned = await uploadLifecycleProbe(p.state.draft);
    assert.equal(returned.state.receipt, "", "Same draft used by Payment's defaultValues on remount");
    await returned.prepare()({ ...draft, screenshotUrl: "receipt-A" });
    assert.equal(returned.state.orders.length, 0);
    if (pending) { p.finish(0, "stale-B"); await pending; }
    assert.equal(p.state.draft.screenshotUrl, "", "Old completion must not mutate even the old saved draft");
    returned.unmount();
  });
  test(`M3 follow-up: retained validated callback after ${action} cannot post old evidence`, async () => {
    const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft); const retained = p.prepare();
    const pending = action === "replace" ? p.start() : undefined;
    if (action === "remove") p.remove();
    await retained(draft); assert.equal(p.state.orders.length, 0);
    if (pending) {
      p.finish(0, "receipt-B"); await pending;
      await retained(draft); // Still invalid even though the replacement is no longer busy.
      await retained({ ...draft, screenshotUrl: "receipt-B" }); // Generation is stale even with the new token.
      assert.equal(p.state.orders.length, 0);
      assert.equal(p.state.draft.screenshotUrl, "receipt-B");
    }
    p.unmount();
  });
}

test("M3 follow-up: deferred validation is invalidated even if validated values match the new accepted token", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
  const validatedCallback = p.prepare(); let resolve;
  const validation = new Promise((done) => { resolve = done; });
  const submit = validation.then(validatedCallback);
  const replacement = p.start(); p.finish(0, "receipt-B"); await replacement;
  resolve({ ...draft, screenshotUrl: "receipt-B" }); await submit;
  assert.equal(p.state.orders.length, 0, "Must compare generation, not merely the token");
  p.unmount();
});

test("M3 follow-up: synchronous pending-upload guard blocks submission before a React rerender", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
  const pending = p.start();
  await p.prepare()(draft); assert.equal(p.state.orders.length, 0);
  p.finish(0, "receipt-B"); await pending;
  await p.prepare()(draft); assert.equal(p.state.orders.length, 0, "Fresh callback with an old validated token must also fail");
  await p.prepare()({ ...draft, screenshotUrl: "receipt-B" });
  assert.equal(p.state.orders.length, 1); assert.equal(p.state.orders[0].payment.screenshotUrl, "receipt-B");
  p.unmount();
});

test("M3 follow-up: unmount invalidates pending validation; Strict Mode effect replay allows new submissions", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft); const old = p.prepare();
  p.replayEffects(); await old(draft); assert.equal(p.state.orders.length, 0);
  await p.prepare()(draft); assert.equal(p.state.orders.length, 1, "Do not capture generation at render time");
  const pending = p.prepare(); p.unmount(); await pending(draft);
  assert.equal(p.state.orders.length, 1);
});

test("M3 follow-up: current upload updates only evidence in the latest draft and stale success cannot revert it", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
  const first = p.start(); const second = p.start();
  p.state.draft = { ...p.state.draft, senderNumber: "latest-edited-sender", confirmed: false };
  p.finish(1, "receipt-C"); await second; p.finish(0, "receipt-B"); await first;
  assert.deepEqual(p.state.draft, { ...draft, senderNumber: "latest-edited-sender", confirmed: false, screenshotUrl: "receipt-C" });
  p.unmount();
});

test("M3 follow-up: immediate pre-dispatch check rejects invalidation by a draft subscriber", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
  p.state.afterDraftWrite = () => { p.state.afterDraftWrite = undefined; p.remove(); };
  await p.prepare()(draft);
  assert.equal(p.state.orders.length, 0); assert.equal(p.state.draft.screenshotUrl, "");
  p.unmount();
});

test("M3 follow-up: COD still submits without wallet authorization and strips stray wallet fields", async () => {
  const p = await uploadLifecycleProbe({ method: "COD", confirmed: true, screenshotUrl: "" });
  await p.prepare()({ method: "COD", confirmed: true, screenshotUrl: "stray", transactionId: "stray", senderNumber: "stray" });
  assert.equal(p.state.orders.length, 1); assert.deepEqual(p.state.orders[0].payment, { method: "COD" });
  p.unmount();
});

test("M4 follow-up: missing/unknown wallet status has a neutral badge, never an Unpaid inference or transfer prompt", async () => {
  const source = await readFile(path.join(root, "components/checkout/StepConfirmation.tsx"), "utf8");
  const selection = source.slice(source.indexOf("  const evidenceSubmitted ="), source.indexOf("  /** Method-specific"));
  assert.ok(source.includes("{paymentBadge}"));
  const module = new SourceTextModule(`export function select(wallet,payment) { ${selection} return { needsTransfer, paymentBadge }; }`);
  await module.link(() => {}); await module.evaluate();
  for (const status of [undefined, null, "", "UNKNOWN"]) for (const evidence of [false, true]) {
    const result = module.namespace.select(true, { status, screenshotUrl: evidence ? "opaque" : "" });
    assert.equal(result.needsTransfer, false); assert.equal(result.paymentBadge, "Awaiting review");
  }
  assert.equal(module.namespace.select(true, { status: "UNPAID" }).paymentBadge, "Unpaid");
  assert.equal(module.namespace.select(true, { status: "PENDING" }).paymentBadge, "Pending verification");
  assert.equal(module.namespace.select(false, { status: "UNPAID" }).paymentBadge, "Unpaid");
});

// Execute the actual orders route with isolated route dependencies. Payload
// validation, auth and persistence are doubles: this tests logging/HTTP mapping,
// not Zod, Prisma, Next runtime, a database, email or network behavior.
async function orderFailureProbe(error, stage = "persistence") {
  const logs = [], state = { emails: 0, revalidations: 0, alerts: [] };
  class Exhausted extends Error {
    constructor() { super("Your order could not be completed right now. Please try again."); this.code = "ORDER_TRANSACTION_RETRY_EXHAUSTED"; }
  }
  class EvidenceError extends Error {}
  class Duplicate extends Error {}
  const dependencies = {
    "node:crypto": crypto,
    "next/cache": { revalidatePath: () => { state.revalidations++; } },
    "next/server": { NextResponse, after: () => { state.emails++; } },
    "@/lib/auth": { auth: async () => ({ user: { id: "synthetic-shopper" } }) },
    // No-op system alert double; occurrences are recorded for assertions only.
    "@/lib/alert": { raiseSystemAlert: (code, options) => { state.alerts.push({ code, correlationId: options?.correlationId }); },
      isDatabaseOutage: (error) => error?.name === "DatabaseUnavailableError" },
    "@/lib/orders-lookup": { ordersLookupFromSession: () => ({}) },
    "@/lib/data/orders": {
      createOrder: async () => { throw error === "exhausted" ? new Exhausted() : error === "duplicate" ? new Duplicate() : error === "evidence" ? new EvidenceError("Upload the screenshot again.") : error; },
      OrderTransactionRetryExhaustedError: Exhausted, DuplicateTransactionIdError: Duplicate,
      DUPLICATE_TRANSACTION_ID_MESSAGE: "Duplicate transaction", isPaymentTransactionIdP2002: () => false, listOrdersForEmail: async () => ({}),
    },
    "@/lib/payment-evidence-authorization": { PaymentEvidenceSubmissionError: EvidenceError },
    "@/lib/order-email": { sendOrderConfirmationEmail: async () => { state.emails++; } },
    "@/lib/data/products": { findProductsByIds: async () => {
      if (stage === "service") throw error;
      return { products: [{ id: "product-1", name: "Synthetic item", price: 100, stock: 50 }] };
    } },
    "@/lib/validations": { createOrderSchema: { safeParse: (data) => ({ success: true, data }) } },
    "@/lib/payments": { getPaymentMethod: () => ({ active: true }), isManualPayment: () => true, renderInstructions: () => "" },
  };
  const context = createContext({ Error, console: { error: (...args) => logs.push(args), warn: (...args) => logs.push(args) } });
  const module = new SourceTextModule(stripTypeScriptTypes(await readFile(path.join(root, "app/api/orders/route.ts"), "utf8")), { context });
  await module.link((specifier) => {
    const exports = dependencies[specifier]; assert.ok(exports, specifier);
    return new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const response = await module.namespace.POST(new NextRequest("https://shop.invalid/api/orders", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Request-Id": "UNTRUSTED-REQUEST-ID" },
    body: JSON.stringify(walletInput("PRIVATE-EVIDENCE-TOKEN")),
  }));
  return { logs, response, state };
}

for (const stage of ["persistence", "service"]) for (const shape of ["Error", "object"]) {
  test(`Logging follow-up: ${stage}/${shape} emits only a fixed safe event and generated correlation`, async () => {
    const canary = "PRIVATE-SQL-SENDER-TRX-CREDENTIAL-SIGNED-URL";
    const error = shape === "Error" ? new Error(canary) : { message: canary, query: canary, token: canary };
    const { logs, response, state } = await orderFailureProbe(error, stage);
    assert.equal(response.status, 503); assert.equal(logs.length, 1);
    assert.equal(logs[0][0], "[orders] Checkout failed");
    assert.deepEqual(Object.keys(logs[0][1]).sort(), ["attemptId", "event", "stage"]);
    assert.equal(logs[0][1].event, "checkout_order_failure"); assert.equal(logs[0][1].stage, stage);
    assert.match(logs[0][1].attemptId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    assert.doesNotMatch(JSON.stringify(logs) + await response.text(), /PRIVATE-|UNTRUSTED-REQUEST-ID/);
    assert.equal(state.emails, 0); assert.equal(state.revalidations, 0);
  });
}

test("Logging follow-up: M1 exhaustion retains sanitized no-store 503 without generic error logging", async () => {
  const { logs, response, state } = await orderFailureProbe("exhausted");
  assert.equal(response.status, 503); assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json(); assert.equal(body.code, "ORDER_TRANSACTION_RETRY_EXHAUSTED");
  assert.doesNotMatch(JSON.stringify(body), /Prisma|P2034|PRIVATE-/);
  assert.deepEqual(logs, [["[orders] Wallet transaction retries exhausted"]]);
  assert.equal(state.emails, 0); assert.equal(state.revalidations, 0);
});


test("Logging follow-up: stock failure remains a generic 409 without leaking item/query details", async () => {
  const { logs, response } = await orderFailureProbe(new Error("Not enough stock: PRIVATE-SQL-SENDER-TRX"));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "An item is unavailable or has insufficient stock. Please update your bag.");
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE-|stock:/);
});

test("Logging follow-up: distinct requests receive distinct server-generated correlations", async () => {
  const first = await orderFailureProbe({ message: "private" });
  const second = await orderFailureProbe({ message: "private" });
  assert.notEqual(first.logs[0][1].attemptId, second.logs[0][1].attemptId);
});

test("M3 follow-up: completed replacement survives return as the new authorization, never the failed submission's old one", async () => {
  const draft = draftEvidence(); const p = await uploadLifecycleProbe(draft);
  await p.prepare()(draft);
  const replacement = p.start(); p.finish(0, "receipt-B"); await replacement;
  assert.equal(p.state.draft.screenshotUrl, "receipt-B"); p.unmount();
  const returned = await uploadLifecycleProbe(p.state.draft);
  assert.equal(returned.state.receipt, "receipt-B");
  await returned.prepare()(returned.state.draft);
  assert.equal(returned.state.orders.length, 1);
  assert.equal(returned.state.orders[0].payment.screenshotUrl, "receipt-B"); returned.unmount();
});

/* -------------------------------------------------------------------------- */
/*  System Health & Alerts call sites (lib/alert.ts is a recording no-op here) */
/* -------------------------------------------------------------------------- */

const HEX32 = /^[a-f0-9]{32}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

test("System alerts: upload rejections (401/403/400) and successful uploads raise no alert", () => withHarness(async (h) => {
  const route = await h.load("app/api/upload/route.ts");
  assert.equal((await route.POST(formRequest("payment"))).status, 401);
  h.staff("CUSTOMER");
  assert.equal((await route.POST(formRequest("hero"))).status, 403);
  assert.equal((await route.POST(formRequest("bad"))).status, 403);
  const empty = new FormData(); empty.append("folder", "mukra/payments");
  assert.equal((await route.POST(new NextRequest("https://shop.invalid/api/upload?purpose=payment", { method: "POST", body: empty }))).status, 400);
  assert.equal((await route.POST(formRequest("payment"))).status, 201);
  h.cloud(); assert.equal((await route.POST(formRequest("payment"))).status, 201);
  assert.deepEqual(h.state.alerts, []);
}));

test("System alerts: invalid payment evidence configuration raises PAYMENT_EVIDENCE_CONFIG_INVALID; response unchanged", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.state.env.CLOUDINARY_CLOUD_NAME = "approved"; // partial credentials
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.equal((await res.json()).error, "Private payment evidence storage is unavailable");
  assert.equal(h.state.alerts.length, 1); assert.equal(h.state.alerts[0].code, "PAYMENT_EVIDENCE_CONFIG_INVALID");
  assert.match(h.state.alerts[0].correlationId, HEX32);
}));

test("System alerts: remote payment upload failure raises PAYMENT_EVIDENCE_UPLOAD_FAILED with the upload attempt id", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.cloud();
  h.state.uploadError = Object.assign(new Error("PRIVATE-PROVIDER-DETAIL"), { httpCode: 500 });
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503); privateHeaders(res);
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), ["PAYMENT_EVIDENCE_UPLOAD_FAILED"]);
  const logged = h.state.warnings.find((args) => args[1]?.event === "payment_evidence_upload_failure");
  assert.equal(h.state.alerts[0].correlationId, logged[1].attemptId);
  assert.doesNotMatch(JSON.stringify(h.state.alerts), /PRIVATE-/);
}));

test("System alerts: local payment storage failure raises PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); h.state.writeFailure = Object.assign(new Error("PRIVATE-PATH"), { code: "EROFS" });
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "Uploads are unavailable right now — please try again later");
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), ["PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE"]);
  assert.match(h.state.alerts[0].correlationId, HEX32);
}));

test("System alerts: authorization failure after storage raises PAYMENT_EVIDENCE_AUTHORIZATION_FAILED; cleanup unchanged", () => withHarness(async (h) => {
  h.staff("CUSTOMER"); await h.local("existing.png");
  h.state.afterPaymentWrite = () => { delete h.state.env.AUTH_SECRET; };
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("payment")); assert.equal(res.status, 503);
  assert.match((await res.json()).error, /authorization is unavailable/);
  assert.deepEqual(h.state.unlinks, h.state.localOpens);
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), ["PAYMENT_EVIDENCE_AUTHORIZATION_FAILED"]);
}));

test("System alerts: non-payment Cloudinary failure raises UPLOAD_PROVIDER_FAILED; 502 unchanged", () => withHarness(async (h) => {
  h.cloud(); h.staff("CUSTOMER"); h.state.cloudUploadFails = true;
  h.state.orders.set("LL-2026-12345", { id: "return-order", userId: "staff", status: "DELIVERED" });
  const route = await h.load("app/api/upload/route.ts");
  const res = await route.POST(formRequest("return", "return-order")); assert.equal(res.status, 502);
  assert.equal((await res.json()).error, "The upload to Cloudinary failed — try again");
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), ["UPLOAD_PROVIDER_FAILED"]);
}));

test("System alerts: evidence read 404s raise nothing; storage/DB 5xx raise fixed codes", () => withHarness(async (h) => {
  const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts"); h.staff();
  assert.equal((await evidenceRequest(route)).status, 404); // no such order
  h.state.orders.set("LL-2026-12345", { paymentRef: "https://evil.invalid/a.png", paymentMethod: "BKASH" });
  assert.equal((await evidenceRequest(route)).status, 404); // unparseable reference
  assert.deepEqual(h.state.alerts, []);
  const outage = Object.assign(new Error("PRIVATE"), { name: "DatabaseUnavailableError" });
  h.state.orders = { get: () => { throw outage; }, values: () => [] };
  const down = await evidenceRequest(route); assert.equal(down.status, 503);
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), ["DATABASE_UNAVAILABLE"]);
}));

test("System alerts: a missing legacy local screenshot is log-only INFO, never CRITICAL; response unchanged", () => withHarness(async (h) => {
  const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts"); h.staff();
  // (a) No local upload root at all — e.g. legacy evidence viewed on Vercel's ephemeral disk.
  h.state.orders.set("LL-2026-12345", { paymentRef: "/uploads/payments/legacy.png", paymentMethod: "BKASH" });
  for (let view = 0; view < 3; view += 1) {
    const res = await evidenceRequest(route); assert.equal(res.status, 503); privateHeaders(res);
    assert.equal(await res.text(), "Payment evidence unavailable");
  }
  // (b) Upload root present, this one file absent.
  await h.local("other.png");
  h.state.orders.set("LL-2026-12345", { paymentRef: "/uploads/mukra/payments/legacy.png", paymentMethod: "BKASH" });
  assert.equal((await evidenceRequest(route)).status, 503);
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), Array(4).fill("PAYMENT_EVIDENCE_LOCAL_FILE_MISSING"));
  assert.equal(h.state.alerts.some((alert) => alert.code === "PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE"), false);
  // Present local evidence is still served.
  h.state.orders.set("LL-2026-12345", { paymentRef: "/uploads/payments/other.png", paymentMethod: "BKASH" });
  assert.equal((await evidenceRequest(route)).status, 200);
  assert.equal(h.state.alerts.length, 4);
}));

test("System alerts: genuine evidence storage failures still raise CRITICAL PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE", () => withHarness(async (h) => {
  const route = await h.load("app/api/admin/orders/[orderNumber]/evidence/route.ts"); h.staff();
  // Local I/O failure other than a missing file (permission denied).
  await h.local("locked.png");
  const bucket = path.join(h.temp, ".uploads/payments");
  await fs.chmod(bucket, 0o000);
  try {
    h.state.orders.set("LL-2026-12345", { paymentRef: "/uploads/payments/locked.png", paymentMethod: "BKASH" });
    const res = await evidenceRequest(route); assert.equal(res.status, 503);
    assert.equal(await res.text(), "Payment evidence unavailable");
  } finally { await fs.chmod(bucket, 0o700); }
  // Cloudinary misconfiguration (policy fails closed with a 503 PaymentEvidenceError).
  h.state.orders.set("LL-2026-12345", { paymentRef: "cloudinary:authenticated:approved/mukra/payments/private-id.png", paymentMethod: "NAGAD" });
  assert.equal((await evidenceRequest(route)).status, 503);
  // Cloudinary delivery/network failure — an ENOENT-coded error on a remote reference is not "local file missing".
  h.cloud(); h.state.fetch = () => { throw Object.assign(new Error("PRIVATE-NETWORK-DETAIL"), { code: "ENOENT" }); };
  assert.equal((await evidenceRequest(route)).status, 503);
  assert.deepEqual(h.state.alerts.map((alert) => alert.code), Array(3).fill("PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE"));
  assert.doesNotMatch(JSON.stringify(h.state.alerts), /PRIVATE-/);
}));

test("System alerts: checkout failures raise fixed codes with the route's attempt id", async () => {
  for (const [stage, code] of [["persistence", "CHECKOUT_ORDER_PERSISTENCE_FAILED"], ["service", "CHECKOUT_SERVICE_FAILED"]]) {
    const { logs, response, state } = await orderFailureProbe(new Error("PRIVATE-SQL-SENDER-TRX"), stage);
    assert.equal(response.status, 503); assert.equal(logs.length, 1);
    assert.deepEqual(state.alerts.map((alert) => alert.code), [code]);
    assert.equal(state.alerts[0].correlationId, logs[0][1].attemptId); assert.match(state.alerts[0].correlationId, UUID);
  }
  const exhausted = await orderFailureProbe("exhausted");
  assert.equal(exhausted.response.status, 503);
  assert.deepEqual(exhausted.state.alerts.map((alert) => alert.code), ["CHECKOUT_RETRY_EXHAUSTED"]);
  assert.deepEqual(exhausted.logs, [["[orders] Wallet transaction retries exhausted"]]);
  for (const stage of ["persistence", "service"]) {
    const outage = Object.assign(new Error("PRIVATE"), { name: "DatabaseUnavailableError" });
    const { response, state } = await orderFailureProbe(outage, stage);
    assert.equal(response.status, 503);
    assert.deepEqual(state.alerts.map((alert) => alert.code), ["DATABASE_UNAVAILABLE"]);
  }
});

test("System alerts: ordinary customer checkout outcomes (409 stock, 409 duplicate, 422 evidence) raise nothing", async () => {
  const stock = await orderFailureProbe(new Error("Not enough stock: PRIVATE"));
  assert.equal(stock.response.status, 409); assert.deepEqual(stock.state.alerts, []);
  const duplicate = await orderFailureProbe("duplicate");
  assert.equal(duplicate.response.status, 409); assert.deepEqual(duplicate.state.alerts, []);
  const evidence = await orderFailureProbe("evidence");
  assert.equal(evidence.response.status, 422); assert.deepEqual(evidence.state.alerts, []);
});
