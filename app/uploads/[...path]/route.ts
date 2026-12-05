import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { requireActionRole } from "@/lib/auth";
import { rolesForPermission } from "@/lib/rbac";
import { MIME_BY_EXTENSION, UPLOAD_ROOT, UPLOAD_BUCKETS } from "@/lib/uploads";
import { PRIVATE_EVIDENCE_HEADERS, parsePaymentEvidenceReference } from "@/lib/payment-evidence";
import { PaymentEvidenceError, readLocalPaymentEvidence } from "@/lib/payment-evidence-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public media stays public; BOTH payment namespaces always require order staff. */
export async function GET(_request: NextRequest, context: { params: Promise<{ path: string[] }> }): Promise<NextResponse> {
  const { path: segments } = await context.params;
  const privateHeaders = PRIVATE_EVIDENCE_HEADERS;
  if (!segments.length || segments.some((part) => !/^[A-Za-z0-9._-]+$/.test(part) || part === "." || part === "..")) {
    return new NextResponse("Not found", { status: 404, headers: privateHeaders });
  }
  const isPayment = segments[0] === "payments" || (segments[0] === "mukra" && segments[1] === "payments");
  if (isPayment) {
    const gate = await requireActionRole(rolesForPermission("orders:read"));
    if (!gate.ok) return new NextResponse("Not authorized", { status: gate.reason === "unauthenticated" ? 401 : 403, headers: privateHeaders });
    const ref = parsePaymentEvidenceReference(`/uploads/${segments.join("/")}`);
    if (!ref || ref.kind !== "local") return new NextResponse("Not found", { status: 404, headers: privateHeaders });
    try {
      const result = await readLocalPaymentEvidence(ref.filename);
      return new NextResponse(new Uint8Array(result.bytes), { headers: { ...privateHeaders, "Content-Type": result.contentType, "Content-Security-Policy": "default-src 'none'; sandbox" } });
    } catch (error) {
      return new NextResponse("Not found", { status: error instanceof PaymentEvidenceError ? error.status : 404, headers: privateHeaders });
    }
  }

  // Public assets must be flat members of known non-payment buckets. Never
  // allow a symlink in another bucket to bypass the payment authorization.
  if (segments.length !== 2 || !Object.values(UPLOAD_BUCKETS).some((bucket) => bucket !== "payments" && bucket === segments[0])) {
    return new NextResponse("Not found", { status: 404, headers: privateHeaders });
  }
  const extension = segments[1]?.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_BY_EXTENSION[extension];
  if (!contentType) return new NextResponse("Unsupported file type", { status: 415 });
  try {
    const root = await realpath(UPLOAD_ROOT);
    const bucket = path.join(root, segments[0]!);
    const filePath = path.join(bucket, segments[1]!);
    if (await realpath(bucket) !== bucket || await realpath(filePath) !== filePath) return new NextResponse("Not found", { status: 404 });
    const info = await stat(filePath);
    if (!info.isFile()) return new NextResponse("Not found", { status: 404 });
    return new NextResponse(new Uint8Array(await readFile(filePath)), { headers: {
      "Content-Type": contentType,
      "Content-Length": String(info.size),
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    } });
  } catch { return new NextResponse("Not found", { status: 404 }); }
}
