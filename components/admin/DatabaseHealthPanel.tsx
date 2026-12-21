import type { DatabaseHealthResult } from "@/lib/system-health-database";

const STATUS_STYLE = {
  connected: "text-emerald-400",
  degraded: "text-amber-400",
  unconfigured: "text-amber-400",
  unavailable: "text-rose-400",
} as const;

const STATUS_LABEL = {
  connected: "Connected",
  degraded: "Schema mismatch",
  unconfigured: "Not configured",
  unavailable: "Unavailable",
} as const;

export function DatabaseHealthPanel({ health }: { health: DatabaseHealthResult }) {
  return (
    <section
      aria-labelledby="database-health-heading"
      className="rounded-lg border border-[#242424] bg-[#090909] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="database-health-heading" className="text-xs font-semibold text-foreground">
          Live database connection
        </h3>
        <span className={`text-xs font-semibold ${STATUS_STYLE[health.status]}`}>
          {STATUS_LABEL[health.status]}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{health.detail}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>
          Query latency: <strong className="font-medium text-foreground">
            {health.latencyMs === null ? "—" : `${health.latencyMs} ms`}
          </strong>
        </span>
        {health.errorCode ? (
          <span>
            Prisma code: <strong className="font-mono font-medium text-foreground">{health.errorCode}</strong>
          </span>
        ) : null}
        <span>Checked: {new Date(health.checkedAt).toISOString().replace("T", " ").slice(0, 19)} UTC</span>
      </div>
    </section>
  );
}
