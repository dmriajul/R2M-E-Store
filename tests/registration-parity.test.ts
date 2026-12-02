/**
 * F1 — registration response parity: a duplicate registration must be
 * indistinguishable from a real one (status, keysets, identifier fields,
 * id format, timestamps). Runs the actual route handler twice against the
 * isolated fixture and compares the two 201 bodies.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { installTestDatabase } from "./support/test-database";
import { fixtureToken } from "./turnstile-http-token";
import { RECORD_ID_REGEX } from "../lib/record-id";
import { POST as registerPOST } from "../app/api/auth/register/route";

const PASSWORD = "ChosenPass123!";
const env = { ...process.env };
const originalFetch = globalThis.fetch;
const scope = globalThis as typeof globalThis & { prisma?: unknown; prismaUnavailable?: boolean };
let smsDeliveries = 0;

afterEach(() => {
  process.env = { ...env };
  globalThis.fetch = originalFetch;
  delete scope.prisma;
  delete scope.prismaUnavailable;
  smsDeliveries = 0;
});

function setup({ sms = false } = {}) {
  const fixture = installTestDatabase();
  process.env.TURNSTILE_SECRET_KEY = "unit-only-secret";
  process.env.TURNSTILE_ALLOWED_HOSTNAMES = "localhost";
  // fixtureToken() refuses to mint a token without the isolated provider flag
  // (each test file runs in its own process — set it here, not globally).
  process.env.TURNSTILE_TEST_PROVIDER = "isolated";
  if (sms) {
    process.env.SMS_PROVIDER = "generic";
    process.env.SMS_WEBHOOK_URL = "https://sms.test/send";
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/siteverify")) {
      const body = new URLSearchParams(String(init?.body ?? ""));
      const token = (body.get("response") ?? "").split(":");
      const action = token[0] === "fixture" && token[1] ? token[1] : undefined;
      return Response.json({ success: true, ...(action ? { action } : {}), hostname: "localhost" });
    }
    if (url.includes("sms.test")) {
      smsDeliveries += 1;
      return new Response("ok", { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;
  return fixture;
}

function register(values: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify({
      name: "Parity Shopper",
      password: PASSWORD,
      confirmPassword: PASSWORD,
      acceptedTerms: true,
      turnstileToken: fixtureToken("register"),
      ...values,
    }),
  });
}

type Body = {
  status: number;
  body: {
    success: boolean;
    error: string | null;
    data: {
      id: string;
      name: string;
      email: string | null;
      emailVerified: Date | null;
      phone: string | null;
      phoneVerified: Date | null;
      role: string;
      avatar: string | null;
      deletedAt: Date | null;
      deletedById: string | null;
      createdAt: Date;
      updatedAt: Date;
      source: string;
      redirectTo: string;
    };
  };
};

async function registerOnce(values: Record<string, unknown>): Promise<Body> {
  const response = await registerPOST(register(values));
  return { status: response.status, body: await response.json() };
}

/** Everything except the per-row values that are unique by construction. */
function scrub(data: Record<string, unknown>): Record<string, unknown> {
  return { ...data, id: "<id>", createdAt: "<t>", updatedAt: "<t>" };
}

function assertParity(real: Body, fake: Body, label: string) {
  assert.equal(real.status, 201, `${label}: real registration is 201`);
  assert.equal(fake.status, 201, `${label}: duplicate is also 201 (generic)`);

  // Same envelope: top-level and data keysets must match exactly.
  assert.deepEqual(
    Object.keys(fake.body).sort(),
    Object.keys(real.body).sort(),
    `${label}: top-level keysets match`,
  );
  assert.deepEqual(
    Object.keys(fake.body.data).sort(),
    Object.keys(real.body.data).sort(),
    `${label}: data keysets match`,
  );

  // Identical values for every field except id/timestamps.
  assert.deepEqual(
    scrub(fake.body.data),
    scrub(real.body.data),
    `${label}: responses are indistinguishable apart from id/timestamps`,
  );
  assert.equal(fake.body.success, true);
  assert.equal(fake.body.error, null);

  // Ids: both in Prisma's cuid-v1 format, and different rows differ.
  assert.match(real.body.data.id, RECORD_ID_REGEX, `${label}: real id is cuid-format`);
  assert.match(fake.body.data.id, RECORD_ID_REGEX, `${label}: duplicate id is cuid-format`);
  assert.notEqual(fake.body.data.id, real.body.data.id, `${label}: ids are distinct`);

  // Timestamps: same ISO-8601 shape.
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  assert.match(String(real.body.data.createdAt), iso, `${label}: real createdAt ISO`);
  assert.match(String(fake.body.data.createdAt), iso, `${label}: duplicate createdAt ISO`);
}

test("email duplicate registration is indistinguishable from a real success", async () => {
  setup();
  const values = { name: "Parity Shopper", email: "parity@example.com" };

  const real = await registerOnce(values);
  const fake = await registerOnce(values);

  assertParity(real, fake, "email");

  // Both echo the SUBMITTED identifier — null here would have distinguished
  // the duplicate from the real response (the original F1 defect).
  assert.equal(real.body.data.email, "parity@example.com");
  assert.equal(fake.body.data.email, "parity@example.com");
  assert.equal(fake.body.data.phone, null);
  assert.equal(fake.body.data.emailVerified, null);
  assert.equal(fake.body.data.phoneVerified, null);
  assert.equal(fake.body.data.redirectTo, "/auth/verify-email-pending");

  // A duplicate submitted under a DIFFERENT name echoes that name (the
  // caller's own input) — never the stored account's name.
  const renamed = await registerOnce({ ...values, name: "Someone Else" });
  assert.equal(renamed.status, 201);
  assert.equal(renamed.body.data.name, "Someone Else");
  assert.equal(renamed.body.data.email, "parity@example.com");
});

test("email duplicate parity holds for case/whitespace variants (normalised identically)", async () => {
  setup();
  const real = await registerOnce({ name: "Case Shopper", email: "case@example.com" });
  const fake = await registerOnce({ name: "Case Shopper", email: "  CASE@example.com  " });

  assertParity(real, fake, "email-case");
  assert.equal(real.body.data.email, "case@example.com");
  assert.equal(fake.body.data.email, "case@example.com");
});

test("phone duplicate registration is indistinguishable from a real success", async () => {
  setup({ sms: true });
  const real = await registerOnce({ name: "Parity Shopper", phone: "+8801712345678" });
  // Same number in a different legacy format — must normalise identically.
  const fake = await registerOnce({ name: "Parity Shopper", phone: "01712-345678" });

  assertParity(real, fake, "phone");
  assert.equal(real.body.data.phone, "+8801712345678");
  assert.equal(fake.body.data.phone, "+8801712345678");
  assert.equal(fake.body.data.email, null);
  assert.equal(fake.body.data.phoneVerified, null, "never pre-verified");
  assert.equal(fake.body.data.redirectTo, "/auth/verify-phone-pending");

  const renamed = await registerOnce({ name: "Someone Else", phone: "01712345678" });
  assert.equal(renamed.status, 201);
  assert.equal(renamed.body.data.name, "Someone Else");
  assert.equal(renamed.body.data.phone, "+8801712345678");

  // Nothing is created or sent for duplicates: exactly one account and the
  // single dispatch from the first (real) registration.
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(smsDeliveries, 1, "only the real registration sends an SMS");
});
