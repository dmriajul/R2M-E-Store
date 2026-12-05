import { createHmac } from "node:crypto";

/** Synthetic test-only receipt. Never used by application code or a real account. */
export const TEST_PAYMENT_EVIDENCE_SECRET = "isolated-payment-evidence-signing-secret-2026";
const receipts = new Map<string, string>();
export function paymentAuthorizationFixture(reference: string, uploaderId = "user-1"): string {
  const key = `${uploaderId}:${reference}`;
  const existing = receipts.get(key);
  if (existing) return existing;
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ purpose: "payment", uploaderId, reference, issuedAt,
    expiresAt: issuedAt + 7200, nonce: "0".repeat(32) })).toString("base64url");
  const mac = createHmac("sha256", TEST_PAYMENT_EVIDENCE_SECRET)
    .update("mukra:payment-evidence-upload:v1:" + payload).digest("base64url");
  const receipt = `payment-evidence:v1.${payload}.${mac}`;
  receipts.set(key, receipt);
  return receipt;
}
