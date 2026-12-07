/**
 * Optional delivery phone on customer order reads (PR #57 follow-up).
 *
 * `Order.shippingPhone` is `String?` after
 * prisma/changes/20261207_optional_delivery_phone.sql. `hydrate()` in
 * lib/data/orders.ts used `String(row.shippingPhone)`, which turned NULL into
 * the literal "null" for order history, the order detail/invoice address and
 * the confirmation email. NULL must read as "", while "" and stored phones
 * keep their existing display.
 */
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

const scope = globalThis as typeof globalThis & { prisma?: unknown; prismaUnavailable?: boolean };
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalPrisma = scope.prisma;

function orderRow(shippingPhone: string | null | undefined) {
  const row: Record<string, unknown> = {
    id: "order-1",
    orderNumber: "LL-2026-91001",
    status: "PENDING",
    paymentStatus: "PENDING",
    paymentMethod: "COD",
    paymentRef: null,
    paymentTransactionId: null,
    paymentSenderNumber: null,
    subtotal: 1500,
    shipping: 60,
    discount: 0,
    giftWrap: 0,
    total: 1560,
    shippingName: "Ayesha Rahman",
    shippingEmail: "ayesha@example.com",
    shippingAddress: "House 12, Road 3",
    shippingCity: "Khulna",
    shippingZip: "9000",
    shippingCountry: "Bangladesh",
    notes: null,
    trackingNumber: null,
    estimatedDelivery: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    items: [{ id: "item-1", productId: "p-1", name: "Linen Kurta", color: "Ivory", size: "6Y", quantity: 1, price: 1500 }],
  };
  if (shippingPhone !== undefined) row.shippingPhone = shippingPhone;
  return row;
}

function installFakeOrder(shippingPhone: string | null | undefined) {
  const row = orderRow(shippingPhone);
  scope.prisma = {
    order: {
      findFirst: async () => row,
      findMany: async () => [row],
    },
  };
}

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://fixture.invalid:5432/mukra-test";
  scope.prismaUnavailable = false;
});

afterEach(() => {
  scope.prisma = originalPrisma;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
});

async function loadOrders() {
  return import("../lib/data/orders");
}

async function loadDashboard() {
  return import("../lib/dashboard-orders");
}

test("NULL shippingPhone reads as an empty phone, never the string 'null'", async () => {
  installFakeOrder(null);
  const { findOrderByNumber, listOrdersForEmail } = await loadOrders();
  const order = await findOrderByNumber("LL-2026-91001");
  assert.ok(order);
  assert.equal(order.phone, "");

  const { orders } = await listOrdersForEmail("ayesha@example.com", "user-1");
  assert.equal(orders[0]?.phone, "");

  const { toDashboardOrder } = await loadDashboard();
  const dashboard = toDashboardOrder(order);
  assert.equal(dashboard.shipping.address.phone, "");
  assert.doesNotMatch(JSON.stringify(dashboard), /"null"|"undefined"/);
});

test("missing shippingPhone field (legacy select) also reads as empty", async () => {
  installFakeOrder(undefined);
  const { findOrderByNumber } = await loadOrders();
  const order = await findOrderByNumber("LL-2026-91001");
  assert.equal(order?.phone, "");
});

test("empty-string shippingPhone stays empty", async () => {
  installFakeOrder("");
  const { findOrderByNumber } = await loadOrders();
  const order = await findOrderByNumber("LL-2026-91001");
  assert.equal(order?.phone, "");
});

test("populated shippingPhone is preserved unchanged through order and dashboard reads", async () => {
  installFakeOrder("+8801711223344");
  const { findOrderByNumber } = await loadOrders();
  const order = await findOrderByNumber("LL-2026-91001");
  assert.ok(order);
  assert.equal(order.phone, "+8801711223344");

  const { toDashboardOrder } = await loadDashboard();
  assert.equal(toDashboardOrder(order).shipping.address.phone, "+8801711223344");
});
