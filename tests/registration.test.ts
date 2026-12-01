/**
 * Customer registration — data-layer and API behaviour.
 *
 * These tests run against the in-memory Prisma contract fixture (not a live
 * database). They verify the logic that the production failure broke: durable
 * account creation, bcrypt hashing, duplicate-email rejection, verification
 * token storage, Turnstile gating, and fail-closed database handling.
 *
 * NOTE: the production incident (registration + Google OAuth both failing) was
 * caused by the database being out of sync with `prisma/schema.prisma` — the
 * `VerificationToken`/`GoogleIdentity` tables and the `User.emailVerified`
 * column added by `prisma/changes/20261016_email_verification.sql` and
 * `prisma/changes/20261124_google_oauth.sql` were never applied. Those tables
 * exist in this fixture, which is why these tests pass here while the live
 * database (missing the tables) rejected every write.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { compare } from "bcryptjs";
import { installTestDatabase } from "./support/test-database";
import { createUser } from "../lib/data/users";
import { newVerificationToken } from "../lib/verification-tokens";
import { registerApiSchema } from "../lib/validations";
import type { PrismaLikeClient } from "../lib/prisma";

const scope = globalThis as typeof globalThis & {
  prisma?: PrismaLikeClient;
  prismaUnavailable?: boolean;
};
const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  delete scope.prisma;
  delete scope.prismaUnavailable;
});

function setup(users: Record<string, unknown>[] = []) {
  const fixture = installTestDatabase({ user: users as never });
  Object.assign(globalThis, { prisma: fixture.db });
  return fixture;
}

test("successful new customer registration creates a CUSTOMER, hashes the password, and stores a verification token", async () => {
  const fixture = setup();
  const issued = newVerificationToken("Buyer@Example.com");
  const { user, error, source } = await createUser(
    {
      name: "Buyer One",
      email: "Buyer@Example.com",
      phone: "+8801711111111",
      password: "SecretPass123!",
    },
    issued.record,
  );

  assert.equal(error, null);
  assert.ok(user);
  if (!user) return;
  assert.equal(user.role, "CUSTOMER");
  assert.equal(user.email, "buyer@example.com");
  assert.equal(source, "database");

  const row = fixture.rows("user").find((u) => u.id === user.id);
  assert.ok(row, "user row must exist");
  assert.ok(
    typeof row!.password === "string" && row!.password.startsWith("$2"),
    "password must be bcrypt-hashed",
  );
  assert.ok(await compare("SecretPass123!", row!.password));

  const tokens = fixture.rows("verificationToken");
  assert.equal(tokens.length, 1, "exactly one verification token is stored");
  assert.equal(tokens[0].identifier, "buyer@example.com");
  // The raw bearer token is never persisted — only its SHA-256 digest.
  assert.notEqual(tokens[0].token, issued.token);
});

test("duplicate normalized email is rejected without creating a second account", async () => {
  const fixture = setup();
  const first = await createUser(
    { name: "First", email: "dup@example.com", password: "SecretPass123!" },
    newVerificationToken("dup@example.com").record,
  );
  assert.ok(first.user, "first registration succeeds");

  const second = await createUser(
    { name: "Second", email: "DUP@example.com", password: "SecretPass123!" },
    newVerificationToken("dup@example.com").record,
  );
  assert.equal(second.user, null);
  assert.equal(second.error, "EMAIL_ALREADY_EXISTS");
  assert.equal(fixture.rows("user").length, 1, "no duplicate account");
});

test("registerApiSchema rejects invalid email, weak password, and unaccepted terms", () => {
  assert.equal(
    registerApiSchema.safeParse({
      name: "A",
      email: "not-an-email",
      password: "weak",
      acceptedTerms: true,
    }).success,
    false,
  );
  assert.equal(
    registerApiSchema.safeParse({
      name: "Alice",
      email: "alice@example.com",
      password: "NoSpecial1",
      acceptedTerms: true,
    }).success,
    false,
  );
  assert.equal(
    registerApiSchema.safeParse({
      name: "Alice",
      email: "alice@example.com",
      password: "GoodPass1!",
      acceptedTerms: false,
    }).success,
    false,
  );
  assert.equal(
    registerApiSchema.safeParse({
      name: "Alice",
      email: "alice@example.com",
      password: "GoodPass1!",
      acceptedTerms: true,
    }).success,
    true,
  );
});

test("database creation failure fails closed (no account fabricated)", async () => {
  delete scope.prisma;
  delete scope.prismaUnavailable;
  let threw = false;
  try {
    await createUser({ name: "X", email: "x@example.com", password: "GoodPass1!" });
  } catch {
    threw = true;
  }
  assert.equal(threw, true, "missing database must throw, never fabricate an account");
});

test("registration API rejects a failed Turnstile verification and creates no account", async (context) => {
  const fixture = setup();
  context.mock.module("../lib/turnstile", {
    namedExports: {
      extractTurnstileToken: (payload: Record<string, unknown>) =>
        (payload?.["cf-turnstile-response"] as string) ?? "",
      parseTurnstileRequestRecord: async (req: Request) => ({
        record: await req.json(),
        formEncoded: false,
      }),
      verifyTurnstileToken: async () => false,
    },
  });

  const { POST } = await import("../app/api/auth/register/route?bust=reg-fail");
  const res = await POST(
    new NextRequest("https://mukra.example/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Buyer",
        email: "a@example.com",
        password: "GoodPass1!",
        acceptedTerms: true,
        "cf-turnstile-response": "x",
      }),
    }),
  );

  assert.equal(res.status, 400);
  const body = (await res.json()) as { code?: string };
  assert.equal(body.code, "SECURITY_CHECK_FAILED");
  assert.equal(fixture.rows("user").length, 0, "no account on failed captcha");
});

test("registration API accepts a passing Turnstile verification and creates the account", async (context) => {
  const fixture = setup();
  context.mock.module("../lib/turnstile", {
    namedExports: {
      extractTurnstileToken: (payload: Record<string, unknown>) =>
        (payload?.["cf-turnstile-response"] as string) ?? "",
      parseTurnstileRequestRecord: async (req: Request) => ({
        record: await req.json(),
        formEncoded: false,
      }),
      verifyTurnstileToken: async () => true,
    },
  });

  const { POST } = await import("../app/api/auth/register/route?bust=reg-ok");
  const res = await POST(
    new NextRequest("https://mukra.example/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Buyer",
        email: "buyer2@example.com",
        password: "GoodPass1!",
        acceptedTerms: true,
        "cf-turnstile-response": "good",
      }),
    }),
  );

  assert.equal(res.status, 201);
  assert.equal(fixture.rows("user").length, 1);
  assert.equal(fixture.rows("verificationToken").length, 1);
});
