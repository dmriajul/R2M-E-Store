import { NextResponse, type NextRequest } from "next/server";
import { deferAfter } from "@/lib/defer";
import { newRecordId } from "@/lib/record-id";
import { createRateLimiter, clientIp } from "@/lib/rate-limit";
import { queueVerificationEmail } from "@/lib/emails/queue-verification-email";
import { newVerificationToken } from "@/lib/verification-tokens";
import { createUser } from "@/lib/data/users";
import { issuePhoneOtp, phoneOtpMessage } from "@/lib/phone-verification";
import { isSmsProviderConfigured, sendSms, SmsUnavailableError } from "@/lib/sms";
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
 * Registers a customer with **either** an email address or a phone number.
 *
 * - Zod validates the payload (at least one identifier, normalised), bcrypt
 *   hashes the password, Prisma stores the row and its verification token in
 *   a transaction. No configured database means 503 — never an in-memory
 *   account or a success-looking response.
 * - Duplicate identifiers return the **same generic 201** as a real
 *   registration (no account, no email, no SMS): an attacker cannot tell
 *   whether an email or phone already belongs to an account.
 * - Phone registration fails closed when no SMS provider is configured, and
 *   the code is only ever sent after the account exists. The initial SMS is
 *   dispatched after the response (same pattern as the verification email);
 *   delivery failures are logged by category and recovered through resend.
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
  input: { name: string; email?: string | null; phone?: string | null },
  redirectTo: string,
): RegisterSuccess {
  const now = new Date();
  return {
    data: {
      id: newRecordId(),
      name: input.name,
      email: input.email ?? null,
      emailVerified: null,
      phone: input.phone ?? null,
      phoneVerified: null,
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
  const phone = parsed.data.phone;
  // Phone-only accounts verify by OTP; accounts with an email keep the
  // existing email-verification flow (phone stored unverified, if given).
  const phoneOnly = !email && Boolean(phone);
  const redirectTo = phoneOnly ? "/auth/verify-phone-pending" : "/auth/verify-email-pending";

  // Fail closed BEFORE creating anything when phone verification cannot work:
  // an account that can never be verified must not be created.
  if (phoneOnly && !isSmsProviderConfigured()) {
    console.warn("[registration] Phone registration rejected: SMS provider not configured");
    return failure("SMS_UNAVAILABLE", 503);
  }

  try {
    const issued = email ? newVerificationToken(email) : undefined;
    const { user, source } = await createUser(
      {
        name: parsed.data.name,
        email,
        phone,
        password: parsed.data.password,
      },
      issued?.record,
    );

    // Generic duplicate: byte-comparable with a real success — same status,
    // keysets, submitted identifiers and id format. Nothing is created or
    // sent, so existence stays unknowable.
    if (!user) {
      return NextResponse.json(
        genericSuccess({ name: parsed.data.name, email, phone }, redirectTo),
        { status: 201 },
      );
    }

    if (phoneOnly && phone) {
      // Issue the OTP row now (cheap, enforces per-number limits), then hand
      // the SMS to after() so delivery never changes the response — and a
      // gateway failure is recovered through the resend flow, like email.
      const otp = await issuePhoneOtp(phone);
      if (!otp.ok) {
        // Cooldown/limit right after creation means a racing resend won; the
        // customer can request another code from the pending page.
        console.warn(`[registration] Initial phone OTP not issued: ${otp.reason}`);
      } else {
        const message = phoneOtpMessage(otp.code);
        deferAfter(async () => {
          try {
            await sendSms({ to: phone, message });
          } catch (error) {
            const reason = error instanceof SmsUnavailableError ? error.reason : "unknown";
            console.error(`[registration] SMS delivery failed (${reason}); the customer can request a new code.`);
          }
        });
      }
    } else if (email) {
      queueVerificationEmail({ email: user.email!, name: user.name, token: issued!.token });
    }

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
