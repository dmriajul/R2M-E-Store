import "server-only";

import {
  parseUptimeRobotMonitors,
  type UptimeRobotMonitor,
} from "@/lib/uptimerobot-shared";

export interface UptimeRobotResult {
  status: "connected" | "unconfigured" | "unavailable";
  monitors: UptimeRobotMonitor[];
  checkedAt: string;
}

const CACHE_MS = 60_000;
const TIMEOUT_MS = 5_000;
let cached: { expiresAt: number; result: UptimeRobotResult } | null = null;

function result(status: UptimeRobotResult["status"], monitors: UptimeRobotMonitor[] = []): UptimeRobotResult {
  return { status, monitors, checkedAt: new Date().toISOString() };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function fetchV3(apiKey: string, signal: AbortSignal): Promise<{ response: Response; payload: unknown }> {
  const response = await fetch("https://api.uptimerobot.com/v3/monitors?limit=50", {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
    cache: "no-store",
  });
  return { response, payload: await readJson(response) };
}

async function fetchV2(apiKey: string, signal: AbortSignal): Promise<UptimeRobotMonitor[] | null> {
  const body = new URLSearchParams({
    api_key: apiKey,
    format: "json",
    offset: "0",
    limit: "50",
    response_times: "1",
    response_times_limit: "1",
  });
  const response = await fetch("https://api.uptimerobot.com/v2/getMonitors", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal,
    cache: "no-store",
  });
  if (!response.ok) return null;
  return parseUptimeRobotMonitors(await readJson(response));
}

/**
 * Read-only monitor snapshot. Supports the current v3 Bearer API and falls
 * back to legacy v2 for existing read-only API keys. Never exposes the key or
 * provider error body. Results are cached per server instance for one minute.
 */
export async function getUptimeRobotStatus(): Promise<UptimeRobotResult> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.result;

  const apiKey = process.env.UPTIMEROBOT_API_KEY?.trim();
  if (!apiKey) {
    const unconfigured = result("unconfigured");
    cached = { expiresAt: now + CACHE_MS, result: unconfigured };
    return unconfigured;
  }

  let resolved = result("unavailable");
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const v3 = await fetchV3(apiKey, signal);
    if (v3.response.ok) {
      const monitors = parseUptimeRobotMonitors(v3.payload);
      if (monitors) resolved = result("connected", monitors);
    } else if ([401, 403, 404].includes(v3.response.status)) {
      // Existing v2 read-only keys are still supported by UptimeRobot.
      const monitors = await fetchV2(apiKey, signal);
      if (monitors) resolved = result("connected", monitors);
    }
  } catch {
    // Do not send credentials, raw response bodies, or provider errors to the UI.
  }

  cached = { expiresAt: Date.now() + CACHE_MS, result: resolved };
  return resolved;
}
