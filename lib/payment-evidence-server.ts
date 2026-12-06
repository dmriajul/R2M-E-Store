import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { UPLOAD_ROOT } from "@/lib/uploads";
import { normalizePaymentScreenshotUrl, parsePaymentEvidenceReference, type PaymentEvidenceReference } from "@/lib/payment-evidence";

export class PaymentEvidenceError extends Error {
  readonly status: number;
  constructor(message = "Payment evidence is unavailable", status = 503) {
    super(message);
    this.name = "PaymentEvidenceError";
    this.status = status;
  }
}

/** Authoritative server policy. A public name can agree, but can never override it. */
export function paymentCloudinaryPolicy(): { cloudName: string; apiKey: string; apiSecret: string } {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const publicName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !/^[a-z0-9_-]+$/.test(cloudName) || !apiKey || !apiSecret || (publicName !== undefined && publicName !== cloudName)) {
    throw new PaymentEvidenceError("Payment evidence storage configuration is unavailable");
  }
  return { cloudName, apiKey, apiSecret };
}

/** Local mode is explicit absence of Cloudinary config, never partial config. */
export function paymentEvidenceUsesCloudinary(): boolean {
  const keys = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME", "CLOUDINARY_URL"];
  if (!keys.some((key) => process.env[key] !== undefined)) return false;
  paymentCloudinaryPolicy();
  return true;
}

export function normalizeServerPaymentScreenshotUrl(raw: unknown): string | null {
  const ref = parsePaymentEvidenceReference(raw);
  if (!ref) return null;
  if (ref.kind === "cloudinary" && ref.cloudName !== paymentCloudinaryPolicy().cloudName) return null;
  return normalizePaymentScreenshotUrl(raw);
}

export const MAX_PAYMENT_EVIDENCE_BYTES = 5 * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif", gif: "image/gif" };

/** Reads only an existing flat payment image; never follows bucket/file symlinks. */
export async function readLocalPaymentEvidence(filename: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const ref = parsePaymentEvidenceReference(`/uploads/mukra/payments/${filename}`);
  if (!ref || ref.kind !== "local") throw new PaymentEvidenceError("Payment evidence not found", 404);
  const root = await realpath(UPLOAD_ROOT);
  const bucket = path.join(root, "payments");
  if (await realpath(bucket) !== bucket) throw new PaymentEvidenceError("Payment evidence not found", 404);
  const file = path.join(bucket, ref.filename);
  if (await realpath(file) !== file || path.dirname(file) !== bucket) throw new PaymentEvidenceError("Payment evidence not found", 404);
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_PAYMENT_EVIDENCE_BYTES) throw new PaymentEvidenceError("Payment evidence not found", 404);
    return { bytes: new Uint8Array(await handle.readFile()), contentType: CONTENT_TYPES[filename.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream" };
  } finally { await handle.close(); }
}

/** Fetch only an SDK-generated, expiring Cloudinary download URL. Never fetch a stored URL. */
export async function readCloudinaryPaymentEvidence(ref: Extract<PaymentEvidenceReference, { kind: "cloudinary" }>): Promise<{ bytes: Uint8Array; contentType: string }> {
  const policy = paymentCloudinaryPolicy();
  if (ref.cloudName !== policy.cloudName) throw new PaymentEvidenceError("Payment evidence not found", 404);
  const { cloudinary } = await import("@/lib/cloudinary");
  const options = {
    resource_type: "image" as const,
    type: ref.deliveryType,
    expires_at: Math.floor(Date.now() / 1000) + 60,
    attachment: false,
    cloud_name: policy.cloudName,
    api_key: policy.apiKey,
    api_secret: policy.apiSecret,
    secure: true,
  };
  const signed = cloudinary.utils.private_download_url(ref.publicId, ref.format, options);
  const url = new URL(signed);
  if (url.protocol !== "https:" || url.hostname !== "api.cloudinary.com" || url.port || url.username || url.password || url.pathname !== `/v1_1/${policy.cloudName}/image/download`) throw new PaymentEvidenceError();
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !response.body) throw new PaymentEvidenceError("Payment evidence not found", 404);
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!contentType || !Object.values(CONTENT_TYPES).includes(contentType)) { await response.body.cancel(); throw new PaymentEvidenceError(); }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAYMENT_EVIDENCE_BYTES) { await reader.cancel(); throw new PaymentEvidenceError(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { bytes, contentType };
}

/** Fixed, allowlisted diagnostics only: never log an SDK exception or asset ID. */
export function reportPaymentEvidenceUploadFailure(
  attemptId: string,
  stage: "upload" | "metadata" | "authorization",
  error?: unknown,
): void {
  const candidate = error && typeof error === "object" && "httpCode" in error ? error.httpCode : null;
  const status = typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate <= 599
    ? candidate : null;
  // Only explicit rejection statuses establish a rejection. 408/5xx, transport
  // errors and unknown outcomes may have stored an asset. Do not guess from text.
  const rejected = stage === "upload" && status !== null && [400, 401, 403, 404, 409, 413, 415, 422, 429].includes(status);
  console.warn("[payment-evidence] Remote upload failed; safe cleanup unavailable; an orphan may remain", {
    event: "payment_evidence_upload_failure",
    attemptId: /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(attemptId) ? attemptId : "unavailable",
    stage,
    outcome: rejected ? "provider_rejected" : stage === "authorization" ? "stored_unclaimed" : "ambiguous",
    ...(status !== null ? { status } : {}),
  });
}

/** New payment images use authenticated delivery; unrelated uploads are unchanged. */
export async function uploadPrivatePaymentEvidence(buffer: Buffer, attemptId = randomBytes(16).toString("hex")) {
  const policy = paymentCloudinaryPolicy();
  const { uploadBuffer } = await import("@/lib/cloudinary");
  const id = randomUUID();
  const result = await uploadBuffer(buffer, {
    folder: "mukra/payments",
    public_id: id,
    resource_type: "image",
    type: "authenticated",
    overwrite: false,
    cloud_name: policy.cloudName,
    api_key: policy.apiKey,
    api_secret: policy.apiSecret,
  }).catch((error: unknown) => {
    reportPaymentEvidenceUploadFailure(attemptId, "upload", error);
    throw new PaymentEvidenceError();
  });
  const reference = result && `cloudinary:authenticated:${policy.cloudName}/${result.public_id}.${result.format}`;
  if (!result || result.existing === true || result.overwritten === true || result.type !== "authenticated" || result.public_id !== `mukra/payments/${id}` || !parsePaymentEvidenceReference(reference)) {
    // Do NOT delete by either the returned ID or the requested UUID. An invalid
    // response (or overwrite:false collision) cannot prove we created that asset.
    // destroyImage is public-delivery/name based, not a safe rollback capability.
    reportPaymentEvidenceUploadFailure(attemptId, "metadata");
    throw new PaymentEvidenceError();
  }
  // Do not return result.secure_url, signatures, or SDK response metadata.
  return { url: String(reference), publicId: result.public_id, provider: "cloudinary" as const, bytes: result.bytes, format: result.format };
}
