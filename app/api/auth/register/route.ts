import { NextResponse, type NextRequest } from "next/server";
import { newRecordId } from "@/lib/record-id";
import { createRateLimiter, clientIp } from "@/lib/rate-limit";
import { queueVerificationEmail } from "@/lib/emails/queue-verification-email";
import { newVerificationToken } from "@/lib/verification-tokens";
import { createUser } from "@/lib/data/users";
import {
  extractTurnstileToken,
  parseTurnstileRequestRecord,
  verifyTurnstileToken,
} from "@/lib/turnstile";
import type { AuthApiFailure, AuthErrorCode, AuthField } from "@/lib/auth-messages";
import { authValidationErrors } from "@/lib/validations/auth";
import { registerApiSchema } from "@/lib/validations";
import type { ApiResponse, AuthUser } from "@/types";

export const runtime = "nodejs";
const limiter = createRateLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

/**
 * Registers a customer with **name + email + password** (email required).
 *
 * - Zod validates the payload (normalised email, strong password), bcrypt
 *   hashes the password, Prisma stores the row and its verification token in
 *   a transaction. No configured database means 503 — never an in-memory
 *   account or a success-looking response.
 * - A duplicate email returns the **same generic 201** as a real registration
 *   (no account, no email sent): an attacker cannot tell whether an email
 *   already belongs to an account.
 * - The account cannot start a customer session until the emailed
 *   verification link is used (`/auth/verify-email-pending`).
 * - There is no phone number, phone OTP or SMS step: account-level phone
 *   authentication was removed.
 */
function failure(code: AuthErrorCode, status: number, fieldErrors?: Partial<Record<AuthField, AuthErrorCode>>, headers?: HeadersInit) {
  return NextResponse.json<AuthApiFailure>({ data: null, success: false, error: code, code, ...(fieldErrors ? { fieldErrors } : {}) }, { status, headers });
}

/**
 * The exact payload a real registration returns, rebuilt for the duplicate
 * case so the two responses are indistinguishable:
 *
 *  - the **submitted** (normalised) identifiers are echoed back — the caller
 *    already knows them, while `null` here would have distinguished the fake
 *    from a real success that echoes what it stored (review finding F1);
 *  - `id` uses the same cuid-v1 format Prisma generates (`lib/record-id.ts`);
 *  - fields follow the Prisma model's column order and carry the same
 *    `null`s, so keysets and value shapes match a real row exactly.
 *
 * Nothing is created and nothing is sent — existence stays unknowable.
 */
type RegisterSuccess = ApiResponse<AuthUser & { source: string; redirectTo: string }>;

function genericSuccess(
  input: { name: string; email: string },
  redirectTo: string,
): RegisterSuccess {
  const now = new Date();
  return {
    data: {
      id: newRecordId(),
      name: input.name,
      email: input.email,
      emailVerified: null,
      role: "CUSTOMER",
      avatar: null,
      deletedAt: null,
      deletedById: null,
      createdAt: now,
      updatedAt: now,
      source: "database",
      redirectTo,
    },
    error: null,
    success: true,
    source: "database",
    // Same wire shape as the real response (which also carries Prisma `null`s
    // the AuthUser type spells as optional) — cast once, here only.
  } as unknown as RegisterSuccess;
}

export async function POST(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<AuthUser & { source: string; redirectTo: string }> | AuthApiFailure>> {
  const ip = clientIp(request.headers);
  const rate = limiter.check(ip);
  if (!rate.ok) return failure("ACCOUNT_LOCKED", 429, undefined, { "Retry-After": String(rate.retryAfter) });
  const parsedBody = await parseTurnstileRequestRecord(request);
  if (!parsedBody) return failure("INVALID_REQUEST", 400);
  const payload = parsedBody.formEncoded && typeof parsedBody.record.acceptedTerms === "string"
    ? {
        ...parsedBody.record,
        acceptedTerms: parsedBody.record.acceptedTerms === "true" || parsedBody.record.acceptedTerms === "on",
      }
    : parsedBody.record;

  const parsed = registerApiSchema.safeParse(payload);
  if (!parsed.success) {
    const result = authValidationErrors(parsed.error);
    return failure(result.code, 422, result.fieldErrors);
  }
  const token = extractTurnstileToken(payload, request.headers);
  if (!await verifyTurnstileToken(token, { action: "register", remoteIp: ip, requestHeaders: request.headers })) {
    return NextResponse.json(
      { data: null, success: false, error: "invalid_captcha", code: "SECURITY_CHECK_FAILED" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const email = parsed.data.email;
  const redirectTo = "/auth/verify-email-pending";

  try {
    const issued = newVerificationToken(email);
    const { user, source } = await createUser(
      {
        name: parsed.data.name,
        email,
        password: parsed.data.password,
      },
      issued.record,
    );

    // Generic duplicate: byte-comparable with a real success — same status,
    // keysets, submitted email and id format. Nothing is created or sent, so
    // existence stays unknowable.
    if (!user) {
      return NextResponse.json(
        genericSuccess({ name: parsed.data.name, email }, redirectTo),
        { status: 201 },
      );
    }

    queueVerificationEmail({ email: user.email, name: user.name, token: issued.token });

    return NextResponse.json(
      {
        data: { ...user, source, redirectTo },
        error: null,
        success: true,
        source,
      },
      { status: 201 },
    );
  } catch {
    console.error("[registration] Account storage unavailable");
    return failure("SERVER_ERROR", 503);
  }
}
