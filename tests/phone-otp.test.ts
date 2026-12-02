/** Phone OTP, phone registration/login, and the Google provider gate — isolated only. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { installTestDatabase } from "./support/test-database";
import { fixtureToken } from "./turnstile-http-token";
import { buildGoogleProvider, isGoogleProviderConfigured } from "../lib/google-provider";
import {
  issuePhoneOtp,
  verifyPhoneOtp,
  PHONE_OTP_TTL_MS,
  PHONE_OTP_MAX_ATTEMPTS,
  PHONE_OTP_RESEND_COOLDOWN_MS,
  MAX_PHONE_OTP_RESENDS,
} from "../lib/phone-verification";
import { normalizePhone } from "../lib/phone";
import { POST as registerPOST } from "../app/api/auth/register/route";
import { POST as sendPOST } from "../app/api/auth/phone/send/route";
import { POST as verifyPOST } from "../app/api/auth/phone/verify/route";
import { POST as loginPOST } from "../app/api/auth/login/route";

const PHONE = "+8801712345678";
const PASSWORD = "ChosenPass123!";
const env = { ...process.env };
const originalFetch = globalThis.fetch;
const scope = globalThis as typeof globalThis & { prisma?: unknown; prismaUnavailable?: boolean };
let smsDeliveries: string[] = [];

afterEach(() => {
  process.env = { ...env };
  globalThis.fetch = originalFetch;
  delete scope.prisma;
  delete scope.prismaUnavailable;
  smsDeliveries = [];
});

/** Siteverify echoes the requested action; the webhook records deliveries. */
function mockFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/siteverify")) {
      const body = new URLSearchParams(String(init?.body ?? ""));
      // Real Cloudflare never echoes `action` (the verifier accepts that);
      // fixture tokens embed it, so a wrong-action token is still detectable.
      const token = body.get("response") ?? "";
      const parts = token.split(":");
      const action = parts[0] === "fixture" && parts[1] ? parts[1] : undefined;
      return Response.json({ success: true, ...(action ? { action } : {}), hostname: "localhost" });
    }
    if (url.includes("sms.test")) {
      smsDeliveries.push(url);
      return new Response("ok", { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;
}

function setup({ sms = false }: { sms?: boolean } = {}) {
  const fixture = installTestDatabase();
  process.env.TURNSTILE_SECRET_KEY = "unit-only-secret";
  process.env.TURNSTILE_ALLOWED_HOSTNAMES = "localhost";
  // fixtureToken() refuses to mint a token without the isolated provider flag.
  process.env.TURNSTILE_TEST_PROVIDER = "isolated";
  if (sms) {
    process.env.SMS_PROVIDER = "generic";
    process.env.SMS_WEBHOOK_URL = "https://sms.test/send";
  } else {
    delete process.env.SMS_PROVIDER;
    delete process.env.SMS_WEBHOOK_URL;
    delete process.env.SMS_SENDER_ID;
  }
  mockFetch();
  return fixture;
}

async function waitFor(check: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(check(), `timed out waiting for ${label}`);
}

function registerRequest(values: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify({ name: "Phone Shopper", password: PASSWORD, confirmPassword: PASSWORD, acceptedTerms: true, turnstileToken: fixtureToken("register"), ...values }),
  });
}

function sendRequest(phone: string, token = fixtureToken("verify_phone")) {
  return new NextRequest("http://localhost/api/auth/phone/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify({ phone, turnstileToken: token }),
  });
}

function verifyRequest(phone: string, code: string) {
  return new NextRequest("http://localhost/api/auth/phone/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify({ phone, code }),
  });
}

function loginRequest(identifier: string, password = PASSWORD) {
  return new NextRequest("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify({ identifier, password, turnstileToken: fixtureToken("login") }),
  });
}

/**
 * The row stores only sha256(code) — recover the 6-digit value by search.
 * That also proves no salted/plaintext variant snuck in: the digest must be
 * exactly sha256 of the digits.
 */
function findCode(fixture: ReturnType<typeof installTestDatabase>, phone: string): string {
  const row = fixture.rows("phoneOtp").find((entry) => entry.phone === phone);
  assert.ok(row, "OTP row must exist");
  const target = String(row.codeHash);
  assert.match(target, /^[0-9a-f]{64}$/, "code is stored as a 64-char hex digest");
  for (let i = 0; i < 1_000_000; i++) {
    const candidate = String(i).padStart(6, "0");
    if (createHash("sha256").update(candidate).digest("hex") === target) return candidate;
  }
  throw new Error("code not found");
}

// ---------------------------------------------------------------- Google gate

test("Google provider registers only when both env vars are non-blank", () => {
  assert.equal(buildGoogleProvider({}), null);
  assert.equal(buildGoogleProvider({ AUTH_GOOGLE_ID: "client", AUTH_GOOGLE_SECRET: "  " }), null);
  assert.equal(buildGoogleProvider({ AUTH_GOOGLE_ID: "", AUTH_GOOGLE_SECRET: "s" }), null);
  assert.equal(isGoogleProviderConfigured({}), false);
  const provider = buildGoogleProvider({ AUTH_GOOGLE_ID: "client", AUTH_GOOGLE_SECRET: "secret" });
  assert.ok(provider);
  assert.equal(provider.id, "google");
  assert.equal(isGoogleProviderConfigured({ AUTH_GOOGLE_ID: "client", AUTH_GOOGLE_SECRET: "secret" }), true);
});

// ------------------------------------------------------------------ OTP core

test("phone OTP: issue stores only a hash with TTL and enforces the resend cooldown", async () => {
  const fixture = setup();
  const first = await issuePhoneOtp(PHONE);
  assert.equal(first.ok, true);
  const row = fixture.rows("phoneOtp")[0]!;
  assert.equal(row.phone, PHONE);
  assert.equal(row.attempts, 0);
  assert.ok(!("code" in row), "plaintext code never persisted");
  assert.match(String(row.codeHash), /^[0-9a-f]{64}$/);
  const ttl = new Date(row.expiresAt as string).getTime();
  assert.ok(Math.abs(ttl - (Date.now() + PHONE_OTP_TTL_MS)) < 5_000, "TTL ≈ 10 minutes");

  const cooldown = await issuePhoneOtp(PHONE);
  assert.equal(cooldown.ok, false);
  if (!cooldown.ok) assert.equal(cooldown.reason, "cooldown");
  assert.equal(fixture.rows("phoneOtp").length, 1, "cooldown does not create a second row");

  // Past the cooldown but inside the hourly window: rotation up to the cap.
  // (rows() hands out clones — time travel goes through the live delegate.)
  const backdate = { lastSentAt: new Date(Date.now() - PHONE_OTP_RESEND_COOLDOWN_MS - 1_000) };
  await fixture.db.phoneOtp.updateMany({ where: { phone: PHONE }, data: backdate });
  const rotate = await issuePhoneOtp(PHONE);
  assert.equal(rotate.ok, true);
  assert.equal(fixture.rows("phoneOtp").length, 1, "rotation reuses the single row per number");
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, 2);

  // Cap reached → resend-limit, still generic to the caller.
  await fixture.db.phoneOtp.updateMany({ where: { phone: PHONE }, data: { ...backdate, resendCount: MAX_PHONE_OTP_RESENDS } });
  const limited = await issuePhoneOtp(PHONE);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.reason, "resend-limit");
});

test("phone OTP: wrong codes burn attempts, success consumes atomically, replay is invalid", async () => {
  const fixture = setup();
  // verifyPhoneOtp only marks a live owner — a challenge without an account
  // can never flip phoneVerified (ghost rows fail the consume).
  await fixture.db.user.create({ data: { name: "OTP Owner", email: null, phone: PHONE, password: "$2b$10$invalidhashinvalidhashinvalidhashinvalidhashinvalidha", role: "CUSTOMER" } });
  await issuePhoneOtp(PHONE);
  const code = findCode(fixture, PHONE);

  const wrong = await verifyPhoneOtp(PHONE, code === "000000" ? "000001" : "000000");
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.equal(wrong.reason, "invalid");
  assert.equal(fixture.rows("phoneOtp")[0]!.attempts, 1, "wrong code burns an attempt");

  const ok = await verifyPhoneOtp(PHONE, code);
  assert.equal(ok.ok, true);
  assert.equal(fixture.rows("phoneOtp").length, 0, "atomic consume deletes the row");
  const replay = await verifyPhoneOtp(PHONE, code);
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.reason, "invalid", "missing challenge ≡ wrong code");
});

test("phone OTP: expired codes are rejected distinctly; unknown numbers look invalid", async () => {
  const fixture = setup();
  await issuePhoneOtp(PHONE);
  await fixture.db.phoneOtp.updateMany({ where: { phone: PHONE }, data: { expiresAt: new Date(Date.now() - 1_000) } });
  const code = findCode(fixture, PHONE);
  const expired = await verifyPhoneOtp(PHONE, code);
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.reason, "expired");

  const unknown = await verifyPhoneOtp("+8801999999999", "123456");
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.reason, "invalid", "no account-existence signal");
});

// ----------------------------------------------------------- register (phone)

test("phone registration fails closed with SMS_UNAVAILABLE before creating anything", async () => {
  const fixture = setup();
  const response = await registerPOST(registerRequest({ phone: PHONE, email: undefined }));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "SMS_UNAVAILABLE");
  assert.equal(fixture.rows("user").length, 0, "no account without a delivery path");
  assert.equal(fixture.rows("phoneOtp").length, 0);
});

test("phone registration with a provider: generic 201, unverified user, hashed OTP, queued SMS", async () => {
  const fixture = setup({ sms: true });
  const response = await registerPOST(registerRequest({ phone: ` ${PHONE} `, email: undefined }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.data.email, null);
  assert.equal(body.data.phone, PHONE, "canonical phone stored");
  assert.equal(body.data.phoneVerified, null, "never pre-verified");
  assert.equal(body.data.redirectTo, "/auth/verify-phone-pending");
  assert.equal(fixture.rows("user").length, 1);
  const otp = fixture.rows("phoneOtp")[0]!;
  assert.equal(otp.phone, PHONE);
  assert.ok(!("code" in otp));
  // Delivery is deferred; the response must not wait on the gateway.
  await waitFor(() => smsDeliveries.length === 1, "the queued webhook dispatch");
  assert.equal(smsDeliveries.length, 1, "exactly one webhook dispatch queued");
});

test("duplicate phone answers exactly like success — same envelope, echoed input", async () => {
  const fixture = setup({ sms: true });
  await registerPOST(registerRequest({ phone: PHONE, email: undefined }));
  const duplicate = await registerPOST(registerRequest({ phone: "01712-345678", email: undefined, name: "Someone Else" }));
  assert.equal(duplicate.status, 201);
  const body = await duplicate.json();
  assert.equal(body.success, true);
  assert.equal(body.error, null);
  // Echoes the caller's own normalised phone — byte-identical to a real
  // success (a `null` here distinguished the old fake; F1). The stored
  // account's name is never reflected; only the submitted name comes back.
  assert.equal(body.data.phone, PHONE, "normalised submitted phone echoed on both");
  assert.equal(body.data.email, null, "phone mode has no email on either response");
  assert.equal(body.data.name, "Someone Else");
  assert.equal(fixture.rows("user").length, 1, "no second account");
});

test("phone registration rejects malformed numbers with INVALID_PHONE", async () => {
  setup();
  const response = await registerPOST(registerRequest({ phone: "12345", email: undefined }));
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.code, "INVALID_PHONE");
  assert.equal(body.fieldErrors.phone, "INVALID_PHONE");
});

// ------------------------------------------------------------- send / verify

test("phone/send fails closed without a provider; unknown numbers get generic 200 with nothing sent", async () => {
  setup();
  const unavailable = await sendPOST(sendRequest(PHONE));
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, "SMS_UNAVAILABLE");

  const withProvider = setup({ sms: true });
  const unknown = await sendPOST(sendRequest("+8801911111111"));
  assert.equal(unknown.status, 200);
  assert.equal((await unknown.json()).success, true);
  assert.equal(withProvider.rows("phoneOtp").length, 0, "no OTP for unknown numbers");
  assert.equal(smsDeliveries.length, 0, "no SMS for unknown numbers");
});

test("phone/send issues one OTP for an unverified account; cooldown stays silent", async () => {
  const fixture = setup({ sms: true });
  await registerPOST(registerRequest({ phone: PHONE, email: undefined }));
  // Reset side effects of registration's own dispatch to observe send in isolation.
  await fixture.db.phoneOtp.deleteMany({ where: {} });
  smsDeliveries = [];

  const first = await sendPOST(sendRequest(PHONE));
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.success, true);
  assert.ok(!("code" in firstBody), "send never returns the OTP");
  await waitFor(() => smsDeliveries.length === 1, "the first send dispatch");
  assert.equal(fixture.rows("phoneOtp").length, 1);
  assert.equal(smsDeliveries.length, 1);

  const second = await sendPOST(sendRequest(PHONE));
  assert.equal(second.status, 200, "cooldown answers with the same generic success");
  assert.equal((await second.json()).success, true);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(fixture.rows("phoneOtp").length, 1, "cooldown does not mint a second challenge");
  assert.equal(smsDeliveries.length, 1, "cooldown does not re-send");
});

test("phone/send rejects a wrong Turnstile action", async () => {
  setup({ sms: true });
  const response = await sendPOST(sendRequest(PHONE, fixtureToken("register")));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "SECURITY_CHECK_FAILED");
});

test("phone/verify: success sets phoneVerified; wrong codes burn attempts; unknown stays generic", async () => {
  const fixture = setup({ sms: true });
  await registerPOST(registerRequest({ phone: PHONE, email: undefined }));
  const code = findCode(fixture, PHONE);

  const wrong = await verifyPOST(verifyRequest(PHONE, code === "000000" ? "000001" : "000000"));
  assert.equal(wrong.status, 400);
  const wrongBody = await wrong.json();
  assert.equal(wrongBody.code, "OTP_INVALID");
  assert.equal(fixture.rows("phoneOtp")[0]!.attempts, 1, "route failure burns a row attempt");
  assert.ok(!("attemptsRemaining" in wrongBody), "remaining attempts are never disclosed");

  const ok = await verifyPOST(verifyRequest(PHONE, code));
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.data.verified, true);
  const user = fixture.rows("user")[0]!;
  assert.ok(user.phoneVerified, "verified only through a successful code check");
  assert.equal(user.email, null);

  const unknown = await verifyPOST(verifyRequest("+8801911111111", "123456"));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).code, "OTP_INVALID", "unknown numbers look like a wrong code");
});

// ------------------------------------------------------------------- login

test("phone login: blocked until verified, then allowed via the same password flow", async () => {
  const fixture = setup({ sms: true });
  await registerPOST(registerRequest({ phone: PHONE, email: undefined }));

  const blocked = await loginPOST(loginRequest(PHONE));
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "PHONE_NOT_VERIFIED", "unverified phones cannot sign in");

  const code = findCode(fixture, PHONE);
  const verified = await verifyPOST(verifyRequest(PHONE, code));
  assert.equal(verified.status, 200);

  // Same account, local-format input — normalization lands on the same row.
  const signedIn = await loginPOST(loginRequest("01712-345678"));
  assert.equal(signedIn.status, 200);
  const body = await signedIn.json();
  assert.equal(body.success, true);
  assert.equal(body.data.phone, normalizePhone(PHONE));
  assert.ok(body.data.phoneVerified, "verified timestamp travels with the session payload");

  const bad = await loginPOST(loginRequest(PHONE, "wrong-password"));
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).code, "INVALID_CREDENTIALS");
});

test("F4: the hourly resend cap survives deliberate invalidation of codes", async () => {
  const fixture = setup();
  const first = await issuePhoneOtp(PHONE);
  assert.equal(first.ok, true);
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, 1);

  const code = findCode(fixture, PHONE);
  const wrong = code === "000000" ? "000001" : "000000";
  const burn = async () => {
    for (let i = 0; i < PHONE_OTP_MAX_ATTEMPTS; i++) {
      const result = await verifyPhoneOtp(PHONE, wrong);
      assert.equal(result.ok, false, "burning fails");
    }
  };

  // Burn the code: the row must SURVIVE with its resend-window counters —
  // deleting it would let an attacker reset the hourly cap (old behaviour).
  await burn();
  assert.equal(fixture.rows("phoneOtp").length, 1, "row survives invalidation");
  assert.equal(fixture.rows("phoneOtp")[0]!.attempts, PHONE_OTP_MAX_ATTEMPTS);
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, 1, "burns never touch the window");

  // Legitimate resend after cooldown rotates the code and increments the cap.
  await fixture.db.phoneOtp.updateMany({
    where: { phone: PHONE },
    data: { lastSentAt: new Date(Date.now() - 61_000) },
  });
  const rotate = await issuePhoneOtp(PHONE);
  assert.equal(rotate.ok, true);
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, 2);
  assert.equal(fixture.rows("phoneOtp")[0]!.attempts, 0, "rotation resets attempts");

  // Second burn + resend → cap reached.
  await burn();
  await fixture.db.phoneOtp.updateMany({
    where: { phone: PHONE },
    data: { lastSentAt: new Date(Date.now() - 61_000) },
  });
  const third = await issuePhoneOtp(PHONE);
  assert.equal(third.ok, true);
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, 3);

  // Third burn + resend → the cap holds even though every code was destroyed.
  await burn();
  await fixture.db.phoneOtp.updateMany({
    where: { phone: PHONE },
    data: { lastSentAt: new Date(Date.now() - 61_000) },
  });
  const limited = await issuePhoneOtp(PHONE);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.reason, "resend-limit");
  assert.equal(fixture.rows("phoneOtp").length, 1, "still one row, cap intact");
  assert.equal(fixture.rows("phoneOtp")[0]!.resendCount, MAX_PHONE_OTP_RESENDS);
});

test("F5: expired and exhausted challenges answer exactly like a wrong code", async () => {
  const fixture = setup({ sms: true });
  await registerPOST(registerRequest({ phone: PHONE, email: undefined }));
  const code = findCode(fixture, PHONE);

  // Expired challenge → generic OTP_INVALID, never the distinct OTP_EXPIRED.
  await fixture.db.phoneOtp.updateMany({
    where: { phone: PHONE },
    data: { expiresAt: new Date(Date.now() - 1_000) },
  });
  const expired = await verifyPOST(verifyRequest(PHONE, code));
  assert.equal(expired.status, 400);
  assert.equal((await expired.json()).code, "OTP_INVALID");

  // Exhausted challenge → generic OTP_INVALID, never the row-state 429.
  await fixture.db.phoneOtp.updateMany({
    where: { phone: PHONE },
    data: { expiresAt: new Date(Date.now() + 60_000), attempts: PHONE_OTP_MAX_ATTEMPTS },
  });
  const exhausted = await verifyPOST(verifyRequest(PHONE, code));
  assert.equal(exhausted.status, 400);
  assert.equal((await exhausted.json()).code, "OTP_INVALID");

  // The per-IP rate limit still answers 429 — it only reflects the caller's
  // own request rate, so preserving it leaks no account state.
  const ip = "198.51.100.77";
  const verifyFromIp = (otp: string) =>
    verifyPOST(
      new NextRequest("http://localhost/api/auth/phone/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ phone: PHONE, code: otp }),
      }),
    );
  let last: Awaited<ReturnType<typeof verifyFromIp>> | undefined;
  for (let i = 0; i < 21; i++) last = await verifyFromIp("000000");
  assert.equal(last!.status, 429);
  assert.equal((await last!.json()).code, "OTP_TOO_MANY_ATTEMPTS");
});

test("F8: the session exposes phoneVerified for the checkout verification banner", async () => {
  const { authConfig } = await import("../lib/auth.config");

  // Sign-in: the claim travels from the user record onto the JWT…
  const jwtArgs = {
    token: {},
    user: {
      id: "u1",
      name: "Shopper",
      email: "s@example.com",
      role: "CUSTOMER",
      phoneVerified: true,
      emailVerified: false,
    },
  } as Parameters<typeof authConfig.callbacks.jwt>[0];
  const token = await authConfig.callbacks.jwt(jwtArgs);
  assert.equal(token.phoneVerified, true);
  assert.equal(token.emailVerified, false);

  // …and from the JWT onto the session the banner reads.
  const sessionArgs = {
    token,
    session: {
      user: { id: "u1", role: "CUSTOMER" as const },
      expires: new Date(Date.now() + 86_400_000).toISOString(),
    },
  } as unknown as Parameters<typeof authConfig.callbacks.session>[0];
  const session = await authConfig.callbacks.session(sessionArgs);
  assert.equal(session.user.phoneVerified, true, "phone-verified flag reaches the client");
  assert.equal(session.user.emailVerified, false);

  // Legacy tokens without the claim fall back to false (banner shows the step).
  const legacy = await authConfig.callbacks.session({
    ...sessionArgs,
    token: { sub: "u1" },
  } as unknown as Parameters<typeof authConfig.callbacks.session>[0]);
  assert.equal(legacy.user.phoneVerified, false);
  assert.equal(legacy.user.emailVerified, false);
});

test("phone OTP constants stay inside the documented abuse budget", () => {
  assert.equal(PHONE_OTP_TTL_MS, 10 * 60_000);
  assert.equal(PHONE_OTP_MAX_ATTEMPTS, 5);
  assert.equal(MAX_PHONE_OTP_RESENDS, 3);
  assert.equal(PHONE_OTP_RESEND_COOLDOWN_MS, 60_000);
});
