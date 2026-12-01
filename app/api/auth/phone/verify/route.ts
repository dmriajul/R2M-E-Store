import { NextResponse, type NextRequest } from "next/server";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { verifyPhoneOtp } from "@/lib/phone-verification";
import { normalizePhone } from "@/lib/phone";
import { parseTurnstileRequestRecord } from "@/lib/turnstile";
import type { AuthApiFailure, AuthErrorCode } from "@/lib/auth-messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Brute-force ceiling per IP — the per-code attempt cap is enforced on the row. */
const verifyLimiter = createRateLimiter({ max: 20, windowMs: 15 * 60 * 1000 });

function failure(code: AuthErrorCode, status: number, retryAfter?: number): NextResponse<AuthApiFailure> {
  return NextResponse.json<AuthApiFailure>(
    { data: null, success: false, error: code, code },
    { status, headers: { "Cache-Control": "no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } },
  );
}

/**
 * Verifies a phone OTP and — only on a successful atomic consume — marks the
 * owning account's phone verified (`User.phoneVerified`). An unverified
 * number is never written as verified anywhere else.
 *
 * Invalid, expired and attempt-exhausted codes are told apart for UX; a
 * number with no active challenge answers exactly like a wrong code
 * (`OTP_INVALID`), so probing never confirms an account exists.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const ip = clientIp(request.headers);
  const rate = verifyLimiter.check(ip);
  if (!rate.ok) return failure("OTP_TOO_MANY_ATTEMPTS", 429, rate.retryAfter);

  const parsedBody = await parseTurnstileRequestRecord(request);
  if (!parsedBody) return failure("INVALID_REQUEST", 400);
  // No Turnstile here: verification is already attempt-capped per code and
  // rate-limited per IP; the code itself is the bearer secret.

  const phone = normalizePhone(parsedBody.record.phone);
  if (!phone) return failure("INVALID_PHONE", 422);
  const code = typeof parsedBody.record.code === "string" ? parsedBody.record.code.trim() : "";
  if (!/^\d{6}$/.test(code)) return failure("OTP_INVALID", 400);

  try {
    const result = await verifyPhoneOtp(phone, code);
    if (result.ok) {
      return NextResponse.json(
        { data: { verified: true }, success: true, error: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    switch (result.reason) {
      case "expired":
        return failure("OTP_EXPIRED", 400);
      case "too-many-attempts":
        return failure("OTP_TOO_MANY_ATTEMPTS", 429);
      default:
        return failure("OTP_INVALID", 400);
    }
  } catch {
    console.error("[phone-otp] Verification storage unavailable");
    return failure("SERVER_ERROR", 503);
  }
}
