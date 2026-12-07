import type { Metadata } from "next";
import { CheckCircle2, XCircle } from "lucide-react";
import { requireAdminSection } from "@/lib/auth";
import { getSystemConfigChecks, listSystemAlerts } from "@/lib/data/system-alerts";
import { formatStamp } from "@/lib/utils";
import { ResolveAlertButton } from "@/components/admin/ResolveAlertButton";
import { STORAGE_NOTICE, SeverityBadge } from "@/components/admin/system-health-ui";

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
 * action re-checks before it writes. One read per render, no polling. Every
 * text shown is fixed registry copy — alerts never carry request, customer,
 * payment or provider data. The correlation id matches the `system_alert` line
 * in Vercel Runtime Logs.
 */
export default async function AdminAlertsPage() {
  await requireAdminSection("alerts");

  const [{ storage, alerts }, checks] = await Promise.all([
    listSystemAlerts(),
    Promise.resolve(getSystemConfigChecks()),
  ]);
  const open = alerts.filter((alert) => !alert.resolved);
  const resolved = alerts.filter((alert) => alert.resolved);

  return (
    <div className="flex flex-col gap-6">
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
