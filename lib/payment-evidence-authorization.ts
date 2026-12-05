import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isPaymentEvidenceAuthorization, parsePaymentEvidenceReference } from "@/lib/payment-evidence";

const LIFETIME_SECONDS = 2 * 60 * 60;
const DOMAIN = "mukra:payment-evidence-upload:v1:";

export class PaymentEvidenceSubmissionError extends Error {
  readonly code = "INVALID_PAYMENT_EVIDENCE";
  constructor(message = "Payment screenshot authorization is invalid, expired, or already used. Upload the screenshot again.") {
    super(message);
    this.name = "PaymentEvidenceSubmissionError";
  }
}

function signingKey(): string {
  // Reuse the existing server auth secret; never use a public key or a default.
  const key = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (!key || key.length < 32) throw new Error("Payment evidence authorization is unavailable");
  return key;
}

export function assertPaymentEvidenceAuthorizationConfigured(): void {
  signingKey();
}

function signature(payload: string): Buffer {
  return createHmac("sha256", signingKey()).update(DOMAIN + payload).digest();
}

function isNewPaymentReference(reference: unknown): reference is string {
  const ref = parsePaymentEvidenceReference(reference);
  return typeof reference === "string" && Boolean(ref && (
    (ref.kind === "local" && reference === `/uploads/mukra/payments/${ref.filename}`) ||
    (ref.kind === "cloudinary" && ref.deliveryType === "authenticated" && reference.startsWith("cloudinary:authenticated:"))
  ));
}

/** Issued only AFTER a validated payment upload succeeds. This is not a delivery URL. */
export function authorizePaymentEvidenceUpload(reference: string, uploaderId: string): string {
  if (!isNewPaymentReference(reference) || !uploaderId || uploaderId.length > 256) throw new PaymentEvidenceSubmissionError();
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    purpose: "payment", uploaderId, reference, issuedAt,
    expiresAt: issuedAt + LIFETIME_SECONDS, nonce: randomBytes(16).toString("hex"),
  })).toString("base64url");
  return `payment-evidence:v1.${payload}.${signature(payload).toString("base64url")}`;
}

/** Legacy readers never call this. Checkout must never accept a bare storage reference. */
export function verifyPaymentEvidenceUpload(authorization: unknown, uploaderId: string | undefined): string {
  if (!isPaymentEvidenceAuthorization(authorization) || !uploaderId) throw new PaymentEvidenceSubmissionError();
  const [, payload, mac] = authorization.split(".");
  if (!payload || !mac) throw new PaymentEvidenceSubmissionError();
  const expected = signature(payload);
  const supplied = Buffer.from(mac, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new PaymentEvidenceSubmissionError();
  let claim: Record<string, unknown>;
  try { claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>; }
  catch { throw new PaymentEvidenceSubmissionError(); }
  const now = Math.floor(Date.now() / 1000);
  if (!claim || claim.purpose !== "payment" || claim.uploaderId !== uploaderId ||
      typeof claim.issuedAt !== "number" || !Number.isSafeInteger(claim.issuedAt) || claim.issuedAt > now ||
      typeof claim.expiresAt !== "number" || !Number.isSafeInteger(claim.expiresAt) || claim.expiresAt <= now ||
      claim.expiresAt - claim.issuedAt !== LIFETIME_SECONDS ||
      typeof claim.nonce !== "string" || !/^[a-f0-9]{32}$/.test(claim.nonce) || !isNewPaymentReference(claim.reference)) {
    throw new PaymentEvidenceSubmissionError();
  }
  return claim.reference;
}
