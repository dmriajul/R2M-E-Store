import { NextResponse, type NextRequest } from "next/server";
import { requireActionRole } from "@/lib/auth";
import { getTrafficSources } from "@/lib/ga4-traffic";
import { rolesForPermission } from "@/lib/rbac";
import type { ApiResponse, BreakdownRow } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, must-revalidate" };

/** GA4 sessions by source / medium; `data: null` means GA4 isn't connected. */
export async function GET(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<BreakdownRow[]>>> {
  const gate = await requireActionRole(rolesForPermission("analytics:read"));
  if (!gate.ok) {
    return NextResponse.json(
      { data: null, error: gate.message, success: false },
      { status: gate.reason === "unauthenticated" ? 401 : 403, headers },
    );
  }

  const range = request.nextUrl.searchParams.get("range") === "30d" ? "30d" : "7d";
  return NextResponse.json(
    { data: await getTrafficSources(range), error: null, success: true },
    { headers },
  );
}
