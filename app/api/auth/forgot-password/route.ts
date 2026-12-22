import { after, NextResponse, type NextRequest } from "next/server";
import { AUTH_SUCCESS_MESSAGES, type AuthApiFailure, type AuthErrorCode } from "@/lib/auth-messages";
import type { VerificationRecipient } from "@/lib/email-verification";
import { buildPasswordResetEmail } from "@/lib/emails/password-reset-email";
import { sendMailjetEmail } from "@/lib/mailjet";
import { createPasswordReset } from "@/lib/password-reset";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import {
  extractTurnstileToken,
  parseTurnstileRequestRecord,
  verifyTurnstileToken,
} from "@/lib/turnstile";
import { authValidationErrors, forgotPasswordSchema } from "@/lib/validations/auth";

export const runtime = "nodejs";
const limiter = createRateLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

function failure(code: AuthErrorCode, status: number, headers?: HeadersInit) {
  return NextResponse.json<AuthApiFailure>(
    { success: false, data: null, error: code, code },
    { status, headers },
  );
}

async function sendResetLink(email: string): Promise<void> {
  let recipient: VerificationRecipient | null;
  try {
    recipient = await createPasswordReset(email);
  } catch {
    // A raw database error can quote query values, so it is never logged here.
    console.error("[password-reset] Account storage unavailable; no email sent.");
    return;
  }
  if (!recipient) return;
  try {
    await sendMailjetEmail(buildPasswordResetEmail(recipient));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    console.error(`[password-reset] Email delivery failed (${reason}).`);
  }
}

/** Always answers valid requests with the same message, whether or not the account exists. */
export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  const rate = limiter.check(ip);
  if (!rate.ok) return failure("TOO_MANY_REQUESTS", 429, { "Retry-After": String(rate.retryAfter) });
  const body = await parseTurnstileRequestRecord(request);
  if (!body) return failure("INVALID_REQUEST", 400);
  const parsed = forgotPasswordSchema.safeParse(body.record);
  if (!parsed.success) return failure(authValidationErrors(parsed.error).code, 422);
  const captchaToken = extractTurnstileToken(body.record, request.headers);
  if (!await verifyTurnstileToken(captchaToken, { action: "forgot_password", remoteIp: ip, requestHeaders: request.headers })) {
    return failure("SECURITY_CHECK_FAILED", 400);
  }

  // The account is looked up only after the response, so timing cannot reveal it either.
  after(() => sendResetLink(parsed.data.email));
  return NextResponse.json({
    success: true,
    data: null,
    error: null,
    message: AUTH_SUCCESS_MESSAGES.RESET_LINK_REQUESTED,
  });
}
