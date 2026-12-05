import { NextResponse, type NextRequest } from "next/server";
import { requireActionRole } from "@/lib/auth";
import { rolesForPermission } from "@/lib/rbac";
import { requireDatabase } from "@/lib/prisma";
import { PRIVATE_EVIDENCE_HEADERS, parsePaymentEvidenceReference } from "@/lib/payment-evidence";
import { PaymentEvidenceError, readLocalPaymentEvidence, readCloudinaryPaymentEvidence } from "@/lib/payment-evidence-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** No URL/file query input. The persisted order is the sole evidence selector. */
export async function GET(_request: NextRequest, context: { params: Promise<{ orderNumber: string }> }) {
  const headers = PRIVATE_EVIDENCE_HEADERS;
  const gate = await requireActionRole(rolesForPermission("orders:read"));
  if (!gate.ok) return new NextResponse("Not authorized", { status: gate.reason === "unauthenticated" ? 401 : 403, headers });
  const { orderNumber } = await context.params;
  if (!/^LL-\d{4}-\d{5}$/.test(orderNumber)) return new NextResponse("Not found", { status: 404, headers });
  try {
    const row = await requireDatabase(async (db) => await db.order.findUnique({ where: { orderNumber }, select: { paymentRef: true, paymentMethod: true } })) as { paymentRef: string | null; paymentMethod: string } | null;
    if (!row || !["BKASH", "NAGAD", "ROCKET"].includes(row.paymentMethod)) return new NextResponse("Not found", { status: 404, headers });
    const ref = parsePaymentEvidenceReference(row.paymentRef);
    if (!ref) return new NextResponse("Not found", { status: 404, headers });
    const result = ref.kind === "local" ? await readLocalPaymentEvidence(ref.filename) : await readCloudinaryPaymentEvidence(ref);
    return new NextResponse(new Uint8Array(result.bytes), { headers: { ...headers, "Content-Type": result.contentType, "Content-Length": String(result.bytes.byteLength), "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; sandbox" } });
  } catch (error) {
    return new NextResponse("Payment evidence unavailable", { status: error instanceof PaymentEvidenceError ? error.status : 503, headers });
  }
}
