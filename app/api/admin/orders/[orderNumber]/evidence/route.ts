import { NextResponse, type NextRequest } from "next/server";
import { requireActionRole } from "@/lib/auth";
import { isDatabaseOutage, raiseSystemAlert, type SystemAlertCode } from "@/lib/alert";
import { rolesForPermission } from "@/lib/rbac";
import { requireDatabase } from "@/lib/prisma";
import { PRIVATE_EVIDENCE_HEADERS, parsePaymentEvidenceReference } from "@/lib/payment-evidence";
import { PaymentEvidenceError, readLocalPaymentEvidence, readCloudinaryPaymentEvidence } from "@/lib/payment-evidence-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which system alert a 5xx evidence read maps to (the response is the same
 * either way). A local `/uploads/…` reference whose file is absent (`ENOENT`) —
 * legacy evidence from before private Cloudinary storage, or a file on an
 * ephemeral/replaced disk — is an expected per-record condition: log-only INFO,
 * never a CRITICAL outage. Any other local I/O error, every Cloudinary/config
 * failure, and all upload-side failures keep their CRITICAL alerts.
 */
function evidenceReadAlert(error: unknown, localEvidence: boolean): SystemAlertCode {
  if (isDatabaseOutage(error)) return "DATABASE_UNAVAILABLE";
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  if (localEvidence && code === "ENOENT") return "PAYMENT_EVIDENCE_LOCAL_FILE_MISSING";
  return "PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE";
}

/** No URL/file query input. The persisted order is the sole evidence selector. */
export async function GET(_request: NextRequest, context: { params: Promise<{ orderNumber: string }> }) {
  const headers = PRIVATE_EVIDENCE_HEADERS;
  const gate = await requireActionRole(rolesForPermission("orders:read"));
  if (!gate.ok) return new NextResponse("Not authorized", { status: gate.reason === "unauthenticated" ? 401 : 403, headers });
  const { orderNumber } = await context.params;
  if (!/^LL-\d{4}-\d{5}$/.test(orderNumber)) return new NextResponse("Not found", { status: 404, headers });
  let localEvidence = false;
  try {
    const row = await requireDatabase(async (db) => await db.order.findUnique({ where: { orderNumber }, select: { paymentRef: true, paymentMethod: true } })) as { paymentRef: string | null; paymentMethod: string } | null;
    if (!row || !["BKASH", "NAGAD", "ROCKET"].includes(row.paymentMethod)) return new NextResponse("Not found", { status: 404, headers });
    const ref = parsePaymentEvidenceReference(row.paymentRef);
    if (!ref) return new NextResponse("Not found", { status: 404, headers });
    localEvidence = ref.kind === "local";
    const result = ref.kind === "local" ? await readLocalPaymentEvidence(ref.filename) : await readCloudinaryPaymentEvidence(ref);
    return new NextResponse(new Uint8Array(result.bytes), { headers: { ...headers, "Content-Type": result.contentType, "Content-Length": String(result.bytes.byteLength), "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; sandbox" } });
  } catch (error) {
    const status = error instanceof PaymentEvidenceError ? error.status : 503;
    // 404 (missing/foreign evidence) is a normal answer; only 5xx is operational.
    if (status >= 500) raiseSystemAlert(evidenceReadAlert(error, localEvidence));
    return new NextResponse("Payment evidence unavailable", { status, headers });
  }
}
