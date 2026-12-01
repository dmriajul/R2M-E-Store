import { NextResponse, type NextRequest } from "next/server";
import { deferAfter } from "@/lib/defer";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { requireDatabase } from "@/lib/prisma";
import { issuePhoneOtp, phoneOtpMessage } from "@/lib/phone-verification";
import { isSmsProviderConfigured, sendSms, SmsUnavailableError } from "@/lib/sms";
import { normalizePhone } from "@/lib/phone";
import {
  extractTurnstileToken,
  parseTurnstileRequestRecord,
  verifyTurnstileToken,
} from "@/lib/turnstile";
import type { AuthApiFailure, AuthErrorCode } from "@/lib/auth-messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-IP abuse ceiling; the per-number cooldown/caps live on the PhoneOtp row. */
const sendLimiter = createRateLimiter({ max: 6, windowMs: 15 * 60 * 1000 });

function failure(code: AuthErrorCode, status: number, retryAfter?: number): NextResponse<AuthApiFailure> {
  return NextResponse.json<AuthApiFailure>(
    { data: null, success: false, error: code, code },
    { status, headers: { "Cache-Control": "no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } },
  );
}

/**
 * Requests an OTP for a phone number (initial send is triggered by
 * registration; this endpoint powers **resend** from the pending page).
 *
 * Non-disclosure: for every syntactically valid number the response is the
 * same generic 200 — whether an unverified account exists, the code is
 * already sent, the cooldown is running, or the hourly cap is reached, the
 * caller learns nothing about account existence. The SMS is only actually
 * issued when a live, phone-unverified account owns the number and limits
 * allow it.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const ip = clientIp(request.headers);
  const rate = sendLimiter.check(ip);
  if (!rate.ok) return failure("OTP_RESEND_LIMITED", 429, rate.retryAfter);

  const parsedBody = await parseTurnstileRequestRecord(request);
  if (!parsedBody) return failure("INVALID_REQUEST", 400);
  const token = extractTurnstileToken(parsedBody.record, request.headers);
  if (!await verifyTurnstileToken(token, { action: "verify_phone", remoteIp: ip, requestHeaders: request.headers })) {
    return failure("SECURITY_CHECK_FAILED", 400);
  }

  const phone = normalizePhone(parsedBody.record.phone);
  if (!phone) return failure("INVALID_PHONE", 422);

  // Global availability first — the same answer for every number.
  if (!isSmsProviderConfigured()) {
    console.warn("[phone-otp] Send rejected: SMS provider not configured");
    return failure("SMS_UNAVAILABLE", 503);
  }

  try {
    const owner = await requireDatabase((db) =>
      db.user.findFirst({
        where: { phone, deletedAt: null, phoneVerified: null },
        select: { id: true },
      }),
    );
    if (owner) {
      const otp = await issuePhoneOtp(phone);
      if (otp.ok) {
        const message = phoneOtpMessage(otp.code);
        // Deliver after the response; gateway failures are logged by category
        // and never change this endpoint's answer.
        deferAfter(async () => {
          try {
            await sendSms({ to: phone, message });
          } catch (error) {
            const reason = error instanceof SmsUnavailableError ? error.reason : "unknown";
            console.error(`[phone-otp] SMS delivery failed (${reason}); the customer can request another code.`);
          }
        });
      }
      // cooldown/resend-limit: silently no-op — same response either way.
    }
    return NextResponse.json(
      { data: null, success: true, error: null },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[phone-otp] Verification storage unavailable");
    return failure("SERVER_ERROR", 503);
  }
}
