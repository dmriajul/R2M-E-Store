import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeUptimeRobotStatus,
  parseUptimeRobotMonitors,
} from "../lib/uptimerobot-shared";

test("normalizes legacy numeric monitor statuses", () => {
  assert.equal(normalizeUptimeRobotStatus(0), "paused");
  assert.equal(normalizeUptimeRobotStatus(1), "not_checked");
  assert.equal(normalizeUptimeRobotStatus(2), "up");
  assert.equal(normalizeUptimeRobotStatus(8), "down");
  assert.equal(normalizeUptimeRobotStatus(9), "down");
  assert.equal(normalizeUptimeRobotStatus(77), "unknown");
});

test("normalizes current string statuses", () => {
  assert.equal(normalizeUptimeRobotStatus("UP"), "up");
  assert.equal(normalizeUptimeRobotStatus("seems down"), "down");
  assert.equal(normalizeUptimeRobotStatus("seems_down"), "down");
  assert.equal(normalizeUptimeRobotStatus("not checked"), "not_checked");
  assert.equal(normalizeUptimeRobotStatus("paused"), "paused");
});

test("parses legacy v2 monitor responses without exposing extra fields", () => {
  const monitors = parseUptimeRobotMonitors({
    stat: "ok",
    monitors: [{
      id: 123,
      friendly_name: "MUKRA Website",
      url: "https://mukrashop.com",
      status: 2,
      all_time_uptime_ratio: "99.999",
      average_response_time: "245",
      api_key: "must-not-leak",
    }],
  });
  assert.deepEqual(monitors, [{
    id: "123",
    name: "MUKRA Website",
    url: "https://mukrashop.com",
    status: "up",
    uptimeRatio: "99.999",
    responseTimeMs: 245,
  }]);
  assert.equal(JSON.stringify(monitors).includes("must-not-leak"), false);
});

test("parses v3 data arrays and safely handles malformed provider payloads", () => {
  assert.deepEqual(
    parseUptimeRobotMonitors({ data: [{ id: "abc", name: "Store API", url: "https://mukrashop.com/api/ready", status: "down", uptime_ratio: 98.7 }] }),
    [{
      id: "abc",
      name: "Store API",
      url: "https://mukrashop.com/api/ready",
      status: "down",
      uptimeRatio: "98.7",
      responseTimeMs: null,
    }],
  );
  assert.equal(parseUptimeRobotMonitors({ stat: "fail", error: "private" }), null);
  assert.equal(parseUptimeRobotMonitors({ unexpected: true }), null);
  assert.deepEqual(parseUptimeRobotMonitors({ monitors: [] }), []);
});
