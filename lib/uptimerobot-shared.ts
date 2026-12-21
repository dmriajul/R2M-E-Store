export type UptimeRobotMonitorStatus = "up" | "down" | "paused" | "not_checked" | "unknown";

export interface UptimeRobotMonitor {
  id: string;
  name: string;
  url: string;
  status: UptimeRobotMonitorStatus;
  uptimeRatio: string | null;
  responseTimeMs: number | null;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function normalizeUptimeRobotStatus(value: unknown): UptimeRobotMonitorStatus {
  if (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) {
    switch (Number(value)) {
      case 0: return "paused";
      case 1: return "not_checked";
      case 2: return "up";
      case 8:
      case 9: return "down";
      default: return "unknown";
    }
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase().replace(/[ -]+/g, "_");
    if (["up", "down", "seems_down", "paused", "not_checked", "pending"].includes(normalized)) {
      if (normalized === "seems_down") return "down";
      return normalized === "pending" ? "not_checked" : normalized as UptimeRobotMonitorStatus;
    }
  }
  return "unknown";
}

/** Accepts the current v3 list shape and the still-supported legacy v2 response. */
export function parseUptimeRobotMonitors(payload: unknown): UptimeRobotMonitor[] | null {
  const root = asRecord(payload);
  if (root?.stat === "fail" || root?.error) return null;

  const candidates = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.data)
      ? root.data
      : Array.isArray(root?.monitors)
        ? root.monitors
        : Array.isArray(root?.items)
          ? root.items
          : null;

  if (!candidates) return null;

  return candidates.flatMap((candidate): UptimeRobotMonitor[] => {
    const monitor = asRecord(candidate);
    if (!monitor) return [];
    const idValue = monitor.id;
    const id = typeof idValue === "string" || typeof idValue === "number" ? String(idValue) : "";
    if (!id) return [];

    const nameValue = monitor.friendly_name ?? monitor.name ?? monitor.label;
    const urlValue = monitor.url ?? monitor.target;
    const uptimeValue = monitor.all_time_uptime_ratio ?? monitor.uptime_ratio ?? monitor.uptime;
    const responseValue = monitor.average_response_time ?? monitor.response_time_ms ?? monitor.response_time;

    return [{
      id,
      name: typeof nameValue === "string" && nameValue.trim() ? nameValue.trim() : `Monitor ${id}`,
      url: typeof urlValue === "string" ? urlValue : "",
      status: normalizeUptimeRobotStatus(monitor.status),
      uptimeRatio: typeof uptimeValue === "string" || typeof uptimeValue === "number" ? String(uptimeValue) : null,
      responseTimeMs: finiteNumber(responseValue),
    }];
  });
}
