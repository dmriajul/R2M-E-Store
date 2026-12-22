/** Forgot-password and reset-password API, from the request to the emailed link to signing in. */
import assert from "node:assert/strict";
import { afterEach, before, beforeEach, mock, test } from "node:test";
import * as nextServer from "next/server";
import { AUTH_SUCCESS_MESSAGES } from "../lib/auth-messages";
import { createUser, isAccountLocked, resetLoginRateLimits, verifyCredentialsDetailed } from "../lib/data/users";
import { createPasswordReset, resetPassword } from "../lib/password-reset";
import { hashVerificationToken } from "../lib/verification-tokens";
import { installTestDatabase, type TestFixture } from "./support/test-database";

const OLD_PASSWORD = "OldPassword123!";
const NEW_PASSWORD = "NewPassword456!";
const MINUTE = 60_000;
const env = { ...process.env };
const originalFetch = globalThis.fetch;
const scope = globalThis as typeof globalThis & { prisma?: unknown };

type Route = (request: nextServer.NextRequest) => Promise<Response>;
interface Email { To: Array<{ Email: string }>; TextPart: string; HTMLPart: string; TrackClicks: string }
let forgot: Route;
let reset: Route;
let fixture: TestFixture;
let emails: Email[];
let logs: string[];
/** Work the route scheduled for after its response. */
let deferred: Array<() => Promise<void>>;

before(async () => {
  mock.module("next/server", {
    namedExports: { ...nextServer, after: (task: () => Promise<void>) => { deferred.push(task); } },
  });
  forgot = (await import("../app/api/auth/forgot-password/route")).POST;
  reset = (await import("../app/api/auth/reset-password/route")).POST;
});
beforeEach(async () => {
  fixture = installTestDatabase();
  emails = [];
  logs = [];
  deferred = [];
  Object.assign(process.env, {
    NEXTAUTH_URL: "https://mukra.example", MAILJET_API_KEY: "key", MAILJET_SECRET_KEY: "secret",
    MAILJET_SENDER_EMAIL: "store@mukra.example", TURNSTILE_SECRET_KEY: "unit-only-secret", TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
  });
  globalThis.fetch = async (input, init) => {
    if (!String(input).includes("mailjet")) return Response.json({ success: true, action: "forgot_password", hostname: "localhost" });
    emails.push(...(JSON.parse(String(init?.body)) as { Messages: Email[] }).Messages);
    return Response.json({ Messages: [{ Status: "success" }] });
  };
  mock.method(console, "error", (...parts: unknown[]) => { logs.push(parts.join(" ")); });
  mock.method(console, "warn", (...parts: unknown[]) => { logs.push(parts.join(" ")); });
  for (const email of ["shopper@example.com", "other@example.com", "trashed@example.com"]) {
    await createUser({ name: "<b>Shopper</b>", email, password: OLD_PASSWORD });
  }
  await fixture.db.user.updateMany({ where: { email: "trashed@example.com" }, data: { deletedAt: new Date() } });
});
afterEach(() => {
  process.env = { ...env };
  globalThis.fetch = originalFetch;
  delete scope.prisma;
  mock.restoreAll();
  resetLoginRateLimits();
});

function post(route: Route, body: Record<string, unknown>) {
  return route(new nextServer.NextRequest("http://localhost/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": crypto.randomUUID() },
    body: JSON.stringify(body),
  }));
}
const askFor = (email: string) => post(forgot, { email, "cf-turnstile-response": "unit-token" });
const save = (token: unknown, password = NEW_PASSWORD, confirmPassword = password) => post(reset, { token, password, confirmPassword });
const code = async (response: Response) => ((await response.json()) as { code?: string }).code;
const canSignIn = async (email: string, password: string) => Boolean((await verifyCredentialsDetailed(email, password)).user);
async function runDeferred() { for (const task of deferred.splice(0)) await task(); }
async function newLink(email = "shopper@example.com", now?: Date): Promise<string> {
  const created = await createPasswordReset(email, now);
  assert.ok(created);
  return created.token;
}

test("the whole flow: request a link, open it from the email, sign in with the new password", async () => {
  const response = await askFor(" Shopper@Example.com ");
  assert.equal(response.status, 200);
  assert.equal(fixture.rows("passwordResetToken").length, 0, "No account work before the response");
  await runDeferred();

  assert.equal(emails.length, 1);
  const [email] = emails;
  assert.deepEqual(email?.To, [{ Email: "shopper@example.com" }]);
  assert.equal(email?.TrackClicks, "disabled");
  assert.ok(!email?.HTMLPart.includes("<b>Shopper</b>"), "The name is escaped");
  const token = /https:\/\/mukra\.example\/reset-password#token=([a-f0-9]{64})/.exec(email?.TextPart ?? "")?.[1];
  assert.ok(token && email?.HTMLPart.includes(`href="https://mukra.example/reset-password#token=${token}"`));

  const [stored] = fixture.rows("passwordResetToken");
  assert.equal(stored?.tokenHash, hashVerificationToken(token));
  assert.ok(!JSON.stringify(stored).includes(token), "Only the hash is stored");
  assert.equal((stored?.expires as Date).getTime() - (stored?.createdAt as Date).getTime(), 30 * MINUTE);

  assert.equal((await save(token)).status, 200);
  assert.equal(await canSignIn("shopper@example.com", NEW_PASSWORD), true);
  assert.equal(await canSignIn("shopper@example.com", OLD_PASSWORD), false);
  assert.equal(await canSignIn("other@example.com", OLD_PASSWORD), true, "Other accounts are untouched");
});

test("existing, unknown, trashed and rate-limited accounts all get the same answer", async () => {
  const answers = new Set<string>();
  const addresses = ["unknown@example.com", "trashed@example.com", ...Array<string>(4).fill("shopper@example.com")];
  for (const email of addresses) {
    const response = await askFor(email);
    answers.add(`${response.status} ${await response.text()}`);
    await runDeferred();
  }
  assert.equal(answers.size, 1);
  assert.ok([...answers][0]?.startsWith("200 ") && [...answers][0]?.includes(AUTH_SUCCESS_MESSAGES.RESET_LINK_REQUESTED));
  assert.equal(emails.length, 3, "Only the live account gets email, three times an hour");
  assert.ok(logs.some((line) => line.includes("hourly link limit")));
  assert.ok(!logs.join("\n").includes("shopper@example.com"));
});

test("a storage or email failure is logged safely and does not change the answer", async () => {
  globalThis.fetch = async (input) => String(input).includes("mailjet")
    ? Response.json({ ErrorCode: "mj-0001", ErrorMessage: "API key suspended" }, { status: 401 })
    : Response.json({ success: true, action: "forgot_password", hostname: "localhost" });
  assert.equal((await askFor("shopper@example.com")).status, 200);
  await runDeferred();
  assert.ok(logs.some((line) => line.includes('"httpStatus":401') && line.includes("mj-0001")));
  assert.ok(logs.includes("[password-reset] Email delivery failed (Mailjet rejected the email.)."));

  fixture.db.passwordResetToken.count = async () => { throw new Error("raw query for shopper@example.com"); };
  assert.equal((await askFor("shopper@example.com")).status, 200);
  await runDeferred();
  assert.ok(!logs.join("\n").includes("raw query"));

  fixture.db.passwordResetToken.findFirst = async () => { throw new Error("raw query"); };
  const response = await save("a".repeat(64));
  assert.equal(response.status, 503);
  assert.equal(await code(response), "SERVER_ERROR");
  assert.ok(!logs.join("\n").includes("raw query"));
});

test("a bad email or a failed captcha never reaches the account lookup", async () => {
  assert.equal((await askFor("not-an-email")).status, 422);
  globalThis.fetch = async () => Response.json({ success: false });
  const response = await askFor("shopper@example.com");
  assert.equal(response.status, 400);
  assert.equal(await code(response), "SECURITY_CHECK_FAILED");
  assert.equal(deferred.length, 0);
});

test("the hourly limit ends after an hour and clears old links", async () => {
  const start = Date.now();
  for (let index = 0; index < 3; index++) await newLink("shopper@example.com", new Date(start));
  assert.equal(await createPasswordReset("shopper@example.com", new Date(start + 59 * MINUTE)), null);
  await newLink("other@example.com", new Date(start + 59 * MINUTE));
  await newLink("shopper@example.com", new Date(start + 60 * MINUTE));
  assert.equal(fixture.rows("passwordResetToken").length, 2, "Expired links do not pile up");
});

test("a link works once, for 30 minutes, and using it cancels the account's other links", async () => {
  const start = Date.now();
  const first = await newLink("shopper@example.com", new Date(start));
  const second = await newLink("shopper@example.com", new Date(start));
  const other = await newLink("other@example.com", new Date(start));

  assert.equal(await resetPassword(first, NEW_PASSWORD, new Date(start + 30 * MINUTE)), false, "Expired");
  assert.equal(await resetPassword(first, NEW_PASSWORD, new Date(start + 30 * MINUTE - 1)), true);
  for (const token of [first, second, "a".repeat(64), "not-a-token", undefined]) {
    const response = await save(token, "Another789!pass");
    assert.equal(response.status, 400);
    assert.equal(await code(response), "INVALID_RESET_LINK");
  }
  assert.equal(await canSignIn("shopper@example.com", NEW_PASSWORD), true);
  assert.equal((await save(other)).status, 200, "Another account's link still works");
});

test("two simultaneous requests cannot both use one link", async () => {
  const token = await newLink();
  const results = await Promise.all([resetPassword(token, NEW_PASSWORD), resetPassword(token, "Another789!pass")]);
  assert.deepEqual(results.sort(), [false, true]);
});

test("a weak or mismatched password is refused without using up the link", async () => {
  const token = await newLink();
  assert.equal(await code(await save(token, "weak")), "WEAK_PASSWORD");
  assert.equal(await code(await save(token, NEW_PASSWORD, OLD_PASSWORD)), "PASSWORD_MISMATCH");
  assert.equal(await canSignIn("shopper@example.com", OLD_PASSWORD), true);
  assert.equal((await save(token)).status, 200);
});

test("an account trashed after the request cannot be reset", async () => {
  const token = await newLink();
  await fixture.db.user.updateMany({ where: { email: "shopper@example.com" }, data: { deletedAt: new Date() } });
  assert.equal(await resetPassword(token, NEW_PASSWORD), false);
});

test("a reset ends the sign-in lockout, as the lockout message promises", async () => {
  for (let attempt = 0; attempt < 5; attempt++) await canSignIn("shopper@example.com", "WrongPassword1!");
  assert.equal(isAccountLocked("shopper@example.com"), true);
  assert.equal((await save(await newLink())).status, 200);
  assert.equal(await canSignIn("shopper@example.com", NEW_PASSWORD), true);
});
