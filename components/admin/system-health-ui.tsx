import type { SystemAlertSeverity } from "@/lib/alert";
import type { SystemAlertStorage } from "@/lib/data/system-alerts";
import { cn } from "@/lib/utils";

/** Shared, server-renderable bits of the System Health console and summary. */

export const SEVERITY_STYLE: Readonly<Record<SystemAlertSeverity, string>> = {
  CRITICAL: "border-rose-500/40 bg-rose-500/12 text-rose-300",
  WARNING: "border-amber-500/40 bg-amber-500/12 text-amber-300",
  INFO: "border-sky-500/40 bg-sky-500/12 text-sky-300",
};

export function SeverityBadge({ severity }: { severity: SystemAlertSeverity }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase",
        SEVERITY_STYLE[severity],
      )}
    >
      {severity}
    </span>
  );
}

/** Fixed copy explaining why alert storage cannot be read. */
export const STORAGE_NOTICE: Readonly<Record<Exclude<SystemAlertStorage, "ok">, string>> = {
  unconfigured: "Alert storage is not configured (DATABASE_URL is missing). Alerts are still written to the server logs as `system_alert` lines.",
  not_initialised: "Alert storage is not initialised — the SystemAlert table has not been created yet (prisma/changes/20261206_system_alerts.sql). Alerts are still written to the server logs as `system_alert` lines.",
  unavailable: "Alert storage is temporarily unavailable. Alerts are still written to the server logs as `system_alert` lines.",
};
