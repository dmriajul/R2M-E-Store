import { NextResponse, type NextRequest } from "next/server";
import { AUTH_SUCCESS_MESSAGES, type AuthApiFailure, type AuthErrorCode } from "@/lib/auth-messages";
import { resetPassword } from "@/lib/password-reset";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { parseTurnstileRequestRecord } from "@/lib/turnstile";
import { authValidationErrors, resetPasswordSchema } from "@/lib/validations/auth";

export const runtime = "nodejs";
const limiter = createRateLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

function failure(code: AuthErrorCode, status: number, headers?: HeadersInit) {
  return NextResponse.json<AuthApiFailure>(
    { success: false, data: null, error: code, code },
    { status, headers },
  );
}

/** Sets a new password from an emailed link. The link itself is the proof, so there is no captcha. */
export async function POST(request: NextRequest) {
  const rate = limiter.check(clientIp(request.headers));
  if (!rate.ok) return failure("TOO_MANY_REQUESTS", 429, { "Retry-After": String(rate.retryAfter) });
  const body = await parseTurnstileRequestRecord(request);
  if (!body) return failure("INVALID_REQUEST", 400);
  const parsed = resetPasswordSchema.safeParse(body.record);
  if (!parsed.success) return failure(authValidationErrors(parsed.error).code, 422);
  const { token } = body.record;
  try {
    if (typeof token !== "string" || !await resetPassword(token, parsed.data.password)) {
      return failure("INVALID_RESET_LINK", 400);
    }
  } catch {
    console.error("[password-reset] Account storage unavailable; password not changed.");
    return failure("SERVER_ERROR", 503);
  }
  return NextResponse.json({
    success: true,
    data: null,
    error: null,
    message: AUTH_SUCCESS_MESSAGES.PASSWORD_RESET,
  });
}
