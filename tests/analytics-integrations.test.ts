/**
 * GA4 + Meta Pixel storefront tracking and the admin "Traffic Sources" feed.
 */
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import test, { type TestContext } from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { act, createElement, StrictMode } from "react";
import { NextRequest } from "next/server";
import { getTrafficSources } from "../lib/ga4-traffic";

const GA4_KEYS = ["GA4_PROPERTY_ID", "GA4_CLIENT_EMAIL", "GA4_PRIVATE_KEY"] as const;
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function setGa4Env(context: TestContext, values: Partial<Record<(typeof GA4_KEYS)[number], string>>) {
  const previous = GA4_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of GA4_KEYS) delete process.env[key];
  Object.assign(process.env, values);
  context.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

const configured = () => ({
  GA4_PROPERTY_ID: "properties/987654321",
  GA4_CLIENT_EMAIL: "reader@mukra-test.iam.gserviceaccount.com",
  // Stored the way env dashboards often keep it: literal "\n", still quoted.
  GA4_PRIVATE_KEY: `"${privateKey.replaceAll("\n", "\\n")}",`,
});

interface Call {
  url: string;
  init: RequestInit;
}

/** Fakes Google's token + runReport endpoints and records every request. */
function fakeGoogle(context: TestContext, report: { status?: number; body: unknown }) {
  const calls: Call[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://oauth2.googleapis.com/")) {
      return Response.json({ access_token: "test-access-token", expires_in: 3600 });
    }
    return Response.json(report.body, { status: report.status ?? 200 });
  });
  return calls;
}

const row = (source: string, medium: string, sessions: number) => ({
  dimensionValues: [{ value: source }, { value: medium }],
  metricValues: [{ value: String(sessions) }],
});

test("GA4: stays unconnected, without calling Google, unless all three env vars are set", async (context) => {
  for (const missing of GA4_KEYS) {
    const env: Partial<Record<(typeof GA4_KEYS)[number], string>> = configured();
    delete env[missing];
    setGa4Env(context, env);
    const calls = fakeGoogle(context, { body: {} });
    assert.equal(await getTrafficSources("7d"), null, `${missing} missing`);
    assert.equal(calls.length, 0);
  }
});

test("GA4: signs a service-account JWT and turns the report into percentage rows", async (context) => {
  setGa4Env(context, configured());
  const calls = fakeGoogle(context, {
    body: {
      rows: [row("google", "organic", 60), row("(direct)", "(none)", 30)],
      totals: [{ metricValues: [{ value: "120" }] }],
    },
  });

  assert.deepEqual(await getTrafficSources("30d"), [
    { label: "google / organic", value: 50, hint: "60 sessions" },
    { label: "(direct) / (none)", value: 25, hint: "30 sessions" },
    { label: "Other sources", value: 25, hint: "30 sessions" },
  ]);

  const [token, report] = calls;
  assert.ok(token && report);
  assert.equal(token.url, "https://oauth2.googleapis.com/token");
  const form = token.init.body as URLSearchParams;
  assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [header, claims, signature] = form.get("assertion")!.split(".");
  assert.ok(header && claims && signature);
  assert.ok(createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, signature, "base64url"));
  const decoded = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(decoded.iss, "reader@mukra-test.iam.gserviceaccount.com");
  assert.equal(decoded.scope, "https://www.googleapis.com/auth/analytics.readonly");
  assert.equal(decoded.aud, token.url);

  assert.equal(report.url, "https://analyticsdata.googleapis.com/v1beta/properties/987654321:runReport");
  assert.equal(new Headers(report.init.headers).get("authorization"), "Bearer test-access-token");
  const query = JSON.parse(String(report.init.body));
  assert.deepEqual(query.dateRanges, [{ startDate: "29daysAgo", endDate: "today" }]);
  assert.deepEqual(query.dimensions, [{ name: "sessionSource" }, { name: "sessionMedium" }]);
  assert.deepEqual(query.metrics, [{ name: "sessions" }]);

  await getTrafficSources("7d");
  assert.deepEqual(JSON.parse(String(calls.at(-1)!.init.body)).dateRanges, [
    { startDate: "6daysAgo", endDate: "today" },
  ]);
});

test("GA4: a connected property with no sessions yields an empty list", async (context) => {
  setGa4Env(context, configured());
  fakeGoogle(context, { body: { rowCount: 0 } });
  assert.deepEqual(await getTrafficSources("7d"), []);
});

test("GA4: API errors and unusable keys resolve to null without logging secrets", async (context) => {
  const logged: string[] = [];
  context.mock.method(console, "error", (...args: unknown[]) => logged.push(args.join(" ")));

  setGa4Env(context, configured());
  fakeGoogle(context, {
    status: 403,
    body: { error: { status: "PERMISSION_DENIED", message: "User does not have sufficient permissions" } },
  });
  assert.equal(await getTrafficSources("7d"), null);

  setGa4Env(context, { ...configured(), GA4_PRIVATE_KEY: "not-a-private-key" });
  assert.equal(await getTrafficSources("7d"), null);

  assert.equal(logged.length, 2);
  assert.match(logged[0]!, /403 PERMISSION_DENIED User does not have sufficient permissions/);
  assert.doesNotMatch(logged.join("\n"), /PRIVATE KEY|not-a-private-key|test-access-token/);
});

test("Traffic sources API is limited to analytics readers", async (context) => {
  setGa4Env(context, {});
  let allowed = false;
  const requested: string[][] = [];
  context.mock.module("../lib/auth", {
    namedExports: {
      requireActionRole: async (roles: string[]) => {
        requested.push(roles);
        return allowed
          ? { ok: true, user: { id: "admin", role: "SUPER_ADMIN" } }
          : { ok: false, reason: "forbidden", message: "Not allowed" };
      },
    },
  });
  const { GET } = await import("../app/api/admin/analytics/traffic-sources/route");
  const request = () => new NextRequest("http://localhost/api/admin/analytics/traffic-sources?range=30d");

  const denied = await GET(request());
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).data, null);

  allowed = true;
  const ok = await GET(request());
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await ok.json(), { data: null, error: null, success: true });
  assert.deepEqual(requested, [["SUPER_ADMIN"], ["SUPER_ADMIN"]]);
});

test("Storefront trackers: never on /admin or /reset-password, one PageView per route", async (context) => {
  let pathname = "/admin";
  context.mock.module("next/navigation", { namedExports: { usePathname: () => pathname } });

  const navigations: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => navigations.push(error.message));
  // Inline snippets execute; external libraries are never fetched.
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
    url: "https://mukra.test/admin",
    runScripts: "dangerously",
    virtualConsole,
  });
  Object.assign(globalThis, {
    window: dom.window,
    self: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  context.after(() => dom.window.close());

  const { createRoot } = await import("react-dom/client");
  const { StorefrontTrackers } = await import("../components/analytics/StorefrontTrackers");
  const root = createRoot(dom.window.document.createElement("div"));
  const render = async (path: string, ids = { gaId: "G-TEST123", pixelId: "1234567890" }) => {
    if (path !== pathname) dom.window.history.pushState({}, "", path);
    pathname = path;
    await act(async () => {
      root.render(createElement(StrictMode, null, createElement(StorefrontTrackers, ids)));
    });
  };

  const win = dom.window as unknown as {
    fbq?: { queue: ArrayLike<unknown>[]; disablePushState?: boolean; allowDuplicatePageViews?: boolean };
    dataLayer?: ArrayLike<unknown>[];
    "ga-disable-G-TEST123"?: boolean;
    gtag?: unknown;
  };
  const scripts = () => dom.window.document.querySelectorAll("script").length;
  // Node-realm arrays, so deepStrictEqual compares values rather than prototypes.
  const pixelCalls = () => Array.from(win.fbq!.queue, (args) => Array.from(args));

  await render("/admin");
  await render("/reset-password");
  await render("/", { gaId: "", pixelId: "" });
  assert.equal(scripts(), 0);
  assert.equal(win.fbq, undefined);

  await render("/");
  assert.deepEqual(pixelCalls(), [["init", "1234567890"], ["track", "PageView"]]);
  assert.equal(typeof win.gtag, "function", "lib/analytics.ts events still have a global gtag");
  assert.equal(win.fbq!.disablePushState, true);
  assert.equal(win.fbq!.allowDuplicatePageViews, true);
  assert.deepEqual(Array.from(win.dataLayer![1]!), ["config", "G-TEST123"]);
  const sources = Array.from(dom.window.document.querySelectorAll("script[src]"), (el) => el.getAttribute("src"));
  assert.ok(sources.includes("https://www.googletagmanager.com/gtag/js?id=G-TEST123"));
  assert.ok(sources.includes("https://connect.facebook.net/en_US/fbevents.js"));
  assert.equal(win["ga-disable-G-TEST123"], false);

  await render("/shop");
  await render("/shop");
  await render("/product/demo");
  assert.equal(pixelCalls().filter(([, event]) => event === "PageView").length, 3);
  assert.equal(navigations.length, 0);

  await render("/admin/analytics");
  assert.equal(win["ga-disable-G-TEST123"], true, "GA is opted out on excluded URLs");
  assert.equal(pixelCalls().filter(([, event]) => event === "PageView").length, 3);
  assert.ok(navigations.some((message) => message.includes("navigation")), "reloads into a clean document");
  await act(async () => root.unmount());
});
