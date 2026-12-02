/**
 * Phone OTP core — issue, throttle and atomically consume short-lived codes
 * for phone-number registration.
 *
 * Security rules (mirroring `lib/verification-tokens.ts` / `lib/email-verification.ts`):
 *  - The 6-digit code exists in the SMS only; the row stores its SHA-256.
 *  - Expiry (`PHONE_OTP_TTL_MS`), resend cooldown (`PHONE_OTP_RESEND_COOLDOWN_MS`),
 *    hourly resend caps and per-code attempt limits live on the row so they
 *    hold across independent serverless instances.
 *  - Verification consumes the row atomically and only then marks
 *    `User.phoneVerified` — an unverified number is never written as verified,
 *    and a failed consume rolls the deletion back.
 *  - The caller (route) adds IP rate limiting and Turnstile; this layer owns
 *    per-number abuse limits.
 *
 * Nothing here ever logs a code, digest or phone number.
 */

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { requireDatabase } from "@/lib/prisma";

/** How long one code stays valid. */
export const PHONE_OTP_TTL_MS = 10 * 60 * 1000;
/** Minimum seconds between two sends to the same number. */
export const PHONE_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
/** Verify attempts against one code before it is invalidated. */
export const PHONE_OTP_MAX_ATTEMPTS = 5;
/** Hourly resend window (mirrors VerificationToken's window). */
export const PHONE_OTP_RESEND_WINDOW_MS = 60 * 60 * 1000;
export const MAX_PHONE_OTP_RESENDS = 3;

export type IssueOtpResult =
  | { ok: true; code: string }
  | { ok: false; reason: "cooldown" | "resend-limit" };

export type VerifyOtpResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "expired" | "too-many-attempts" };

interface PhoneOtpRow {
  id: string;
  phone: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
  resendCount: number;
  resendWindowStart: Date;
}

export function hashOtpCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** Constant-time digest comparison (both sides are SHA-256 hex strings). */
function digestMatches(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Customer-facing SMS body. The code is the only secret it carries. */
export function phoneOtpMessage(code: string): string {
  return `Your MUKRA verification code is ${code}. It expires in 10 minutes. We will never ask you for it.`;
}

function newOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * Issues (or rotates) the active code for a normalised phone number.
 *
 * Enforces the resend cooldown and the hourly resend cap inside one
 * transaction so parallel resends from different instances cannot bypass
 * either limit. Returns the raw code for the SMS — never persisted.
 */
export async function issuePhoneOtp(phone: string, now = new Date()): Promise<IssueOtpResult> {
  const code = newOtpCode();
  const record = {
    phone,
    codeHash: hashOtpCode(code),
    expiresAt: new Date(now.getTime() + PHONE_OTP_TTL_MS),
    attempts: 0,
    lastSentAt: now,
    resendWindowStart: now,
  };

  try {
    return await requireDatabase<IssueOtpResult>((db) =>
      db.$transaction(async (tx) => {
        const existing = (await tx.phoneOtp.findUnique({
          where: { phone },
          select: {
            id: true,
            lastSentAt: true,
            resendCount: true,
            resendWindowStart: true,
          },
        })) as Pick<PhoneOtpRow, "id" | "lastSentAt" | "resendCount" | "resendWindowStart"> | null;

        if (existing) {
          if (now.getTime() - existing.lastSentAt.getTime() < PHONE_OTP_RESEND_COOLDOWN_MS) {
            return { ok: false, reason: "cooldown" } as const;
          }
          // Reset the hourly window once it has elapsed, then check the cap
          // with a conditional update so concurrent resends serialize.
          await tx.phoneOtp.updateMany({
            where: { phone, resendWindowStart: { lte: new Date(now.getTime() - PHONE_OTP_RESEND_WINDOW_MS) } },
            data: { resendCount: 0, resendWindowStart: now },
          });
          const reserved = await tx.phoneOtp.updateMany({
            where: { phone, resendCount: { lt: MAX_PHONE_OTP_RESENDS } },
            data: {
              codeHash: record.codeHash,
              expiresAt: record.expiresAt,
              attempts: 0,
              lastSentAt: now,
              resendCount: { increment: 1 },
            },
          });
          if (reserved.count !== 1) return { ok: false, reason: "resend-limit" } as const;
          return { ok: true, code } as const;
        }

        await tx.phoneOtp.create({
          data: { ...record, resendCount: 1 },
        });
        return { ok: true, code } as const;
      }),
    );
  } catch (error) {
    // A concurrent issue for the same number wins on the unique phone key —
    // surface it as a cooldown instead of failing the request twice.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return { ok: false, reason: "cooldown" };
    }
    throw error; // Storage failures become 503 at the API boundary.
  }
}

/**
 * Atomically verifies a code and, only on a successful consume, marks the
 * owning account's phone verified. Returns typed reasons for the UI — the
 * route maps them to fixed public copy.
 */
export async function verifyPhoneOtp(
  phone: string,
  code: string,
  now = new Date(),
): Promise<VerifyOtpResult> {
  if (!/^\d{6}$/.test(code)) return { ok: false, reason: "invalid" };
  const digest = hashOtpCode(code);

  try {
    return await requireDatabase<VerifyOtpResult>((db) =>
      db.$transaction(async (tx) => {
        const row = (await tx.phoneOtp.findUnique({
          where: { phone },
          select: { id: true, codeHash: true, expiresAt: true, attempts: true },
        })) as Pick<PhoneOtpRow, "id" | "codeHash" | "expiresAt" | "attempts"> | null;

        if (!row) return { ok: false, reason: "invalid" } as const;
        if (row.expiresAt <= now) return { ok: false, reason: "expired" } as const;
        if (row.attempts >= PHONE_OTP_MAX_ATTEMPTS) return { ok: false, reason: "too-many-attempts" } as const;

        if (!digestMatches(row.codeHash, digest)) {
          // Conditional increment: parallel wrong guesses cannot skip the cap.
          const bumped = await tx.phoneOtp.updateMany({
            where: { id: row.id, attempts: { lt: PHONE_OTP_MAX_ATTEMPTS } },
            data: { attempts: { increment: 1 } },
          });
          const exhausted = row.attempts + 1 >= PHONE_OTP_MAX_ATTEMPTS;
          if (exhausted && bumped.count === 1) {
            // Deliberate invalidation must NOT delete the row: the hourly
            // resend counters (`resendCount`/`resendWindowStart`) live here,
            // and burning codes to force a fresh row would reset the cap
            // (review finding F4). The row stays with `attempts` at the cap,
            // so every later verify fails the pre-check until a legitimate
            // resend rotates the code — which honours the cap.
            return { ok: false, reason: "too-many-attempts" } as const;
          }
          return { ok: false, reason: "invalid" } as const;
        }

        // Consume first…
        const consumed = await tx.phoneOtp.deleteMany({
          where: { id: row.id, codeHash: digest, expiresAt: { gt: now } },
        });
        if (consumed.count !== 1) return { ok: false, reason: "invalid" } as const;

        // …then verify the owning live account; throw to roll the consume
        // back when the row has no (live) owner — never mark a ghost verified.
        const updated = await tx.user.updateMany({
          where: { phone, deletedAt: null },
          data: { phoneVerified: now },
        });
        if (updated.count !== 1) throw new Error("PhoneOtp owner missing");

        return { ok: true } as const;
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.message === "PhoneOtp owner missing") {
      return { ok: false, reason: "invalid" };
    }
    throw error; // Storage failures become 503, never a fake success.
  }
}
