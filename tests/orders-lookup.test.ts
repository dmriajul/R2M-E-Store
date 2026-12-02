/**
 * F3 — order-history access for phone-only sessions.
 *
 * `GET /api/orders` used to 401 whenever `session.user.email` was null,
 * even for a fully authenticated phone-verified customer whose orders are
 * keyed by user id. The lookup helper is the exact logic the route uses.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ordersLookupFromSession } from "../lib/orders-lookup";

test("phone-only session (id, no email) resolves to its own orders by user id", () => {
  const lookup = ordersLookupFromSession({
    user: { id: "user-phone-1", email: null, phoneVerified: true },
  });
  assert.deepEqual(lookup, { userId: "user-phone-1", email: "" });
  assert.ok(lookup?.userId, "ownership is the signed-in user id");
});

test("email session keeps the existing id+email lookup", () => {
  const lookup = ordersLookupFromSession({
    user: { id: "user-email-1", email: "shopper@example.com" },
  });
  assert.deepEqual(lookup, { userId: "user-email-1", email: "shopper@example.com" });
});

test("legacy session without an id falls back to the email path", () => {
  const lookup = ordersLookupFromSession({ user: { email: "legacy@example.com" } });
  assert.deepEqual(lookup, { email: "legacy@example.com" });
});

test("anonymous and empty sessions are rejected", () => {
  assert.equal(ordersLookupFromSession(null), null);
  assert.equal(ordersLookupFromSession({}), null);
  assert.equal(ordersLookupFromSession({ user: {} }), null);
  assert.equal(ordersLookupFromSession({ user: { email: null } }), null);
  assert.equal(ordersLookupFromSession({ user: { id: "   ", email: null } }), null);
});

test("a phone-only session never yields the rejected-null-email shape", () => {
  // Regression: the old guard was `if (!session?.user?.email) → 401`.
  const lookup = ordersLookupFromSession({ user: { id: "u1", email: null } });
  assert.notEqual(lookup, null);
  assert.equal(lookup?.userId, "u1");
});
