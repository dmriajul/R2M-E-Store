import "server-only";

import { getPrismaErrorCode, isDatabaseConfigured, requireDatabase } from "@/lib/prisma";

export type DatabaseHealthStatus = "connected" | "degraded" | "unconfigured" | "unavailable";

export interface DatabaseHealthResult {
  status: DatabaseHealthStatus;
  checkedAt: string;
  latencyMs: number | null;
  errorCode: string | null;
  detail: string;
}

const CACHE_MS = 30_000;
const TIMEOUT_MS = 3_000;
let cached: { expiresAt: number; result: DatabaseHealthResult } | null = null;
let inFlight: { result: Promise<DatabaseHealthResult>; task: Promise<DatabaseHealthResult> } | null = null;

function classify(error: unknown): Pick<DatabaseHealthResult, "status" | "errorCode" | "detail"> {
  const code = getPrismaErrorCode(error);
  if (code === "P2021" || code === "P2022") {
    return { status: "degraded", errorCode: code, detail: "Database is reachable, but the required Order schema columns are missing. Verify the deployed Prisma schema and database migrations." };
  }
  if (code === "P2024") {
    return { status: "unavailable", errorCode: code, detail: "Database connection pool timed out. Check concurrent connections and pool configuration." };
  }
  if (code === "P1001" || code === "P1002" || code === "P1017") {
    return { status: "unavailable", errorCode: code, detail: "Database host is unreachable or the connection was interrupted. Check network and database availability." };
  }
  if (code === "P1000" || code === "P1010") {
    return { status: "unavailable", errorCode: code, detail: "Database authentication or permission failed. Verify the database role and credentials." };
  }
  if (code) {
    return { status: "unavailable", errorCode: code, detail: "Database query failed. Review the matching server-side Prisma diagnostic." };
  }
  return { status: "unavailable", errorCode: null, detail: "Database probe failed or timed out. Review server-side Prisma diagnostics." };
}

async function probe(): Promise<DatabaseHealthResult> {
  if (!isDatabaseConfigured()) {
    return {
      status: "unconfigured",
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      errorCode: null,
      detail: "DATABASE_URL is not configured for this deployment.",
    };
  }
  const startedAt = Date.now();
  try {
    await requireDatabase(async (db) => {
      // Include the payment columns already implicated by the production P2022 diagnostic.
      // A generic User probe would report green while this known schema drift remains.
      await db.order.findFirst({ select: { id: true, paymentTransactionId: true, paymentSenderNumber: true } });
    });
    return {
      status: "connected",
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      errorCode: null,
      detail: "A live database query succeeded.",
    };
  } catch (error) {
    const failure = classify(error);
    return {
      ...failure,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    };
  }
}

/**
 * A low-cost live DB probe for the admin System Health view.
 * Results are cached for 30 seconds, concurrent requests share one probe,
 * and callers receive a timeout result after 3 seconds. The underlying query
 * remains single-flight until it settles, preventing repeated probes during
 * a stalled connection. No raw error, SQL, or connection detail is returned.
 */
export async function getDatabaseHealth(): Promise<DatabaseHealthResult> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.result;
  if (inFlight) return inFlight.result;

  const task = probe();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<DatabaseHealthResult>((resolve) => {
    timer = setTimeout(() => resolve({
      status: "unavailable",
      checkedAt: new Date().toISOString(),
      latencyMs: null,
      errorCode: null,
      detail: "Database probe exceeded the 3-second health-check limit.",
    }), TIMEOUT_MS);
  });
  const result = Promise.race([task, timeout]).then((value) => {
    cached = { expiresAt: Date.now() + CACHE_MS, result: value };
    return value;
  }).finally(() => clearTimeout(timer));

  inFlight = { result, task };
  void task.finally(() => {
    if (inFlight?.task === task) inFlight = null;
  }).catch(() => {
    if (inFlight?.task === task) inFlight = null;
  });

  return result;
}
