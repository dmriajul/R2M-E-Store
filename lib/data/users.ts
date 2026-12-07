/** Durable accounts use Prisma User + bcrypt only — there is no demo directory. */

import type { NewVerificationTokenRecord } from "@/lib/verification-tokens";
import { compare, hash } from "bcryptjs";
import { requireDatabase } from "@/lib/prisma";
import type { AuthRole, AuthUser } from "@/types";

import { isAccountLocked, recordFailedLoginAttempt, clearFailedLoginAttempts } from "@/lib/auth-attempts";
export { isAccountLocked, clearFailedLoginAttempts, resetLoginRateLimits, getFailedLoginAuditLog, MAX_LOGIN_ATTEMPTS, LOGIN_LOCKOUT_WINDOW_MS } from "@/lib/auth-attempts";
export type { FailedLoginAuditEntry } from "@/lib/auth-attempts";

export const BCRYPT_ROUNDS = 10;

export interface UserRecord extends AuthUser {
  /** bcrypt hash for persisted accounts. */
  password: string;
}

const normalise = (email: string): string => email.trim().toLowerCase();

/**
 * Columns every credential/session lookup reads from `User`.
 *
 * Deliberately limited to columns that exist in production: account-level
 * phone authentication (`User.phone`, `User.phoneVerified`, `PhoneOtp`) was
 * removed, and selecting a missing column is exactly what produced the
 * `P2022` sign-in failures.
 */
export const AUTH_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  password: true,
  role: true,
  avatar: true,
  emailVerified: true,
  deletedAt: true,
} as const;

/**
 * A customer session requires a verified email address. Email + Password
 * accounts are verified through the emailed link; Google accounts are created
 * with `emailVerified` set only after Google's `email_verified` claim is true.
 */
export function isCustomerVerified(user: {
  emailVerified?: Date | string | null;
}): boolean {
  return Boolean(user.emailVerified);
}

/**
 * Looks a user up by email (no password check).
 *
 * **Trashed accounts are not found.** A row with `deletedAt` set is invisible
 * here, which is what makes the soft delete real: the account cannot sign in.
 * Its email remains reserved by @unique until the account is permanently purged.
 */
export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const address = normalise(email);
  if (!address) return null;

  return requireDatabase(async (db) => {
    const row = (await db.user.findFirst({
      where: { email: { equals: address, mode: "insensitive" }, deletedAt: null },
      select: AUTH_USER_SELECT,
    })) as (UserRecord & { deletedAt?: Date | string | null }) | null;
    if (!row || row.deletedAt) return null;
    const { deletedAt: _deletedAt, ...user } = row;
    void _deletedAt;
    return user;
  });
}

/** Why a credentials check failed — surfaced to the login form as a code. */
export type CredentialFailure = "invalid-credentials" | "too-many-attempts";

export interface CredentialResult {
  user: AuthUser | null;
  failure: CredentialFailure | null;
}

/**
 * Credentials check used by the NextAuth credentials provider.
 *
 * `email` is normalised (trimmed, lower-cased) before lookup and is also the
 * lockout key (plus IP), so case variations cannot dodge the attempt counter.
 *
 * The failure *reason* is returned (rather than just `null`) so the login form
 * can explain what went wrong — Auth.js forwards the code via
 * `?error=CredentialsSignin&code=…`.
 */
export async function verifyCredentialsDetailed(
  email: string,
  password: string,
  options?: { ip?: string },
): Promise<CredentialResult> {
  const lockKey = normalise(email);
  if (isAccountLocked(lockKey, options?.ip)) return { user: null, failure: "too-many-attempts" };
  const user = lockKey ? await findUserByEmail(lockKey) : null;
  // Always do one bcrypt comparison, including missing/trashed/invalid-hash rows.
  // This reduces the obvious existence timing signal; DB/network latency is not constant-time.
  const validHash = Boolean(user && /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/.test(user.password));
  const dummyHash = "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
  const matches = await compare(password, validHash && user ? user.password : dummyHash).catch(() => false);
  if (!user || !validHash || !matches) {
    const locked = recordFailedLoginAttempt(lockKey, options?.ip);
    return { user: null, failure: locked ? "too-many-attempts" : "invalid-credentials" };
  }
  clearFailedLoginAttempts(lockKey);
  return { user: stripPassword(user), failure: null };
}

/** Boolean-only wrapper (kept for convenience and older call sites). */
export async function verifyCredentials(email: string, password: string): Promise<AuthUser | null> {
  return (await verifyCredentialsDetailed(email, password)).user;
}

export interface CreateUserInput {
  name: string;
  /** Required: normalised (trimmed, lower-cased) before the unique check. */
  email: string;
  password: string;
  role?: AuthRole;
}

/** Internal duplicate reason — never surfaced verbatim by the API (which returns a generic response). */
export type CreateUserError = "EMAIL_ALREADY_EXISTS";

/**
 * Commits a durable account and its initial verification token atomically;
 * never fabricates success.
 *
 * The email is checked against *all* rows — including soft-deleted ones,
 * whose address stays reserved — before the insert, with the unique
 * constraint on `User.email` closing the race.
 */
export async function createUser(
  input: CreateUserInput,
  verification?: NewVerificationTokenRecord,
): Promise<{ user: AuthUser | null; error: string | null; source: "database" }> {
  const email = normalise(input.email ?? "");
  if (!email) {
    return { user: null, error: "EMAIL_REQUIRED", source: "database" };
  }
  try {
    const user = await requireDatabase(async (db) => {
      const passwordHash = await hash(input.password, BCRYPT_ROUNDS);
      return db.$transaction(async (tx) => {
        // Include trash: emails stay reserved. Normalize legacy mixed-case
        // email lookups too.
        const existing = await tx.user.findFirst({
          where: { email: { equals: email, mode: "insensitive" } }, select: { id: true },
        });
        if (existing) return null;
        const created = (await tx.user.create({
          data: { name: input.name, email, password: passwordHash, role: input.role ?? "CUSTOMER" },
        })) as UserRecord;
        if (verification) {
          await tx.verificationToken.upsert({ where: { identifier: email },
            create: { ...verification, identifier: email }, update: { ...verification, identifier: email } });
        }
        return stripPassword(created);
      });
    });
    const duplicateError: CreateUserError | null = user ? null : "EMAIL_ALREADY_EXISTS";
    return { user, error: duplicateError, source: "database" };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      // Unique email collided with a concurrent registration.
      return { user: null, error: "EMAIL_ALREADY_EXISTS", source: "database" };
    }
    throw error; // Storage, grants, schema and transaction failures become 503 at the API boundary.
  }
}

export function stripPassword(user: UserRecord): AuthUser {
  const { password: _password, ...rest } = user;
  void _password;
  return rest;
}

/** Server-derived session flag; Credentials enforces verification for new customer sessions. */
export async function getUserEmailVerificationStatus(id: string): Promise<boolean> {
  return requireDatabase(async (db) => {
    const user = (await db.user.findUnique({ where: { id },
      select: { emailVerified: true, deletedAt: true } })) as
      { emailVerified: Date | null; deletedAt: Date | null } | null;
    return Boolean(user && !user.deletedAt && isCustomerVerified(user));
  });
}
