/**
 * GA4 Data API reader for the console's "Traffic Sources" card.
 *
 * Service-account auth over plain REST (a signed JWT exchanged for a short-lived
 * token), so no Google SDK is needed. Every failure — missing env, bad key, no
 * Viewer access yet, API disabled, timeout — resolves to `null`, which the card
 * renders as its "not connected" placeholder.
 */
import "server-only";
import { createSign } from "node:crypto";
import type { BreakdownRow } from "@/types";

export type TrafficRange = "7d" | "30d";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const TIMEOUT_MS = 8_000;
const TOP_SOURCES = 5;

/** GA4 relative dates; like the revenue chart, each window includes today. */
const START_DATE: Readonly<Record<TrafficRange, string>> = {
  "7d": "6daysAgo",
  "30d": "29daysAgo",
};

interface RunReportResponse {
  rows?: {
    dimensionValues?: { value?: string }[];
    metricValues?: { value?: string }[];
  }[];
  totals?: { metricValues?: { value?: string }[] }[];
}

function readCredentials() {
  const propertyId = process.env.GA4_PROPERTY_ID?.trim().replace(/^properties\//, "");
  const clientEmail = process.env.GA4_CLIENT_EMAIL?.trim();
  // Env dashboards often keep the PEM's newlines as literal "\n", and a value
  // copied out of the JSON key file can bring its quotes (and comma) along.
  const privateKey = process.env.GA4_PRIVATE_KEY?.trim()
    .replace(/^"|",?$/g, "")
    .replace(/\\n/g, "\n");
  return propertyId && clientEmail && privateKey ? { propertyId, clientEmail, privateKey } : null;
}

function serviceAccountAssertion(clientEmail: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url")}`;
}

async function googlePost<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, method: "POST", cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    // Google's error text explains the fix (missing access, API disabled, bad
    // signature) and never echoes the key or token.
    const detail = [
      response.status,
      body?.error?.status ?? body?.error,
      body?.error?.message ?? body?.error_description,
    ];
    throw new Error(detail.filter(Boolean).join(" "));
  }
  return body as T;
}

/** Top sources as whole-percent shares of all sessions, plus an "Other" row. */
function toRows(report: RunReportResponse): BreakdownRow[] {
  const rows = (report.rows ?? []).map((row) => ({
    label: `${row.dimensionValues?.[0]?.value ?? "(not set)"} / ${row.dimensionValues?.[1]?.value ?? "(not set)"}`,
    sessions: Number(row.metricValues?.[0]?.value ?? 0),
  }));
  const listed = rows.reduce((sum, row) => sum + row.sessions, 0);
  const total = Number(report.totals?.[0]?.metricValues?.[0]?.value ?? listed);
  if (!total) return [];
  if (total > listed) rows.push({ label: "Other sources", sessions: total - listed });

  return rows.map(({ label, sessions }) => ({
    label,
    value: Math.round((sessions / total) * 100),
    hint: `${sessions.toLocaleString("en-US")} ${sessions === 1 ? "session" : "sessions"}`,
  }));
}

/** Sessions by source / medium, or `null` when GA4 isn't configured or readable. */
export async function getTrafficSources(range: TrafficRange): Promise<BreakdownRow[] | null> {
  const credentials = readCredentials();
  if (!credentials) return null;

  try {
    // One deadline for both calls, so the console never waits on Google for long.
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const { access_token: token } = await googlePost<{ access_token: string }>(TOKEN_URL, {
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: serviceAccountAssertion(credentials.clientEmail, credentials.privateKey),
      }),
      signal,
    });
    const report = await googlePost<RunReportResponse>(
      `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(credentials.propertyId)}:runReport`,
      {
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          dateRanges: [{ startDate: START_DATE[range], endDate: "today" }],
          dimensions: [{ name: "sessionSource" }, { name: "sessionMedium" }],
          metrics: [{ name: "sessions" }],
          orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
          metricAggregations: ["TOTAL"],
          limit: TOP_SOURCES,
        }),
        signal,
      },
    );
    return toRows(report);
  } catch (error) {
    console.error(
      `[ga4] Traffic sources unavailable: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return null;
  }
}
