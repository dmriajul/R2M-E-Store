import "server-only";
import { randomBytes } from "node:crypto";
import { deferAfter } from "@/lib/defer";
import type { PrismaDelegate } from "@/lib/prisma";

/**
 * System Health & Alerts — the single, fail-safe entry point for raising an
 * operational alert from a server boundary.
 *
 * ## Contract
 * - {@link raiseSystemAlert} **never throws and never awaits anything** in the
 *   caller's path. It cannot change a status code, a response body, a
 *   transaction or a redirect. Call it next to the existing `console.*`
 *   diagnostic, outside any business transaction.
 * - It accepts only a **fixed code** from {@link SYSTEM_ALERTS} and an optional
 *   server-generated correlation id. There is deliberately no way to pass an
 *   error, a message, a request, an id or any customer/payment/provider data.
 * - Delivery is two-layered, so a detached promise is never the only signal:
 *   1. a sanitized structured log line is written **synchronously**
 *      (`event: "system_alert"`) — always visible in Vercel Runtime Logs;
 *   2. the occurrence is persisted to `SystemAlert` **after the response** via
 *      {@link deferAfter} (Next.js `after()`), with a short timeout. If that
 *      fails for any reason a sanitized `system_alert_unpersisted` line names
 *      the reason category — never the raw error.
 * - Every occurrence owns exactly one deferred write: a single database-atomic
 *   upsert on the unique `fingerprint`
 *   (`INSERT … ON CONFLICT DO UPDATE SET count = count + 1`). Counting therefore
 *   lives entirely in PostgreSQL — concurrent requests and serverless instances
 *   cannot lose or double-count increments, no request depends on another
 *   request's deferred task, and there is no per-instance in-memory batch to
 *   lose on failure or instance recycling. A write that fails or times out
 *   loses only its own occurrence (and is reported as unpersisted). Identical
 *   failures never create duplicate rows; a recurrence of a resolved alert
 *   re-opens it.
 * - **Log-only** codes (`persist: false`): database outages (writing "the
 *   database is down" into that database cannot succeed) and expected
 *   per-record conditions such as a missing legacy local payment screenshot.
 *
 * Never import this module from `middleware.ts`, `lib/auth.config.ts` or any
 * Edge/client code. It loads Prisma lazily and only inside the deferred task.
 */

/* -------------------------------------------------------------------------- */
/*  Registry                                                                  */
/* -------------------------------------------------------------------------- */

export type SystemAlertSeverity = "INFO" | "WARNING" | "CRITICAL";

export interface SystemAlertDefinition {
  /** Lowercase area, e.g. `checkout`. Part of the fingerprint. */
  readonly module: string;
  readonly severity: SystemAlertSeverity;
  /** Fixed operator copy. Never interpolated with runtime data. */
  readonly message: string;
  /** `false` = sanitized log line only (database-outage class). */
  readonly persist: boolean;
}

/**
 * Every alert the application can raise. Codes are stable identifiers: the
 * database fingerprint is `"<module>.<code>"`, so renaming a code starts a new
 * row. Keep messages free of runtime values.
 */
export const SYSTEM_ALERTS = {
  CHECKOUT_RETRY_EXHAUSTED: {
    module: "checkout",
    severity: "WARNING",
    message: "Checkout could not commit a wallet-payment order after every transaction retry (heavy contention or database pressure). The customer was asked to try again.",
    persist: true,
  },
  CHECKOUT_ORDER_PERSISTENCE_FAILED: {
    module: "checkout",
    severity: "CRITICAL",
    message: "An order could not be saved and the customer saw \"Could not save your order\". Check database health and recent deployments.",
    persist: true,
  },
  CHECKOUT_SERVICE_FAILED: {
    module: "checkout",
    severity: "CRITICAL",
    message: "Checkout failed unexpectedly before an order could be placed and the customer saw \"Order service is temporarily unavailable\".",
    persist: true,
  },
  DATABASE_UNAVAILABLE: {
    module: "database",
    severity: "CRITICAL",
    message: "The database was unreachable while serving a request. Check database status, connection limits and DATABASE_URL.",
    persist: false,
  },
  PAYMENT_EVIDENCE_CONFIG_INVALID: {
    module: "payments",
    severity: "CRITICAL",
    message: "Private payment evidence storage or authorization is misconfigured, so customers cannot upload wallet-payment screenshots. Check the Cloudinary and payment-evidence environment variables.",
    persist: true,
  },
  PAYMENT_EVIDENCE_UPLOAD_FAILED: {
    module: "payments",
    severity: "WARNING",
    message: "A private payment screenshot could not be uploaded to Cloudinary. The customer was asked to try again; an unclaimed asset may remain.",
    persist: true,
  },
  PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE: {
    module: "payments",
    severity: "CRITICAL",
    message: "Payment evidence storage was unavailable while saving or reading a payment screenshot.",
    persist: true,
  },
  PAYMENT_EVIDENCE_LOCAL_FILE_MISSING: {
    module: "payments",
    severity: "INFO",
    message: "An order's local payment screenshot is not on this server's disk (typically legacy evidence from before private Cloudinary storage, or an ephemeral disk). The admin viewer showed it as unavailable.",
    persist: false,
  },
  PAYMENT_EVIDENCE_AUTHORIZATION_FAILED: {
    module: "payments",
    severity: "CRITICAL",
    message: "A payment screenshot was stored but its upload authorization could not be issued. Check the payment-evidence signing configuration.",
    persist: true,
  },
  MEDIA_UPLOAD_FAILED: {
    module: "media",
    severity: "WARNING",
    message: "A console image upload failed on the server or at Cloudinary.",
    persist: true,
  },
  MEDIA_PROVIDER_AUTH_FAILED: {
    module: "media",
    severity: "CRITICAL",
    message: "Cloudinary rejected the API credentials during a console image upload. Check CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.",
    persist: true,
  },
  UPLOAD_PROVIDER_FAILED: {
    module: "uploads",
    severity: "WARNING",
    message: "A storefront upload to Cloudinary failed and the customer was asked to try again.",
    persist: true,
  },
} as const satisfies Record<string, SystemAlertDefinition>;

export type SystemAlertCode = keyof typeof SYSTEM_ALERTS;

export function isSystemAlertCode(value: unknown): value is SystemAlertCode {
  return typeof value === "string" && Object.hasOwn(SYSTEM_ALERTS, value);
}

export function systemAlertFingerprint(code: SystemAlertCode): string {
  return `${SYSTEM_ALERTS[code].module}.${code}`;
}

/* -------------------------------------------------------------------------- */
/*  Sanitization                                                              */
/* -------------------------------------------------------------------------- */

const CORRELATION_ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/**
 * Accepts only a server-generated 32-hex or canonical UUID id; anything else
 * (headers, user input, order numbers, TrxIDs, URLs…) is replaced with a fresh
 * random id so no caller can smuggle data into logs or the database.
 */
export function sanitizeCorrelationId(value: unknown): string {
  return typeof value === "string" && CORRELATION_ID.test(value)
    ? value.toLowerCase()
    : randomBytes(16).toString("hex");
}

/**
 * True when `error` is the app's `DatabaseUnavailableError` caused by a
 * connectivity/initialisation failure (not schema drift such as P2021/P2022,
 * where the database is reachable and an alert *can* be stored). Reads only the
 * error name and Prisma error code — never a message.
 */
export function isDatabaseOutage(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ((error as { name?: unknown }).name !== "DatabaseUnavailableError") return false;
  const code = prismaErrorCode(error);
  return code !== "P2021" && code !== "P2022";
}

function prismaErrorCode(error: unknown): string | null {
  let current: unknown = error;
  const seen = new Set<unknown>();
  for (let depth = 0; current && typeof current === "object" && !seen.has(current) && depth < 8; depth += 1) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^P\d{4}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Raise                                                                     */
/* -------------------------------------------------------------------------- */

export type UnpersistedReason =
  | "unconfigured"
  | "client_unavailable"
  | "table_missing"
  | "timeout"
  | "write_failed"
  | "scheduling_failed";

/** Max time a deferred write may hold the function open after the response. */
export const SYSTEM_ALERT_WRITE_TIMEOUT_MS = 2_500;
/**
 * After a P2021 (table not created yet), skip writes on this instance briefly
 * instead of failing once per occurrence. Short, so alerts start persisting
 * within a minute of the SQL change being applied.
 */
const TABLE_MISSING_BACKOFF_MS = 60_000;
/** One unpersisted diagnostic per reason per window per instance. */
const UNPERSISTED_LOG_INTERVAL_MS = 60_000;

const lastUnpersistedLog = new Map<UnpersistedReason, number>();
let tableMissingUntil = 0;

/**
 * Records one occurrence of `code`. Synchronous, never throws, never blocks.
 *
 * @param correlationId Optional server-generated id (32-hex or UUID) of the
 *   failing attempt, so the operator can find the matching log lines.
 */
export function raiseSystemAlert(
  code: SystemAlertCode,
  options: { correlationId?: string } = {},
): void {
  try {
    if (!isSystemAlertCode(code)) return;
    const definition: SystemAlertDefinition = SYSTEM_ALERTS[code];
    const correlationId = sanitizeCorrelationId(options?.correlationId);
    const line = {
      event: "system_alert",
      module: definition.module,
      code,
      severity: definition.severity,
      correlationId,
    };
    if (definition.severity === "CRITICAL") console.error("[system-alert]", line);
    else console.warn("[system-alert]", line);

    if (!definition.persist) return;
    schedulePersist(code, correlationId);
  } catch {
    /* Alerting must never affect the business flow. */
  }
}

/** Schedules this occurrence's own post-response write. Never throws. */
function schedulePersist(code: SystemAlertCode, correlationId: string): void {
  try {
    deferAfter(() => persistAndReport(code, correlationId));
  } catch {
    // Could not schedule at all: the sanitized log line above still stands.
    reportUnpersisted(code, "scheduling_failed");
  }
}

/** The deferred task: one atomic increment, or one sanitized reason line. Never rejects. */
async function persistAndReport(code: SystemAlertCode, correlationId: string): Promise<void> {
  try {
    const failure = await persistOccurrence(code, correlationId);
    if (failure) reportUnpersisted(code, failure);
  } catch {
    reportUnpersisted(code, "write_failed");
  }
}

/** Returns `null` on success, otherwise a fixed reason category. Never throws. */
async function persistOccurrence(
  code: SystemAlertCode,
  correlationId: string,
): Promise<UnpersistedReason | null> {
  if (Date.now() < tableMissingUntil) return "table_missing";
  if (!process.env.DATABASE_URL?.trim()) return "unconfigured";

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<UnpersistedReason>((resolve) => {
    timer = setTimeout(() => resolve("timeout"), SYSTEM_ALERT_WRITE_TIMEOUT_MS);
    (timer as { unref?: () => void }).unref?.();
  });
  try {
    return await Promise.race([write(code, correlationId), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function write(
  code: SystemAlertCode,
  correlationId: string,
): Promise<UnpersistedReason | null> {
  let delegate: PrismaDelegate | undefined;
  try {
    // Lazy: keeps Prisma out of every importer's module graph and lets a
    // missing/unbuildable client degrade to a log line.
    const prismaModule: { getPrisma?: unknown } = await import("@/lib/prisma");
    const getPrisma = prismaModule.getPrisma as (() => Promise<{ systemAlert?: PrismaDelegate } | null>) | undefined;
    const db = typeof getPrisma === "function" ? await getPrisma() : null;
    if (!db) return "unconfigured";
    delegate = db.systemAlert;
  } catch {
    return "client_unavailable";
  }
  // A generated client from before the SystemAlert model has no delegate.
  if (!delegate || typeof delegate.upsert !== "function") return "client_unavailable";

  const definition = SYSTEM_ALERTS[code];
  const fingerprint = systemAlertFingerprint(code);
  const now = new Date();
  const recurrence = {
    // Atomic in the database: `count = count + 1`, never read-modify-write.
    count: { increment: 1 },
    lastSeenAt: now,
    lastCorrelationId: correlationId,
    severity: definition.severity,
    message: definition.message,
    // A recurrence re-opens a resolved alert (same row, history preserved).
    resolved: false,
    resolvedAt: null,
    resolvedById: null,
  };

  try {
    await delegate.upsert({
      where: { fingerprint },
      create: {
        fingerprint,
        module: definition.module,
        code,
        severity: definition.severity,
        message: definition.message,
        count: 1,
        firstSeenAt: now,
        lastSeenAt: now,
        lastCorrelationId: correlationId,
      },
      update: recurrence,
      select: { id: true },
    });
    return null;
  } catch (error) {
    const prismaCode = prismaErrorCode(error);
    if (prismaCode === "P2021") {
      tableMissingUntil = Date.now() + TABLE_MISSING_BACKOFF_MS;
      return "table_missing";
    }
    if (prismaCode !== "P2002") return "write_failed";
  }

  // P2002: a concurrent first insert won the race (non-native upsert path).
  // The row now exists, so a single atomic increment completes the dedup.
  try {
    const { count } = await delegate.updateMany({ where: { fingerprint }, data: recurrence });
    return count > 0 ? null : "write_failed";
  } catch {
    return "write_failed";
  }
}

function reportUnpersisted(code: SystemAlertCode, reason: UnpersistedReason): void {
  try {
    const now = Date.now();
    if (now - (lastUnpersistedLog.get(reason) ?? -Infinity) < UNPERSISTED_LOG_INTERVAL_MS) return;
    lastUnpersistedLog.set(reason, now);
    console.warn("[system-alert] Alert not persisted", {
      event: "system_alert_unpersisted",
      code,
      reason,
    });
  } catch {
    /* never throw */
  }
}

/** Test-only: clears the per-instance table-missing backoff and log throttles. */
export function resetSystemAlertStateForTests(): void {
  lastUnpersistedLog.clear();
  tableMissingUntil = 0;
}
