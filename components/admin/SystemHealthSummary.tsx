import Link from "next/link";
import { Activity } from "lucide-react";
import { getSystemConfigChecks, getUnresolvedSystemAlertCounts } from "@/lib/data/system-alerts";
import { STORAGE_NOTICE, SEVERITY_STYLE } from "@/components/admin/system-health-ui";
import { cn } from "@/lib/utils";

/**
 * Dashboard **System Health** card — server component, SUPER_ADMIN only
 * (rendered by `app/admin/page.tsx` after a live role check).
 *
 * One small indexed read of unresolved alert severities plus in-process
 * environment checks. No polling and no client-side requests; it refreshes
 * with the page.
 */
export async function SystemHealthSummary() {
  const [{ storage, counts }, checks] = await Promise.all([
    getUnresolvedSystemAlertCounts(),
    Promise.resolve(getSystemConfigChecks()),
  ]);
  const failing = checks.filter((check) => !check.ok);
  const open = counts.CRITICAL + counts.WARNING + counts.INFO;
  const healthy = storage === "ok" && open === 0 && failing.length === 0;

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

      <p className="mt-3 text-xs text-muted-foreground">
        {storage !== "ok"
          ? STORAGE_NOTICE[storage]
          : healthy
            ? "No open alerts and all configuration checks pass."
            : failing.length > 0
              ? `Configuration needs attention: ${failing.map((check) => check.label).join(", ")}.`
              : `${open} open alert${open === 1 ? "" : "s"}.`}
      </p>
    </section>
  );
}
