import "server-only";
import {
  SYSTEM_ALERTS,
  isSystemAlertCode,
  type SystemAlertSeverity,
} from "@/lib/alert";
import { getPrisma, getPrismaErrorCode, type PrismaDelegate } from "@/lib/prisma";
import { isCloudinaryConfigured, isDatabaseConfigured } from "@/lib/integrations";
import { assertPaymentEvidenceAuthorizationConfigured } from "@/lib/payment-evidence-authorization";
import { paymentEvidenceUsesCloudinary } from "@/lib/payment-evidence-server";

/**
 * Read/resolve side of System Health & Alerts (`SystemAlert`), used only by the
 * SUPER_ADMIN console (`app/admin/alerts/*` and the dashboard summary).
 *
 * Every function degrades instead of throwing: a missing `DATABASE_URL`, a
 * Prisma client generated before the model existed, or a table that has not
 * been created yet (P2021) are reported as a `storage` state the UI explains.
 * Rows are re-projected field by field and the operator copy always comes from
 * the code registry in `lib/alert.ts`, never from the stored text.
 */

export type SystemAlertStorage = "ok" | "unconfigured" | "not_initialised" | "unavailable";

export interface SystemAlertView {
  id: string;
  module: string;
  code: string;
  severity: SystemAlertSeverity;
  message: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastCorrelationId: string | null;
  resolved: boolean;
  resolvedAt: string | null;
  resolvedById: string | null;
}

export interface SystemAlertCounts {
  CRITICAL: number;
  WARNING: number;
  INFO: number;
}

const SELECT = {
  id: true,
  module: true,
  code: true,
  severity: true,
  message: true,
  count: true,
  firstSeenAt: true,
  lastSeenAt: true,
  lastCorrelationId: true,
  resolved: true,
  resolvedAt: true,
  resolvedById: true,
} as const;

/** Bounded by the registry (one row per code); the cap is defence in depth. */
const LIST_LIMIT = 100;
const SEVERITIES: readonly SystemAlertSeverity[] = ["CRITICAL", "WARNING", "INFO"];
const SEVERITY_RANK: Record<SystemAlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };

type Access =
  | { storage: "ok"; delegate: PrismaDelegate }
  | { storage: Exclude<SystemAlertStorage, "ok"> };

async function access(): Promise<Access> {
  if (!isDatabaseConfigured()) return { storage: "unconfigured" };
  try {
    const db = await getPrisma();
    if (!db) return { storage: "unconfigured" };
    const delegate = db.systemAlert;
    // Generated client predates the model (run `prisma generate`).
    if (!delegate) return { storage: "not_initialised" };
    return { storage: "ok", delegate };
  } catch {
    return { storage: "unavailable" };
  }
}

function storageForError(error: unknown): Exclude<SystemAlertStorage, "ok"> {
  return getPrismaErrorCode(error) === "P2021" ? "not_initialised" : "unavailable";
}

function iso(value: unknown): string | null {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function toView(raw: unknown): SystemAlertView | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const firstSeenAt = iso(row.firstSeenAt);
  const lastSeenAt = iso(row.lastSeenAt);
  if (typeof row.id !== "string" || typeof row.code !== "string" || !firstSeenAt || !lastSeenAt) return null;
  const known = isSystemAlertCode(row.code) ? SYSTEM_ALERTS[row.code] : null;
  const severity = SEVERITIES.includes(row.severity as SystemAlertSeverity)
    ? (row.severity as SystemAlertSeverity)
    : "WARNING";
  return {
    id: row.id,
    module: known?.module ?? (typeof row.module === "string" ? row.module : "unknown"),
    code: row.code,
    severity: known?.severity ?? severity,
    // Registry copy only; a retired code gets a fixed placeholder.
    message: known?.message ?? "Retired alert code — no longer raised by this build.",
    count: typeof row.count === "number" && Number.isFinite(row.count) ? row.count : 0,
    firstSeenAt,
    lastSeenAt,
    lastCorrelationId: typeof row.lastCorrelationId === "string" ? row.lastCorrelationId : null,
    resolved: row.resolved === true,
    resolvedAt: iso(row.resolvedAt),
    resolvedById: typeof row.resolvedById === "string" ? row.resolvedById : null,
  };
}

/** Open alerts first (by severity, then most recent), then resolved ones. */
export async function listSystemAlerts(): Promise<{ storage: SystemAlertStorage; alerts: SystemAlertView[] }> {
  const db = await access();
  if (db.storage !== "ok") return { storage: db.storage, alerts: [] };
  try {
    const rows = await db.delegate.findMany({
      select: SELECT,
      orderBy: [{ resolved: "asc" }, { lastSeenAt: "desc" }],
      take: LIST_LIMIT,
    });
    const alerts = rows.map(toView).filter((row): row is SystemAlertView => row !== null);
    alerts.sort((a, b) =>
      Number(a.resolved) - Number(b.resolved) ||
      (a.resolved ? 0 : SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) ||
      b.lastSeenAt.localeCompare(a.lastSeenAt));
    return { storage: "ok", alerts };
  } catch (error) {
    return { storage: storageForError(error), alerts: [] };
  }
}

/** Unresolved alert counts per severity — one small indexed query. */
export async function getUnresolvedSystemAlertCounts(): Promise<{ storage: SystemAlertStorage; counts: SystemAlertCounts }> {
  const counts: SystemAlertCounts = { CRITICAL: 0, WARNING: 0, INFO: 0 };
  const db = await access();
  if (db.storage !== "ok") return { storage: db.storage, counts };
  try {
    const rows = await db.delegate.findMany({
      where: { resolved: false },
      select: { severity: true },
      take: LIST_LIMIT,
    });
    for (const row of rows) {
      const severity = (row as { severity?: unknown }).severity;
      if (SEVERITIES.includes(severity as SystemAlertSeverity)) counts[severity as SystemAlertSeverity] += 1;
    }
    return { storage: "ok", counts };
  } catch (error) {
    return { storage: storageForError(error), counts };
  }
}

export type ResolveOutcome = "resolved" | "recurred" | "already_resolved" | "not_found" | Exclude<SystemAlertStorage, "ok">;

/**
 * Resolves exactly the occurrence the operator looked at.
 *
 * The update is conditional on the row still being open **and** still having
 * the `count` and `lastSeenAt` the console displayed. Any recurrence after the
 * page rendered increments `count` atomically, so the condition no longer
 * matches and the newer occurrence stays open (`"recurred"`) — independent of
 * clock skew between server instances.
 */
export async function resolveSystemAlert(input: {
  id: string;
  count: number;
  lastSeenAt: string;
  resolvedById: string;
}): Promise<ResolveOutcome> {
  const db = await access();
  if (db.storage !== "ok") return db.storage;
  const shownLastSeenAt = new Date(input.lastSeenAt);
  if (Number.isNaN(shownLastSeenAt.getTime())) return "not_found";
  try {
    const { count } = await db.delegate.updateMany({
      where: { id: input.id, resolved: false, count: input.count, lastSeenAt: shownLastSeenAt },
      data: { resolved: true, resolvedAt: new Date(), resolvedById: input.resolvedById },
    });
    if (count > 0) return "resolved";

    const current = await db.delegate.findUnique({
      where: { id: input.id },
      select: { resolved: true },
    });
    if (!current) return "not_found";
    return (current as { resolved?: unknown }).resolved === true ? "already_resolved" : "recurred";
  } catch (error) {
    return storageForError(error);
  }
}

/* -------------------------------------------------------------------------- */
/*  Configuration checks                                                      */
/* -------------------------------------------------------------------------- */

export interface SystemConfigCheck {
  key: string;
  label: string;
  ok: boolean;
  /** Fixed copy; never includes a value from the environment. */
  detail: string;
}

/**
 * Presence/shape checks of server configuration, evaluated in-process from
 * environment variables only — no network request, no secret value returned.
 */
export function getSystemConfigChecks(): SystemConfigCheck[] {
  const authSecret = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || "";
  const cloudinary = isCloudinaryConfigured();

  let paymentEvidence = false;
  try {
    assertPaymentEvidenceAuthorizationConfigured();
    // Without Cloudinary, evidence goes to local disk — unusable on Vercel's
    // read-only filesystem, fine for self-hosted/dev servers.
    paymentEvidence = paymentEvidenceUsesCloudinary() || process.env.VERCEL !== "1";
  } catch {
    paymentEvidence = false;
  }

  return [
    {
      key: "database",
      label: "Database",
      ok: isDatabaseConfigured(),
      detail: isDatabaseConfigured() ? "DATABASE_URL is set." : "DATABASE_URL is missing.",
    },
    {
      key: "auth",
      label: "Auth secret",
      ok: authSecret.length >= 32,
      detail: authSecret.length >= 32 ? "AUTH_SECRET is set." : "AUTH_SECRET is missing or shorter than 32 characters.",
    },
    {
      key: "cloudinary",
      label: "Cloudinary",
      ok: cloudinary,
      detail: cloudinary ? "Cloudinary credentials are set." : "Cloudinary credentials are incomplete; uploads fall back to local disk.",
    },
    {
      key: "payment-evidence",
      label: "Payment evidence",
      ok: paymentEvidence,
      detail: paymentEvidence
        ? "Private payment evidence storage and authorization are configured."
        : "Private payment evidence storage or authorization is not usable — screenshot uploads will fail.",
    },
  ];
}
