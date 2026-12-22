import type { Metadata } from "next";
import { CheckCircle2, XCircle } from "lucide-react";
import { requireAdminSection } from "@/lib/auth";
import { getSystemConfigChecks, listSystemAlerts } from "@/lib/data/system-alerts";
import { formatStamp } from "@/lib/utils";
import { ResolveAlertButton } from "@/components/admin/ResolveAlertButton";
import { STORAGE_NOTICE, SeverityBadge } from "@/components/admin/system-health-ui";
import { getUptimeRobotStatus } from "@/lib/uptimerobot";
import { getDatabaseHealth } from "@/lib/system-health-database";
import { DatabaseHealthPanel } from "@/components/admin/DatabaseHealthPanel";
import type { UptimeRobotMonitor, UptimeRobotMonitorStatus } from "@/lib/uptimerobot-shared";

export const metadata: Metadata = {
  title: "System Health",
  description: "Operational alerts and configuration checks.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * **System Health & Alerts** — super admins only.
 *
 * Gated three times: `middleware.ts` (edge, `alerts` section), the server
 * layout, and this page's own `requireAdminSection("alerts")`; the resolve
 * action re-checks before it writes. One read per render, no polling. Alert
 * text comes from the fixed registry; monitor names and URLs are rendered as
 * escaped text and are visible only to authorized admins. The correlation id
 * matches the `system_alert` line in Vercel Runtime Logs.
 */
export default async function AdminAlertsPage() {
  await requireAdminSection("alerts");

  const [{ storage, alerts }, checks, uptime, database] = await Promise.all([
    listSystemAlerts(),
    Promise.resolve(getSystemConfigChecks()),
    getUptimeRobotStatus(),
    getDatabaseHealth(),
  ]);
  const open = alerts.filter((alert) => !alert.resolved);
  const resolved = alerts.filter((alert) => alert.resolved);

  return (
    <div className="flex flex-col gap-6">
      <DatabaseHealthPanel health={database} />
      <UptimeRobotSection status={uptime.status} monitors={uptime.monitors} />

      <section aria-labelledby="config-heading" className="rounded-xl border border-[#242424] bg-[#0C0C0C] p-4">
        <h2 id="config-heading" className="text-sm font-semibold text-foreground">
          Configuration checks
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Presence checks of server settings on this deployment. Values are never shown.
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {checks.map((check) => (
            <li key={check.key} className="flex items-start gap-2 rounded-lg border border-[#1F1F1F] p-3">
              {check.ok ? (
                <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-rose-400" />
              )}
              <div>
                <p className="text-sm font-medium text-foreground">
                  {check.label} <span className="sr-only">{check.ok ? "OK" : "needs attention"}</span>
                </p>
                <p className="text-xs text-muted-foreground">{check.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {storage !== "ok" ? (
        <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          {STORAGE_NOTICE[storage]}
        </p>
      ) : null}

      <AlertSection
        title="Open alerts"
        empty={storage === "ok" ? "No open alerts. Everything recorded so far has been resolved." : "No alerts could be read."}
        alerts={open}
      />
      {resolved.length > 0 ? <AlertSection title="Resolved" empty="" alerts={resolved} /> : null}
    </div>
  );
}

function AlertSection({
  title,
  empty,
  alerts,
}: {
  title: string;
  empty: string;
  alerts: Awaited<ReturnType<typeof listSystemAlerts>>["alerts"];
}) {
  return (
    <section className="rounded-xl border border-[#242424] bg-[#0C0C0C] p-4">
      <h2 className="text-sm font-semibold text-foreground">
        {title} <span className="text-muted-foreground tabular-nums">({alerts.length})</span>
      </h2>
      {alerts.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-3">
          {alerts.map((alert) => (
            <li key={alert.id} className="rounded-lg border border-[#1F1F1F] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={alert.severity} />
                  <code className="text-xs text-foreground">{alert.code}</code>
                  <span className="text-xs text-muted-foreground">· {alert.module}</span>
                </div>
                {alert.resolved ? (
                  <span className="text-xs text-muted-foreground">
                    Resolved {alert.resolvedAt ? `${formatStamp(alert.resolvedAt)} UTC` : ""}
                  </span>
                ) : (
                  <ResolveAlertButton id={alert.id} count={alert.count} lastSeenAt={alert.lastSeenAt} />
                )}
              </div>
              <p className="mt-2 text-sm text-foreground/90">{alert.message}</p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-4">
                <div>
                  <dt className="inline">Occurrences: </dt>
                  <dd className="inline tabular-nums text-foreground">{alert.count}</dd>
                </div>
                <div>
                  <dt className="inline">First seen: </dt>
                  <dd className="inline">{formatStamp(alert.firstSeenAt)} UTC</dd>
                </div>
                <div>
                  <dt className="inline">Last seen: </dt>
                  <dd className="inline">{formatStamp(alert.lastSeenAt)} UTC</dd>
                </div>
                {alert.lastCorrelationId ? (
                  <div className="col-span-2 sm:col-span-1">
                    <dt className="inline">Log id: </dt>
                    <dd className="inline break-all font-mono">{alert.lastCorrelationId}</dd>
                  </div>
                ) : null}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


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

function UptimeRobotSection({
  status,
  monitors,
}: {
  status: "connected" | "unconfigured" | "unavailable";
  monitors: UptimeRobotMonitor[];
}) {
  const down = monitors.filter((monitor) => monitor.status === "down").length;
  const up = monitors.filter((monitor) => monitor.status === "up").length;
  const paused = monitors.filter((monitor) => monitor.status === "paused").length;
  const unconfirmed = monitors.filter((monitor) =>
    monitor.status === "unknown" || monitor.status === "not_checked").length;

  return (
    <section aria-labelledby="uptimerobot-heading" className="rounded-xl border border-[#242424] bg-[#0C0C0C] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="uptimerobot-heading" className="text-sm font-semibold text-foreground">UptimeRobot monitors</h2>
        <a
          href="https://dashboard.uptimerobot.com/monitors"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-primary hover:underline"
        >
          Open UptimeRobot ↗
        </a>
      </div>

      {status === "unconfigured" ? (
        <p className="mt-3 text-sm text-muted-foreground">UPTIMEROBOT_API_KEY is not configured in this deployment.</p>
      ) : status === "unavailable" ? (
        <p className="mt-3 text-sm text-amber-300">
          Could not retrieve monitor data. Check the API key and UptimeRobot API access.
        </p>
      ) : monitors.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">API connected. No monitors were returned for this account.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-4 text-xs">
            <span className="text-emerald-400">{up} up</span>
            <span className={down > 0 ? "text-rose-400" : "text-muted-foreground"}>{down} down</span>
            {paused > 0 ? <span className="text-muted-foreground">{paused} paused</span> : null}
            {unconfirmed > 0 ? <span className="text-amber-400">{unconfirmed} unconfirmed</span> : null}
            <span className="text-muted-foreground">{monitors.length} returned</span>
          </div>
          <ul className="mt-3 divide-y divide-[#242424]">
            {monitors.map((monitor) => (
              <li key={monitor.id} className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{monitor.name}</p>
                  {monitor.url ? <p className="truncate text-xs text-muted-foreground">{monitor.url}</p> : null}
                  {monitor.uptimeRatio ? (
                    <p className="mt-1 text-xs text-muted-foreground">Uptime: {monitor.uptimeRatio}%</p>
                  ) : null}
                </div>
                <span className={`shrink-0 text-xs font-semibold ${MONITOR_STATUS_STYLE[monitor.status]}`}>
                  {MONITOR_STATUS_LABEL[monitor.status]}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
