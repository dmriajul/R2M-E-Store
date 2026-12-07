/**
 * Order-history ownership for signed-in sessions.
 *
 * `GET /api/orders` resolves the shopper through `ordersLookupFromSession`
 * (the exact logic the route uses): ownership is the signed-in user id
 * whenever the session carries one, with the email path kept for legacy
 * sessions that only expose an email.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ordersLookupFromSession } from "../lib/orders-lookup";

test("a session with an id but no email still resolves to its own orders by user id", () => {
  const lookup = ordersLookupFromSession({ user: { id: "user-1", email: null } });
  assert.deepEqual(lookup, { userId: "user-1", email: "" });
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
