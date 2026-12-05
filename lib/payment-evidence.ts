import { parseCloudinaryUrl } from "@/lib/images";

/** Storage references are NOT browser delivery URLs. No environment policy lives here. */
export const PAYMENT_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "avif", "gif"]);
export const PRIVATE_EVIDENCE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "Pragma": "no-cache",
  "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export type PaymentEvidenceReference =
  | { kind: "local"; filename: string }
  | { kind: "cloudinary"; cloudName: string; publicId: string; format: string; deliveryType: "upload" | "authenticated" };

export function parsePaymentEvidenceReference(raw: unknown): PaymentEvidenceReference | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.includes("..") || /%(?:2e|2f|5c|00|25)/i.test(value)) return null;
  const local = /^\/uploads\/(?:mukra\/)?payments\/([A-Za-z0-9._-]+\.(?:jpe?g|png|webp))$/i.exec(value);
  if (local?.[1]) return { kind: "local", filename: local[1] };

  // Opaque, non-deliverable reference returned for new authenticated uploads.
  const privateRef = /^cloudinary:authenticated:([a-z0-9_-]+)\/(mukra\/payments\/[A-Za-z0-9_-]+)\.([a-z0-9]+)$/.exec(value);
  if (privateRef) {
    const [, cloudName, publicId, format] = privateRef;
    if (cloudName && publicId && format && PAYMENT_IMAGE_EXTENSIONS.has(format)) {
      return { kind: "cloudinary", cloudName, publicId, format, deliveryType: "authenticated" };
    }
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com" || url.username || url.password || url.port || url.hash) return null;
    const parts = parseCloudinaryUrl(value);
    if (!parts || parts.resourceType !== "image" || !["upload", "authenticated"].includes(parts.deliveryType)) return null;
    if (!/^[a-z0-9_-]+$/.test(parts.cloudName) || !parts.extension || !PAYMENT_IMAGE_EXTENSIONS.has(parts.extension)) return null;
    if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(parts.publicId) || parts.publicId.split("/").some((part) => part === "." || part === "..")) return null;
    return { kind: "cloudinary", cloudName: parts.cloudName, publicId: parts.publicId, format: parts.extension, deliveryType: parts.deliveryType as "upload" | "authenticated" };
  } catch { return null; }
}

/** Browser checks envelope shape only; server verifies signature, uploader, purpose and expiry. */
export function isPaymentEvidenceAuthorization(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length <= 4096 &&
    /^payment-evidence:v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(raw);
}

export function normalizePaymentEvidenceSubmission(raw: unknown): string | null {
  return typeof raw === "string" && isPaymentEvidenceAuthorization(raw.trim()) ? raw.trim() : null;
}

/** Structural validation for LEGACY retrieval, never authorization for a new submission. */
export function normalizePaymentScreenshotUrl(raw: unknown, configuredCloudName?: string | null): string | null {
  const ref = parsePaymentEvidenceReference(raw);
  if (!ref || typeof raw !== "string") return null;
  if (ref.kind === "cloudinary" && configuredCloudName && ref.cloudName !== configuredCloudName.trim()) return null;
  return ref.kind === "local" ? `/uploads/mukra/payments/${ref.filename}` : raw.trim();
}

export function isApprovedPaymentScreenshotUrl(raw: unknown, configuredCloudName?: string | null): raw is string {
  return normalizePaymentScreenshotUrl(raw, configuredCloudName) !== null;
}

export function paymentEvidenceEndpoint(orderNumber: string): string {
  return `/api/admin/orders/${encodeURIComponent(orderNumber.replace(/^#/, ""))}/evidence`;
}

/** Never renders a storage URL, including when a legacy client cache contains one. */
export function adminPaymentEvidenceUrl(orderNumber: string, reference: unknown): string | null {
  const endpoint = paymentEvidenceEndpoint(orderNumber);
  return reference === endpoint || parsePaymentEvidenceReference(reference) ? endpoint : null;
}
