/** Durable accounts use Prisma User + bcrypt only — there is no demo directory. */

import type { NewVerificationTokenRecord } from "@/lib/verification-tokens";
import { compare, hash } from "bcryptjs";
import { requireDatabase } from "@/lib/prisma";
import { classifyIdentifier, normalizePhone } from "@/lib/phone";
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
 * One verified identifier is enough for a customer session: an email account
 * is gated by `emailVerified`, a phone-only account by `phoneVerified`
 * (set exclusively by a successful OTP check). Existing accounts are
 * unaffected — their `phoneVerified` is always NULL, so their email gate is
 * exactly what it was before.
 */
export function isCustomerVerified(user: {
  email?: string | null;
  emailVerified?: Date | string | null;
  phoneVerified?: Date | string | null;
}): boolean {
  return Boolean(user.emailVerified) || Boolean(user.phoneVerified);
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

  return requireDatabase(async (db) => {
    const row = (await db.user.findFirst({
      where: { email: { equals: address, mode: "insensitive" }, deletedAt: null },
      select: { id: true, name: true, email: true, phone: true, password: true,
        role: true, avatar: true, emailVerified: true, phoneVerified: true, deletedAt: true },
    })) as (UserRecord & { deletedAt?: Date | string | null }) | null;
    if (!row || row.deletedAt) return null;
    const { deletedAt: _deletedAt, ...user } = row;
    void _deletedAt;
    return user;
  });
}

/**
 * Looks a user up by the login identifier — an email **or** a normalised
 * phone number — without disclosing which form matched. Returns `null` for
 * unknown, trashed and malformed identifiers alike; the caller only ever
 * reveals existence *after* a successful password check.
 */
export async function findUserByIdentifier(identifier: string): Promise<UserRecord | null> {
  const classified = classifyIdentifier(identifier);
  if (!classified) return null;
  const where = classified.kind === "email"
    ? { email: { equals: classified.value, mode: "insensitive" as const }, deletedAt: null }
    : { phone: classified.value, deletedAt: null };

  return requireDatabase(async (db) => {
    const row = (await db.user.findFirst({
      where,
      select: { id: true, name: true, email: true, phone: true, password: true,
        role: true, avatar: true, emailVerified: true, phoneVerified: true, deletedAt: true },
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
 * `identifier` is an email address **or** a phone number; it is normalised
 * before lookup so `017…`, `+8801…` and `008801…` address the same account.
 * The lockout keys are the normalised identifier (plus IP), so switching the
 * typed form mid-attempt cannot dodge the attempt counter.
 *
 * The failure *reason* is returned (rather than just `null`) so the login form
 * can explain what went wrong — Auth.js forwards the code via
 * `?error=CredentialsSignin&code=…`.
 */
export async function verifyCredentialsDetailed(
  identifier: string,
  password: string,
  options?: { ip?: string },
): Promise<CredentialResult> {
  const classified = classifyIdentifier(identifier);
  const lockKey = classified ? classified.value : identifier.trim().toLowerCase();
  if (isAccountLocked(lockKey, options?.ip)) return { user: null, failure: "too-many-attempts" };
  const user = classified ? await findUserByIdentifier(classified.value) : null;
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
export async function verifyCredentials(identifier: string, password: string): Promise<AuthUser | null> {
  return (await verifyCredentialsDetailed(identifier, password)).user;
}

export interface CreateUserInput {
  name: string;
  /** Optional: a phone-only account stores `null` (never an empty string). */
  email?: string | null;
  /** Optional: normalised to canonical `+digits` before the unique check. */
  phone?: string | null;
  password: string;
  role?: AuthRole;
}

/** Internal duplicate reasons — never surfaced verbatim by the API (which returns a generic response). */
export type CreateUserError = "EMAIL_ALREADY_EXISTS" | "PHONE_ALREADY_EXISTS";

/**
 * Commits a durable account and its initial verification token atomically;
 * never fabricates success.
 *
 * At least one identifier must be present. Email (when present) and phone
 * (when present, after normalisation) are both checked against *all* rows —
 * including soft-deleted ones, whose identifiers stay reserved — before the
 * insert, with the unique constraints closing the race.
 */
export async function createUser(
  input: CreateUserInput,
  verification?: NewVerificationTokenRecord,
): Promise<{ user: AuthUser | null; error: string | null; source: "database" }> {
  const email = input.email ? normalise(input.email) : null;
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (!email && !phone) {
    return { user: null, error: "IDENTIFIER_REQUIRED", source: "database" };
  }
  try {
    const user = await requireDatabase(async (db) => {
      const passwordHash = await hash(input.password, BCRYPT_ROUNDS);
      return db.$transaction(async (tx) => {
        // Include trash: unique identifiers stay reserved. Normalize legacy
        // mixed-case email lookups too.
        const existing = email
          ? await tx.user.findFirst({
              where: { email: { equals: email, mode: "insensitive" } }, select: { id: true },
            })
          : await tx.user.findFirst({
              where: { phone: phone! }, select: { id: true },
            });
        if (existing) return null;
        const created = (await tx.user.create({
          data: { name: input.name, email, phone,
            password: passwordHash, role: input.role ?? "CUSTOMER" },
        })) as UserRecord;
        if (verification && email) {
          await tx.verificationToken.upsert({ where: { identifier: email },
            create: { ...verification, identifier: email }, update: { ...verification, identifier: email } });
        }
        return stripPassword(created);
      });
    });
    const duplicateError: CreateUserError | null = user
      ? null
      : email && phone
        ? // Distinguish only for internal callers/tests; the API stays generic.
          "EMAIL_ALREADY_EXISTS"
        : phone
          ? "PHONE_ALREADY_EXISTS"
          : "EMAIL_ALREADY_EXISTS";
    return { user, error: duplicateError, source: "database" };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      // Unique email OR unique phone collided — decide which from the input.
      const reason: CreateUserError = input.email ? "EMAIL_ALREADY_EXISTS" : "PHONE_ALREADY_EXISTS";
      return { user: null, error: reason, source: "database" };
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
      select: { emailVerified: true, phoneVerified: true, deletedAt: true } })) as
      { emailVerified: Date | null; phoneVerified: Date | null; deletedAt: Date | null } | null;
    return Boolean(user && !user.deletedAt && isCustomerVerified(user));
  });
}
