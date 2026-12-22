import Link from "next/link";
import { Activity, ExternalLink } from "lucide-react";
import { getSystemConfigChecks, getUnresolvedSystemAlertCounts } from "@/lib/data/system-alerts";
import { STORAGE_NOTICE, SEVERITY_STYLE } from "@/components/admin/system-health-ui";
import { getUptimeRobotStatus } from "@/lib/uptimerobot";
import { getDatabaseHealth } from "@/lib/system-health-database";
import { DatabaseHealthPanel } from "@/components/admin/DatabaseHealthPanel";
import type { UptimeRobotMonitorStatus } from "@/lib/uptimerobot-shared";
import { cn } from "@/lib/utils";

const MONITOR_STATUS_STYLE: Readonly<Record<UptimeRobotMonitorStatus, string>> = {
  up: "text-emerald-400",
  down: "text-rose-400",
  paused: "text-muted-foreground",
  not_checked: "text-amber-400",
  unknown: "text-amber-400",
};

const MONITOR_STATUS_LABEL: Readonly<Record<UptimeRobotMonitorStatus, string>> = {
  up: "Up",
  down: "Down",
  paused: "Paused",
  not_checked: "Not checked",
  unknown: "Unknown",
};

/**
 * Dashboard System Health card — server component, visible only to roles that
 * can access the alerts section. Provider credentials and raw API errors never
 * leave the server. UptimeRobot's read-only monitor snapshot is cached for a
 * minute by the server integration.
 */
export async function SystemHealthSummary() {
  const [{ storage, counts }, checks, uptime, database] = await Promise.all([
    getUnresolvedSystemAlertCounts(),
    Promise.resolve(getSystemConfigChecks()),
    getUptimeRobotStatus(),
    getDatabaseHealth(),
  ]);
  const failing = checks.filter((check) => !check.ok);
  const open = counts.CRITICAL + counts.WARNING + counts.INFO;
  const upCount = uptime.monitors.filter((monitor) => monitor.status === "up").length;
  const downCount = uptime.monitors.filter((monitor) => monitor.status === "down").length;
  const pausedCount = uptime.monitors.filter((monitor) => monitor.status === "paused").length;
  const uncertainCount = uptime.monitors.filter((monitor) =>
    monitor.status === "unknown" || monitor.status === "not_checked").length;
  const healthy = database.status === "connected" && storage === "ok" && open === 0 && failing.length === 0 &&
    uptime.status === "connected" && uptime.monitors.length > 0 && downCount === 0 && uncertainCount === 0;
  const summaryMessage = database.status !== "connected"
    ? `Database: ${database.status === "unconfigured" ? "not configured" : database.errorCode ? database.errorCode : "live check failed"}.`
    : storage !== "ok"
    ? STORAGE_NOTICE[storage]
    : failing.length > 0
      ? `Configuration needs attention: ${failing.map((check) => check.label).join(", ")}.`
      : open > 0
        ? `${open} open alert${open === 1 ? "" : "s"}.`
        : uptime.status === "unconfigured"
          ? "UPTIMEROBOT_API_KEY is not configured."
          : uptime.status === "unavailable"
            ? "UptimeRobot monitor data is currently unavailable."
            : uptime.monitors.length === 0
              ? "UptimeRobot is connected, but no monitors are configured."
            : downCount > 0
              ? `UptimeRobot reports ${downCount} monitor${downCount === 1 ? "" : "s"} down.`
              : uncertainCount > 0
                ? `${uncertainCount} UptimeRobot monitor${uncertainCount === 1 ? " has" : "s have"} no confirmed status yet.`
                : "No open alerts, configuration checks pass, and all active monitored services are up.";

  return (
    <section
      aria-labelledby="system-health-heading"
      className="rounded-xl border border-[#242424] bg-[#0C0C0C] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="system-health-heading" className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Activity aria-hidden className={cn("size-4", healthy ? "text-emerald-400" : "text-amber-400")} />
          System Health
        </h2>
        <Link href="/admin/alerts" className="text-xs font-medium text-primary hover:underline">
          View alerts →
        </Link>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {(["CRITICAL", "WARNING", "INFO"] as const).map((severity) => (
          <span
            key={severity}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs",
              counts[severity] > 0 ? SEVERITY_STYLE[severity] : "border-[#2A2A2A] text-muted-foreground",
            )}
          >
            <span className="font-semibold tabular-nums">{counts[severity]}</span>
            {severity.toLowerCase()}
          </span>
        ))}
      </div>

      <p className="mt-3 text-xs text-muted-foreground">{summaryMessage}</p>

      <div className="mt-3">
        <DatabaseHealthPanel health={database} />
      </div>

      <div className="mt-4 border-t border-[#242424] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">UptimeRobot monitors</h3>
          <a
            href="https://dashboard.uptimerobot.com/monitors"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            Open UptimeRobot <ExternalLink aria-hidden className="size-3" />
          </a>
        </div>

        {uptime.status === "unconfigured" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            UPTIMEROBOT_API_KEY is not configured in this deployment.
          </p>
        ) : uptime.status === "unavailable" ? (
          <p className="mt-2 text-xs text-amber-300">
            Could not retrieve monitor data. Check the API key and UptimeRobot API access.
          </p>
        ) : uptime.monitors.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            API connected. No monitors were returned for this account.
          </p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap gap-3 text-xs">
              <span className="text-emerald-400">{upCount} up</span>
              <span className={downCount > 0 ? "text-rose-400" : "text-muted-foreground"}>{downCount} down</span>
              {pausedCount > 0 ? <span className="text-muted-foreground">{pausedCount} paused</span> : null}
              {uncertainCount > 0 ? <span className="text-amber-400">{uncertainCount} unconfirmed</span> : null}
              <span className="text-muted-foreground">{uptime.monitors.length} returned</span>
            </div>
            <ul className="mt-2 space-y-2">
              {uptime.monitors.slice(0, 5).map((monitor) => (
                <li key={monitor.id} className="flex min-w-0 items-start justify-between gap-3 text-xs">
                  <span className="min-w-0">
                    <span className="block truncate text-foreground">{monitor.name}</span>
                    {monitor.url ? <span className="block truncate text-muted-foreground">{monitor.url}</span> : null}
                  </span>
                  <span className={cn("shrink-0 font-medium", MONITOR_STATUS_STYLE[monitor.status])}>
                    {MONITOR_STATUS_LABEL[monitor.status]}
                    {monitor.uptimeRatio ? ` · ${monitor.uptimeRatio}%` : ""}
                  </span>
                </li>
              ))}
            </ul>
            {uptime.monitors.length > 5 ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Showing 5 of {uptime.monitors.length} monitors.
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
