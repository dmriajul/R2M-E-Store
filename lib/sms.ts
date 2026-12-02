/**
 * Outbound SMS — pluggable sender interface with a **fail-closed** default.
 *
 * No SMS provider is wired into MUKRA today and this module ships no vendor
 * credentials. Until an operator explicitly configures a gateway, every send
 * fails with `SmsUnavailableError` and phone registration returns a clear
 * "verification unavailable" response — an OTP flow must never *look*
 * operational without a real provider behind it.
 *
 * Smallest secure integration (documented in docs/PHONE_AUTH_MIGRATION.md):
 *   SMS_PROVIDER=generic        enables the generic webhook adapter
 *   SMS_WEBHOOK_URL=https://…   your gateway endpoint (HTTPS required)
 *   SMS_SENDER_ID=…             optional sender label passed through
 *
 * The webhook receives `POST { json: { to, message, senderId? } }` and must
 * answer 2xx. The message text contains the OTP code, so the endpoint must be
 * your trusted gateway over HTTPS — never a public or third-party-logging URL.
 * No vendor is implied; point it at Twilio/Robi/BulkSMSBD/your own bridge.
 */

export class SmsUnavailableError extends Error {
  constructor(reason: "not-configured" | "delivery-failed") {
    super(reason === "not-configured"
      ? "SMS delivery is not configured"
      : "SMS delivery failed");
    this.name = "SmsUnavailableError";
    this.reason = reason;
  }
  reason: "not-configured" | "delivery-failed";
}

export interface SmsMessage {
  /** Canonical `+digits` recipient. */
  to: string;
  /** Full message text — the caller composes it (including the OTP code). */
  message: string;
}

type SmsEnv = Record<string, string | undefined>;

/**
 * True only when a concrete sender is configured. Phone registration checks
 * this *before* creating an account so an unavailable provider fails closed
 * without leaving an unverifiable row behind.
 */
export function isSmsProviderConfigured(env: SmsEnv = process.env): boolean {
  return env.SMS_PROVIDER === "generic" && Boolean(env.SMS_WEBHOOK_URL);
}

const SEND_TIMEOUT_MS = 10_000;

/**
 * Hands the message to the configured gateway. Throws `SmsUnavailableError`
 * when nothing is configured or the gateway rejects the send — callers must
 * treat that as a failed verification round-trip, never as success.
 *
 * Logs only non-sensitive categories: never the phone number, message body
 * (it contains the code), or the gateway response body.
 */
export async function sendSms(message: SmsMessage, env: SmsEnv = process.env): Promise<void> {
  if (!isSmsProviderConfigured(env)) {
    console.warn("[sms] Send rejected: provider not configured");
    throw new SmsUnavailableError("not-configured");
  }

  const url = env.SMS_WEBHOOK_URL!;
  if (!url.startsWith("https://") && !url.startsWith("http://localhost")) {
    console.error("[sms] Send rejected: webhook URL must be HTTPS");
    throw new SmsUnavailableError("not-configured");
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: message.to,
        message: message.message,
        ...(env.SMS_SENDER_ID ? { senderId: env.SMS_SENDER_ID } : {}),
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!response.ok) {
      // Status only — the body may echo the number/message.
      console.error(`[sms] Gateway rejected send: HTTP ${response.status}`);
      throw new SmsUnavailableError("delivery-failed");
    }
  } catch (error) {
    if (error instanceof SmsUnavailableError) throw error;
    console.error("[sms] Gateway unreachable (network/timeout)");
    throw new SmsUnavailableError("delivery-failed");
  }
}
