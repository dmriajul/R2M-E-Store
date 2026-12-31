export interface MailjetEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  trackClicks?: boolean;
  trackOpens?: boolean;
}

export class MailjetError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MailjetError";
  }
}

interface MailjetErrorFields {
  StatusCode?: unknown;
  ErrorCode?: unknown;
  ErrorMessage?: unknown;
  ErrorIdentifier?: unknown;
}

/** Mailjet reports errors for the whole request (bad keys, bad JSON) or per message (bad sender). */
interface MailjetResponseBody extends MailjetErrorFields {
  Messages?: Array<{ Status?: unknown; Errors?: MailjetErrorFields[] } | null>;
}

/**
 * Logs the exact HTTP status and Mailjet's own error codes and messages.
 * Mailjet can quote request values in a message, so `secrets` and link tokens are masked.
 */
function logRejection(httpStatus: number, body: MailjetResponseBody | null, secrets: string[]): void {
  const messages = Array.isArray(body?.Messages) ? body.Messages : [];
  const errors = [body, ...messages.flatMap((message) => message?.Errors ?? [])]
    .filter((error) => error?.ErrorCode || error?.ErrorMessage)
    .map((error) => ({
      status: error?.StatusCode,
      code: error?.ErrorCode,
      message: error?.ErrorMessage,
      id: error?.ErrorIdentifier,
    }));
  const details = secrets
    .filter(Boolean)
    .reduce((text, secret) => text.replaceAll(secret, "[redacted]"), JSON.stringify({ httpStatus, errors }))
    .replace(/[a-f0-9]{64}/gi, "[redacted]");
  console.error(`[mailjet] Email not accepted: ${details}`);
}

export async function sendMailjetEmail(email: MailjetEmail): Promise<void> {
  const apiKey = process.env.MAILJET_API_KEY;
  const secretKey = process.env.MAILJET_SECRET_KEY;
  const senderEmail = process.env.MAILJET_SENDER_EMAIL;

  if (!apiKey || !secretKey || !senderEmail) {
    throw new MailjetError(
      "Receipt email is not configured. Set MAILJET_API_KEY, MAILJET_SECRET_KEY, and MAILJET_SENDER_EMAIL.",
      503,
    );
  }

  const credentials = Buffer.from(`${apiKey}:${secretKey}`).toString("base64");
  let response: Response;
  try {
    response = await fetch("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        Messages: [
          {
            TrackClicks: email.trackClicks === false ? "disabled" : undefined,
            TrackOpens: email.trackOpens === false ? "disabled" : undefined,
            From: { Email: senderEmail, Name: "MUKRA" },
            To: [{ Email: email.to }],
            Subject: email.subject,
            TextPart: email.text,
            HTMLPart: email.html,
            ...(email.replyTo
              ? { ReplyTo: { Email: email.replyTo } }
              : {}),
          },
        ],
      }),
    });
  } catch (error) {
    // Name and network code only, for example TimeoutError or ENOTFOUND.
    const { name, cause } = error as Error & { cause?: { code?: string } };
    console.error(`[mailjet] No response from Mailjet (${cause?.code ?? name}).`);
    throw new MailjetError("Could not connect to the Mailjet email service.", 502);
  }

  const body = (await response.json().catch(() => null)) as MailjetResponseBody | null;
  // Mailjet may report a per-message error even in a successful HTTP response.
  const accepted =
    response.ok &&
    Array.isArray(body?.Messages) &&
    body.Messages.length > 0 &&
    body.Messages.every((message) => message?.Status === "success");
  if (accepted) return;

  logRejection(response.status, body, [credentials, apiKey, secretKey, email.to]);
  throw new MailjetError(
    response.ok ? "Mailjet did not confirm email acceptance." : "Mailjet rejected the email.",
    502,
  );
}
