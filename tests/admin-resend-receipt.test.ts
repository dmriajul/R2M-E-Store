/**
 * Admin "resend receipt" with an optional delivery phone (PR #57 audit M2).
 *
 * `Order.shippingPhone` is optional after
 * prisma/changes/20261207_optional_delivery_phone.sql, so the database may
 * return NULL (or "" from checkout). The receipt must render in every case and
 * must never throw or print the literal string "null".
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NextRequest } from "next/server";

interface SentEmail {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

function orderRow(shippingPhone: string | null) {
  return {
    orderNumber: "LL-2026-90001",
    shippingName: "Ayesha Rahman",
    shippingEmail: "ayesha@example.com",
    shippingPhone,
    shippingAddress: "House 12, Road 3",
    shippingCity: "Khulna",
    shippingZip: "9000",
    subtotal: 1500,
    shipping: 60,
    discount: 0,
    giftWrap: 0,
    total: 1560,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    items: [{ name: "Linen Kurta", color: "Ivory", size: "6Y", quantity: 1, price: 1500 }],
  };
}

let importCounter = 0;

async function sendReceiptFor(context: TestContext, shippingPhone: string | null) {
  const sent: SentEmail[] = [];

  context.mock.module("../lib/auth", {
    namedExports: {
      requireActionRole: async () => ({
        ok: true,
        user: { id: "support-1", name: "Support", email: "support@example.com", role: "SUPPORT_MANAGER" },
      }),
    },
  });
  context.mock.module("../lib/prisma", {
    namedExports: {
      getPrisma: async () => ({
        order: { findUnique: async () => orderRow(shippingPhone) },
      }),
    },
  });
  context.mock.module("../lib/mailjet", {
    namedExports: {
      MailjetError: class MailjetError extends Error {
        status = 502;
      },
      sendMailjetEmail: async (email: SentEmail) => {
        sent.push(email);
      },
    },
  });

  const route = await import(
    `../app/api/admin/orders/[orderNumber]/resend-receipt/route.ts?bust=receipt-${++importCounter}`
  );
  const response: Response = await route.POST(
    new NextRequest("http://localhost:3000/api/admin/orders/LL-2026-90001/resend-receipt", { method: "POST" }),
    { params: Promise.resolve({ orderNumber: "LL-2026-90001" }) },
  );
  return { response, sent };
}

function onlyEmail(sent: SentEmail[]): SentEmail {
  assert.equal(sent.length, 1);
  const [email] = sent;
  assert.ok(email);
  return email;
}

function contactLine(html: string): string {
  const match = html.match(/<p style="margin:8px 0;color:#6b7280">([^<]*)<\/p>/);
  assert.ok(match?.[1] !== undefined, "receipt has a contact line");
  return match?.[1] ?? "";
}

test("resend receipt renders when shippingPhone is NULL (no 'null', no dangling separator)", async (context) => {
  const { response, sent } = await sendReceiptFor(context, null);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
  const email = onlyEmail(sent);
  assert.equal(contactLine(email.html), "ayesha@example.com");
  assert.doesNotMatch(email.html, /\bnull\b/);
  assert.doesNotMatch(email.html, /undefined/);
});

test("resend receipt renders when shippingPhone is an empty string", async (context) => {
  const { response, sent } = await sendReceiptFor(context, "");
  assert.equal(response.status, 200);
  assert.equal(contactLine(onlyEmail(sent).html), "ayesha@example.com");
});

test("resend receipt shows a populated delivery phone next to the email", async (context) => {
  const { response, sent } = await sendReceiptFor(context, "+8801711223344");
  assert.equal(response.status, 200);
  assert.equal(contactLine(onlyEmail(sent).html), "ayesha@example.com · +8801711223344");
});

test("resend receipt still HTML-escapes a populated delivery phone", async (context) => {
  const { sent } = await sendReceiptFor(context, "<b>017</b>");
  assert.equal(contactLine(onlyEmail(sent).html), "ayesha@example.com · &lt;b&gt;017&lt;/b&gt;");
});
