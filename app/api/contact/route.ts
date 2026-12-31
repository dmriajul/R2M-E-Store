import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sendMailjetEmail, MailjetError } from "@/lib/mailjet";
import { LEGAL_CONTACT } from "@/lib/legal-content";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import {
  extractTurnstileToken,
  parseTurnstileRequestRecord,
  verifyTurnstileToken,
} from "@/lib/turnstile";

export const runtime = "nodejs";

const limiter = createRateLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

const CONTACT_TOPICS = [
  "Sizing Help",
  "Order Tracking",
  "Return / Exchange",
  "Product Question",
  "Other",
] as const;

/** Bangladesh mobile numbers start with 01 and are 11 digits, with optional +880 prefix. */
const BD_PHONE_RE = /^(?:\+?880)?(?:01[0-9]{9}|01[0-9]{2}\s?[0-9]{4}\s?[0-9]{4})$/;

const contactSchema = z.object({
  // Hidden honeypot: real users never fill it, bots do. Silently rejected.
  company: z.string().optional().default(""),
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  contact: z
    .string()
    .trim()
    .refine(
      (value) => z.string().email().safeParse(value).success || BD_PHONE_RE.test(value),
      "Enter a valid email or Bangladesh phone number.",
    ),
  orderNumber: z.string().trim().optional().default(""),
  topic: z.enum(CONTACT_TOPICS as unknown as [string, ...string[]]),
  message: z.string().trim().min(10, "Message must be at least 10 characters.").max(1500),
  "cf-turnstile-response": z.string().optional(),
});

function escapeHtml(value: string): string {
  return value.replace(/[&<>\"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character] ?? character;
  });
}

function buildContactEmail(data: z.infer<typeof contactSchema>) {
  const subject = `[MUKRA Contact] ${data.topic} - ${data.name}`;
  const orderLine = data.orderNumber
    ? `<p style="margin:8px 0;color:#4b5563"><strong>Order number:</strong> ${escapeHtml(data.orderNumber)}</p>`
    : "";
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f5f5;color:#111827;font-family:Arial,sans-serif">
    <main style="max-width:640px;margin:24px auto;padding:32px;background:#fff">
      <header style="border-bottom:1px solid #e5e7eb;padding-bottom:20px">
        <h1 style="margin:0;color:#111827;letter-spacing:.12em">MUKRA</h1>
        <p style="margin:8px 0 0;color:#6b7280">New contact message</p>
      </header>
      <section style="margin-top:24px">
        <p style="margin:0;color:#6b7280"><strong>Topic:</strong> ${escapeHtml(data.topic)}</p>
        <p style="margin:8px 0;color:#6b7280"><strong>Name:</strong> ${escapeHtml(data.name)}</p>
        <p style="margin:8px 0;color:#6b7280"><strong>Contact:</strong> ${escapeHtml(data.contact)}</p>
        ${orderLine}
      </section>
      <section style="margin-top:24px;padding-top:20px;border-top:1px solid #e5e7eb">
        <p style="margin:0;color:#6b7280">Message</p>
        <p style="margin:12px 0 0;line-height:1.6;white-space:pre-wrap">${escapeHtml(data.message)}</p>
      </section>
      <footer style="margin-top:32px;border-top:1px solid #e5e7eb;padding-top:16px;color:#6b7280;font-size:13px">
        Sent from the mukrashop.com contact form.
      </footer>
    </main>
  </body>
</html>`;
  const text = [
    `New contact message from MUKRA`,
    ``,
    `Topic: ${data.topic}`,
    `Name: ${data.name}`,
    `Contact: ${data.contact}`,
    data.orderNumber ? `Order number: ${data.orderNumber}` : "",
    ``,
    `Message:`,
    data.message,
  ]
    .filter((line) => line !== "")
    .join("\n");
  return { subject, html, text };
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  const rate = limiter.check(ip);
  if (!rate.ok) {
    return NextResponse.json(
      { success: false, error: "Too many messages. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const body = await parseTurnstileRequestRecord(request);
  if (!body) {
    return NextResponse.json(
      { success: false, error: "Invalid request. Please refresh and try again." },
      { status: 400 },
    );
  }

  const parsed = contactSchema.safeParse(body.record);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message ?? "Please check your details." },
      { status: 422 },
    );
  }

  // Honeypot: a filled hidden field means a bot, so reject silently without extra checks.
  if (parsed.data.company.trim() !== "") {
    return NextResponse.json({ success: true, data: null, error: null }, { status: 200 });
  }

  const captchaToken = extractTurnstileToken(body.record, request.headers);
  if (
    !(await verifyTurnstileToken(captchaToken, {
      action: "contact",
      remoteIp: ip,
      requestHeaders: request.headers,
    }))
  ) {
    return NextResponse.json(
      { success: false, error: "Security verification failed. Please try again." },
      { status: 400 },
    );
  }

  const { subject, html, text } = buildContactEmail(parsed.data);
  try {
    await sendMailjetEmail({
      to: LEGAL_CONTACT.email,
      subject,
      html,
      text,
      replyTo: z.string().email().safeParse(parsed.data.contact).success
        ? parsed.data.contact
        : undefined,
    });
  } catch (error) {
    const reason = error instanceof MailjetError ? error.message : "Email delivery failed.";
    console.error(`[contact] Email delivery failed (${reason}).`);
    return NextResponse.json(
      { success: false, error: "We could not send your message right now. Please email us directly or try again later." },
      { status: error instanceof MailjetError ? error.status : 502 },
    );
  }

  return NextResponse.json({
    success: true,
    data: null,
    error: null,
    message: "Thank you! We received your message and will reply within one working day.",
  });
}
