import { randomUUID } from "node:crypto";
import { paymentAuthorizationFixture, TEST_PAYMENT_EVIDENCE_SECRET } from "./support/payment-evidence";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import { NextRequest } from "next/server";
import { act, createElement, type ComponentType } from "react";
import type * as ReactDOMClient from "react-dom/client";
import type * as AdminActionsModule from "../app/admin/actions";
import type * as AdminPaymentRouteModule from "../app/api/admin/orders/[orderNumber]/payment/route";
import type * as OrdersRouteModule from "../app/api/orders/route";
import { DEFAULT_PAYMENT_NUMBERS, getPaymentNumbers, resolveMerchantWalletNumbers, setHydratedPaymentNumbers, PAYMENT_NUMBERS } from "../lib/config";
import {
  decideAdminManualPayment,
  getAdminOrder,
  getAdminOrders,
  toAdminOrder,
} from "../lib/data/admin-orders";
import {
  createOrder,
  resolveManualPayment,
  markCashCollected,
  PaymentDecisionConflictError,
  OrderTransactionRetryExhaustedError,
  DUPLICATE_TRANSACTION_ID_MESSAGE,
  DuplicateTransactionIdError,
  findOrderByNumber,
  isPaymentTransactionIdP2002,
  listOrdersForEmail,
} from "../lib/data/orders";
import { imageDeliveryProps } from "../lib/images";
import { activePaymentMethods, PAYMENT_METHODS } from "../lib/payments";
import type { PrismaLikeClient } from "../lib/prisma";
import {
  createOrderSchema,
  isMerchantReceiverNumber,
  normalizePaymentScreenshotUrl,
  normalizeSenderNumber,
  normalizeTransactionId,
  paymentSchema,
} from "../lib/validations";
import type * as AdminStoreModule from "../store/useAdminStore";
import type * as CartStoreModule from "../store/useCartStore";
import type * as CheckoutStoreModule from "../store/useCheckoutStore";
import type * as LanguageStoreModule from "../store/useLanguageStore";
import type { AdminOrder, CartItem, CreateOrderInput } from "../types";
import { installTestDatabase } from "./support/test-database";

const scope = globalThis as typeof globalThis & {
  prisma?: PrismaLikeClient;
  prismaUnavailable?: boolean;
};
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalAuthSecret = process.env.AUTH_SECRET;

const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
  url: "http://localhost:3000/checkout",
  pretendToBeVisual: true,
});

let createRoot: typeof ReactDOMClient.createRoot;
let StepPaymentComponent: ComponentType;
let StepConfirmationComponent: ComponentType;
let ScreenshotViewerComponent: ComponentType<{
  screenshotUrl?: string | null;
  transactionId?: string | null;
  senderNumber?: string | null;
  paymentMethod?: string;
  amount?: number;
  isOpen: boolean;
  onClose: () => void;
  orderNumber: string;
  onApprove?: () => void | Promise<void>;
  onReject?: () => void | Promise<void>;
  isVerifying?: boolean;
}>;
let OrderDetailSheetComponent: ComponentType<{
  orderId: string | null;
  onOpenChange: (open: boolean) => void;
}>;
let AdminOrdersPageComponent: ComponentType;
let useCartStoreRef: typeof CartStoreModule.useCartStore;
let useCheckoutStoreRef: typeof CheckoutStoreModule.useCheckoutStore;
let useAdminStoreRef: typeof AdminStoreModule.useAdminStore;
let useLanguageStoreRef: typeof LanguageStoreModule.useLanguageStore;

let routeBust = 0;
function loadOrdersRoute(): Promise<typeof OrdersRouteModule> {
  routeBust += 1;
  return import("../app/api/orders/route?bust=" + routeBust);
}
function loadAdminPaymentRoute(): Promise<typeof AdminPaymentRouteModule> {
  routeBust += 1;
  return import("../app/api/admin/orders/[orderNumber]/payment/route?bust=" + routeBust);
}
function loadAdminActions(): Promise<typeof AdminActionsModule> {
  routeBust += 1;
  return import("../app/admin/actions?bust=" + routeBust);
}

before(async () => {
  process.env.AUTH_SECRET = TEST_PAYMENT_EVIDENCE_SECRET;
  Object.assign(globalThis, {
    window: dom.window,
    self: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    HTMLImageElement: dom.window.HTMLImageElement,
    Element: dom.window.Element,
    SVGElement: dom.window.SVGElement,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    FocusEvent: dom.window.FocusEvent,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    DocumentFragment: dom.window.DocumentFragment,
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    PointerEvent: dom.window.MouseEvent,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  Object.assign(dom.window, {
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    ResizeObserver: globalThis.ResizeObserver,
    PointerEvent: dom.window.MouseEvent,
    scrollTo() {},
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};

  ({ createRoot } = await import("react-dom/client"));
  ({ StepPayment: StepPaymentComponent } = await import("../components/checkout/StepPayment"));
  ({ StepConfirmation: StepConfirmationComponent } = await import(
    "../components/checkout/StepConfirmation"
  ));
  ({ ScreenshotViewer: ScreenshotViewerComponent } = await import(
    "../components/admin/ScreenshotViewer"
  ));
  ({ OrderDetailSheet: OrderDetailSheetComponent } = await import(
    "../components/admin/OrderDetailSheet"
  ));
  AdminOrdersPageComponent = (await import("../app/admin/orders/page")).default;
  ({ useCartStore: useCartStoreRef } = await import("../store/useCartStore"));
  ({ useCheckoutStore: useCheckoutStoreRef } = await import("../store/useCheckoutStore"));
  ({ useAdminStore: useAdminStoreRef } = await import("../store/useAdminStore"));
  ({ useLanguageStore: useLanguageStoreRef } = await import("../store/useLanguageStore"));
});

afterEach(() => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  delete scope.prisma;
  delete scope.prismaUnavailable;
  useLanguageStoreRef?.setState({ language: "en" });
  while (dom.window.document.body.firstChild) {
    dom.window.document.body.firstChild.remove();
  }
});

after(() => {
  if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = originalAuthSecret;
  dom.window.close();
});

async function mount<P extends object>(component: ComponentType<P>, props?: P) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(createElement(component, props ?? ({} as P)));
    });
  } catch (error) {
    if (error instanceof AggregateError) {
      throw new Error(error.errors.map(String).join("; "));
    }
    throw error;
  }
  return {
    container,
    async rerender(nextProps: P) {
      await act(async () => {
        root.render(createElement(component, nextProps));
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

async function typeInput(container: ParentNode, selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector);
  assert.ok(input, `Expected input matching ${selector}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

async function clickElement(target: Element | null, description: string) {
  assert.ok(target, `Expected clickable element: ${description}`);
  await act(async () => {
    target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function seedCatalogueFixture() {
  return installTestDatabase({
    user: [
      {
        id: "user-1",
        name: "Ayesha Rahman",
        email: "ayesha@example.com",
        phone: "+8801711223344",
        password: "hashed-password",
        role: "CUSTOMER",
        emailVerified: new Date("2026-12-01T00:00:00Z"),
        phoneVerified: null,
        deletedAt: null,
        deletedById: null,
      },
    ],
    product: [
      {
        id: "prod-jogger",
        slug: "baby-jogger",
        sku: "MK-JOG-01",
        name: "Baby Jogger",
        description: "Soft cotton jogger",
        price: 450,
        costPrice: 250,
        originalPrice: null,
        category: "Bottoms",
        categories: ["Bottoms"],
        gender: "Unisex",
        ageRange: "2-4Y",
        colors: ["Black"],
        sizes: ["3T"],
        images: ["https://res.cloudinary.com/demo/image/upload/v1/mukra/products/jogger.jpg"],
        stock: 10,
        featured: true,
        featuredOrder: 1,
        virtualBoutique: false,
        newArrival: true,
        bestSeller: false,
        active: true,
      },
    ],
    productVariant: [
      {
        id: "var-jogger-black-3t",
        productId: "prod-jogger",
        color: "Black",
        size: "3T",
        stock: 10,
        sku: "MK-JOG-01-BLK-3T",
      },
    ],
  });
}

const baseOrderPayload: CreateOrderInput = {
  items: [
    {
      productId: "prod-jogger",
      name: "Baby Jogger",
      color: "Black",
      size: "3T",
      quantity: 2,
      price: 450,
    },
  ],
  contact: {
    name: "Ayesha Rahman",
    email: "ayesha@example.com",
    phone: "01711223344",
  },
  shipping: {
    address: "House 12, Road 5, Dhanmondi",
    city: "Dhaka",
    state: "Dhaka Division",
    zip: "1209",
    country: "Bangladesh",
    method: "standard",
    giftWrap: false,
    saveAddress: false,
  },
  payment: {
    method: "COD",
  },
};

/* -------------------------------------------------------------------------- */
/*  1. Approved Payment Configuration                                         */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 config: COD, bKash, Nagad and Rocket are all active with exact approved merchant numbers", () => {
  const activeKeys = activePaymentMethods().map((entry) => entry.key);
  assert.deepEqual(activeKeys, ["COD", "BKASH", "NAGAD", "ROCKET"]);
  assert.equal(PAYMENT_METHODS.SSLCOMMERZ.active, false);

  assert.deepEqual(PAYMENT_NUMBERS.BKASH, ["+8801707302038"]);
  assert.deepEqual(PAYMENT_NUMBERS.NAGAD, ["+8801707302038"]);
  assert.deepEqual(PAYMENT_NUMBERS.ROCKET, ["+8801954447017"]);

  assert.deepEqual(PAYMENT_METHODS.BKASH.numbers, ["+8801707302038"]);
  assert.deepEqual(PAYMENT_METHODS.NAGAD.numbers, ["+8801707302038"]);
  assert.deepEqual(PAYMENT_METHODS.ROCKET.numbers, ["+8801954447017"]);
});

/* -------------------------------------------------------------------------- */
/*  2. Validation & Normalization                                             */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 validation: normalization trims/uppercases TrxID and canonicalizes sender numbers", () => {
  assert.equal(normalizeTransactionId("  8n7a2k4lq1  "), "8N7A2K4LQ1");
  assert.equal(normalizeTransactionId("\ttxn-2026-ab9\n"), "TXN-2026-AB9");
  assert.equal(normalizeTransactionId("   "), null);
  assert.equal(normalizeTransactionId("ab1"), null);
  assert.equal(normalizeTransactionId("BAD SPACE"), null);
  assert.equal(normalizeTransactionId("<script>"), null);

  assert.equal(normalizeSenderNumber("01711223344", "BKASH"), "+8801711223344");
  assert.equal(normalizeSenderNumber(" +880 1711-223344 ", "NAGAD"), "+8801711223344");
  assert.equal(normalizeSenderNumber("8801812345678", "ROCKET"), "+8801812345678");
  assert.equal(normalizeSenderNumber("008801912345678", "BKASH"), "+8801912345678");
  // Rocket 12-digit account (11-digit mobile + 1 check digit)
  assert.equal(normalizeSenderNumber("01912345678-9", "ROCKET"), "+88019123456789");
  assert.equal(normalizeSenderNumber("01912345678-9", "BKASH"), null);
  assert.equal(normalizeSenderNumber("12345", "BKASH"), null);

  // Merchant receiver numbers are recognized so they cannot be used as customer sender numbers
  assert.equal(isMerchantReceiverNumber("+8801707302038", "BKASH"), true);
  assert.equal(isMerchantReceiverNumber("+8801707302038", "NAGAD"), true);
  assert.equal(isMerchantReceiverNumber("+8801954447017", "ROCKET"), true);
  assert.equal(isMerchantReceiverNumber("+8801711223344", "BKASH"), false);

  assert.equal(
    normalizePaymentScreenshotUrl(" /uploads/mukra/payments/proof.png "),
    "/uploads/mukra/payments/proof.png",
  );
  assert.equal(
    normalizePaymentScreenshotUrl("https://res.cloudinary.com/demo/image/upload/v1/proof.jpg"),
    "https://res.cloudinary.com/demo/image/upload/v1/proof.jpg",
  );
  assert.equal(normalizePaymentScreenshotUrl("/uploads/../secret"), null);
  assert.equal(normalizePaymentScreenshotUrl("javascript:alert(1)"), null);
});

test("ISSUE-01 validation: bKash/Nagad/Rocket require senderNumber, TrxID and screenshot while COD requires none", () => {
  // COD succeeds without wallet evidence and strips any stray wallet fields
  assert.equal(paymentSchema.safeParse({ method: "COD", confirmed: true }).success, true);
  const codOrder = createOrderSchema.safeParse({
    ...baseOrderPayload,
    payment: {
      method: "COD",
      senderNumber: "01711223344",
      transactionId: "8N7A2K4LQ1",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/stale.png"),
    },
  });
  assert.equal(codOrder.success, true);
  assert.deepEqual(codOrder.data?.payment, { method: "COD" });

  // bKash without senderNumber is rejected
  const bkashNoSender = createOrderSchema.safeParse({
    ...baseOrderPayload,
    payment: {
      method: "BKASH",
      transactionId: "8N7A2K4LQ1",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash.png"),
    },
  });
  assert.equal(bkashNoSender.success, false);
  assert.ok(bkashNoSender.error.issues.some((i) => i.path.join(".") === "payment.senderNumber"));

  // Nagad without transactionId is rejected
  const nagadNoTrx = createOrderSchema.safeParse({
    ...baseOrderPayload,
    payment: {
      method: "NAGAD",
      senderNumber: "01811223344",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/nagad.png"),
    },
  });
  assert.equal(nagadNoTrx.success, false);
  assert.ok(nagadNoTrx.error.issues.some((i) => i.path.join(".") === "payment.transactionId"));

  // Rocket without screenshotUrl is rejected
  const rocketNoShot = createOrderSchema.safeParse({
    ...baseOrderPayload,
    payment: {
      method: "ROCKET",
      senderNumber: "01911223344",
      transactionId: "9876543210",
    },
  });
  assert.equal(rocketNoShot.success, false);
  assert.ok(rocketNoShot.error.issues.some((i) => i.path.join(".") === "payment.screenshotUrl"));

  // Entering MUKRA's own merchant receiver number as senderNumber is rejected
  const merchantAsSender = createOrderSchema.safeParse({
    ...baseOrderPayload,
    payment: {
      method: "BKASH",
      senderNumber: "01707302038",
      transactionId: "8N7A2K4LQ1",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash.png"),
    },
  });
  assert.equal(merchantAsSender.success, false);

  // Valid wallet evidence passes and normalizes TrxID + senderNumber
  for (const method of ["BKASH", "NAGAD", "ROCKET"] as const) {
    const valid = createOrderSchema.safeParse({
      ...baseOrderPayload,
      payment: {
        method,
        senderNumber: "01711-223344",
        transactionId: `  trx-${method.toLowerCase()}-99  `,
        screenshotUrl: `  ${paymentAuthorizationFixture(`/uploads/mukra/payments/${method}.png`)}  `,
      },
    });
    assert.equal(valid.success, true, `Expected ${method} payload to pass validation`);
    assert.equal(valid.data?.payment.senderNumber, "+8801711223344");
    assert.equal(valid.data?.payment.transactionId, `TRX-${method}-99`);
    assert.equal(
      valid.data?.payment.screenshotUrl,
      paymentAuthorizationFixture(`/uploads/mukra/payments/${method}.png`),
    );
  }
});

/* -------------------------------------------------------------------------- */
/*  3. Persistence, Hydration, Duplicate Protection & Legacy Compatibility    */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 persistence: wallet orders persist all 3 evidence fields while multiple COD orders keep NULLs", async () => {
  const fixture = seedCatalogueFixture();

  // Place two COD orders — both keep NULL wallet fields without unique-index conflict
  const cod1 = await createOrder(baseOrderPayload, {
    id: "user-1",
    name: "Ayesha Rahman",
    email: "ayesha@example.com",
  });
  const cod2 = await createOrder(baseOrderPayload, {
    id: "user-1",
    name: "Ayesha Rahman",
    email: "ayesha@example.com",
  });
  assert.equal(cod1.order.paymentTransactionId, undefined);
  assert.equal(cod2.order.paymentTransactionId, undefined);

  const codRows = fixture.rows("order");
  assert.equal(codRows.length, 2);
  assert.equal(codRows[0]?.paymentTransactionId, null);
  assert.equal(codRows[0]?.paymentSenderNumber, null);
  assert.equal(codRows[0]?.paymentRef, null);
  assert.equal(codRows[1]?.paymentTransactionId, null);

  // Place a manual wallet order with lowercase/spaced TrxID and local-format sender number
  const walletResult = await createOrder(
    {
      ...baseOrderPayload,
      payment: {
        method: "BKASH",
        senderNumber: "01711 223344",
        transactionId: "  8n7a2k4lq1 ",
        screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash-receipt.png"),
      },
    },
    { id: "user-1", name: "Ayesha Rahman", email: "ayesha@example.com" },
  );

  assert.equal(walletResult.order.status, "PENDING");
  assert.equal(walletResult.order.paymentStatus, "PENDING");
  assert.equal(walletResult.order.paymentTransactionId, "8N7A2K4LQ1");
  assert.equal(walletResult.order.paymentSenderNumber, "+8801711223344");
  assert.equal(walletResult.order.paymentRef, "/uploads/mukra/payments/bkash-receipt.png");

  // Customer hydration retains TrxID/sender but does not disclose the storage reference
  const byNumber = await findOrderByNumber(walletResult.order.orderNumber);
  assert.equal(byNumber?.paymentTransactionId, "8N7A2K4LQ1");
  assert.equal(byNumber?.paymentSenderNumber, "+8801711223344");
  assert.equal(byNumber?.paymentRef, undefined, "Customer reads must not disclose storage references");

  const customerList = await listOrdersForEmail("ayesha@example.com", "user-1");
  const hydratedWallet = customerList.orders.find(
    (entry) => entry.orderNumber === walletResult.order.orderNumber,
  );
  assert.equal(hydratedWallet?.paymentTransactionId, "8N7A2K4LQ1");
  assert.equal(hydratedWallet?.paymentSenderNumber, "+8801711223344");
  assert.equal(hydratedWallet?.paymentRef, undefined);

  // Admin serialization retains all three evidence fields
  const adminOrder = await getAdminOrder(walletResult.order.orderNumber);
  assert.equal(adminOrder.number, `#${walletResult.order.orderNumber}`);
  assert.equal(adminOrder.paymentTransactionId, "8N7A2K4LQ1");
  assert.equal(adminOrder.paymentSenderNumber, "+8801711223344");
  assert.equal(adminOrder.paymentRef, `/api/admin/orders/${walletResult.order.orderNumber}/evidence`);
});

test("ISSUE-01 replay protection: duplicate normalized TrxID returns HTTP 409 without creating a second order or deducting stock twice", async (context) => {
  const fixture = seedCatalogueFixture();

  context.mock.module("../lib/auth", {
    namedExports: {
      auth: async () => ({
        user: {
          id: "user-1",
          name: "Ayesha Rahman",
          email: "ayesha@example.com",
          role: "CUSTOMER",
        },
      }),
    },
  });
  context.mock.module("../lib/order-email", {
    namedExports: {
      sendOrderConfirmationEmail: async () => {},
    },
  });
  context.mock.module("next/cache", {
    namedExports: {
      revalidatePath: () => {},
    },
  });

  const { POST } = await loadOrdersRoute();

  // First submission with "8n7a2k4lq1" succeeds (201) and deducts 2 units (10 -> 8)
  const firstResponse = await POST(
    new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...baseOrderPayload,
        payment: {
          method: "NAGAD",
          senderNumber: "01711223344",
          transactionId: " 8n7a2k4lq1 ",
          screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/nagad-1.png"),
        },
      }),
    }),
  );
  assert.equal(firstResponse.status, 201);
  assert.equal(fixture.rows("order").length, 1);
  assert.equal(fixture.rows("productVariant")[0]?.stock, 8);

  // Second submission with same TrxID in different casing/wallet is rejected by DB unique constraint
  const duplicateResponse = await POST(
    new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...baseOrderPayload,
        payment: {
          method: "BKASH",
          senderNumber: "01899887766",
          transactionId: "8N7A2K4LQ1",
          screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash-replay.png"),
        },
      }),
    }),
  );

  assert.equal(duplicateResponse.status, 409);
  const duplicateBody = (await duplicateResponse.json()) as {
    success: boolean;
    error: string;
    code?: string;
  };
  assert.equal(duplicateBody.success, false);
  assert.equal(duplicateBody.code, "DUPLICATE_TRANSACTION_ID");
  assert.equal(duplicateBody.error, DUPLICATE_TRANSACTION_ID_MESSAGE);
  assert.doesNotMatch(duplicateBody.error, /prisma|P2002|postgres/i);

  // Zero extra order created AND stock remains 8 (transaction rolled back cleanly)
  assert.equal(fixture.rows("order").length, 1);
  assert.equal(fixture.rows("productVariant")[0]?.stock, 8);

  // Database uniqueness also rejects direct data-layer calls bypassing frontend validation
  await assert.rejects(
    () =>
      createOrder(
        {
          ...baseOrderPayload,
          payment: {
            method: "ROCKET",
            senderNumber: "+8801911223344",
            transactionId: "8n7a2k4lq1",
            screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/rocket-replay.png"),
          },
        },
        { id: "user-1", name: "Ayesha Rahman", email: "ayesha@example.com" },
      ),
    (err: unknown) => err instanceof DuplicateTransactionIdError,
  );
  assert.equal(fixture.rows("order").length, 1);
  assert.equal(fixture.rows("productVariant")[0]?.stock, 8);
});

test("ISSUE-01 P2002 disambiguation: orderNumber P2002 is never misclassified as a duplicate TrxID", async (context) => {
  assert.equal(
    isPaymentTransactionIdP2002({ code: "P2002", meta: { target: ["paymentTransactionId"] } }),
    true,
  );
  assert.equal(
    isPaymentTransactionIdP2002({
      code: "P2002",
      meta: { target: "Order_paymentTransactionId_key" },
    }),
    true,
  );
  assert.equal(
    isPaymentTransactionIdP2002({ code: "P2002", meta: { target: ["orderNumber"] } }),
    false,
  );
  assert.equal(
    isPaymentTransactionIdP2002({ code: "P2002", meta: { target: "Order_orderNumber_key" } }),
    false,
  );
  assert.equal(isPaymentTransactionIdP2002({ code: "P2002" }), false);

  seedCatalogueFixture();
  context.mock.module("../lib/auth", {
    namedExports: {
      auth: async () => ({
        user: {
          id: "user-1",
          name: "Ayesha Rahman",
          email: "ayesha@example.com",
          role: "CUSTOMER",
        },
      }),
    },
  });
  context.mock.module("../lib/data/orders", {
    namedExports: {
      DUPLICATE_TRANSACTION_ID_MESSAGE,
      OrderTransactionRetryExhaustedError,
      DuplicateTransactionIdError,
      isPaymentTransactionIdP2002,
      listOrdersForEmail,
      createOrder: async () => {
        throw Object.assign(new Error("Unique constraint failed on the fields: (`orderNumber`)"), {
          code: "P2002",
          meta: { target: ["orderNumber"] },
        });
      },
    },
  });

  const { POST } = await loadOrdersRoute();
  const response = await POST(
    new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(baseOrderPayload),
    }),
  );

  assert.equal(response.status, 503);
  const body = (await response.json()) as { error: string };
  assert.notEqual(body.error, DUPLICATE_TRANSACTION_ID_MESSAGE);
  assert.doesNotMatch(body.error, /P2002|Unique constraint/i);
});

test("ISSUE-01 legacy compatibility: pre-existing orders with NULL wallet evidence fields continue to read cleanly", async () => {
  installTestDatabase({
    order: [
      {
        id: "legacy-cuid-01",
        orderNumber: "LL-2025-10001",
        userId: "user-1",
        subtotal: 450,
        shipping: 80,
        discount: 0,
        giftWrap: 0,
        total: 530,
        status: "PENDING",
        paymentMethod: "BKASH",
        paymentStatus: "PENDING",
        paymentRef: "/uploads/mukra/payments/legacy-shot.jpg",
        paymentTransactionId: null,
        paymentSenderNumber: null,
        shippingName: "Legacy Shopper",
        shippingEmail: "legacy@example.com",
        shippingPhone: "+8801711000000",
        shippingAddress: "Mirpur 10",
        shippingCity: "Dhaka",
        shippingZip: "1216",
        shippingCountry: "Bangladesh",
        notes: null,
        trackingNumber: null,
        createdAt: new Date("2026-11-01T10:00:00Z"),
      },
    ],
  });

  const customerOrder = await findOrderByNumber("LL-2025-10001");
  assert.equal(customerOrder?.orderNumber, "LL-2025-10001");
  assert.equal(customerOrder?.paymentRef, undefined);
  assert.equal(customerOrder?.paymentTransactionId, undefined);
  assert.equal(customerOrder?.paymentSenderNumber, undefined);

  const adminOrders = await getAdminOrders();
  assert.equal(adminOrders.length, 1);
  assert.equal(adminOrders[0]?.number, "#LL-2025-10001");
  assert.equal(adminOrders[0]?.paymentRef, "/api/admin/orders/LL-2025-10001/evidence");
  assert.equal(adminOrders[0]?.paymentTransactionId, undefined);
  assert.equal(adminOrders[0]?.paymentSenderNumber, undefined);
});

/* -------------------------------------------------------------------------- */
/*  4. SQL Migration & Prisma Schema Verification                             */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 migration & schema: additive SQL preserves existing rows and enforces unique normalized TrxID", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  assert.match(schema, /paymentRef\s+String\?/);
  assert.match(schema, /paymentTransactionId\s+String\?\s+@unique/);
  assert.match(schema, /paymentSenderNumber\s+String\?/);
  assert.doesNotMatch(schema, /paymentScreenshot/);

  const sql = readFileSync("prisma/changes/20261204_order_payment_evidence.sql", "utf8");
  assert.match(sql, /BEGIN;/);
  assert.match(sql, /COMMIT;/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS %I TEXT/);
  assert.match(sql, /Duplicate non-null transaction IDs exist/);
  assert.match(sql, /Order_paymentTransactionId_normalized_chk/);
  assert.match(sql, /CREATE UNIQUE INDEX %I ON %I\.%I/);
  assert.match(sql, /mukra\.payment_evidence_schema/);
  assert.match(sql, /Incompatible existing transaction-ID index definition/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM|UPDATE "Order"/i);
});

/* -------------------------------------------------------------------------- */
/*  5. Checkout UI (Merchant Numbers, JSX Regression Fix & 409 Error UI)      */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 checkout UI: displays exact merchant numbers, fixes raw <span> strings, and surfaces HTTP 409 duplicate TrxID", async () => {
  const cartItem: CartItem = {
    lineId: "prod-jogger-Black-3T",
    productId: "prod-jogger",
    id: "prod-jogger",
    name: "Baby Jogger",
    price: 450,
    quantity: 1,
    color: "Black",
    size: "3T",
    ageRange: "2-4Y",
    imageGradient: "linear-gradient(#111, #222)",
    emoji: "👖",
    stock: 10,
    addedAt: "2026-12-04T00:00:00Z",
  };
  useCartStoreRef.setState({ items: [cartItem], itemCount: 1, total: 450 });
  useCheckoutStoreRef.setState({
    step: 2,
    completedSteps: 2,
    contact: { email: "ayesha@example.com", phone: "01711223344", marketingOptIn: false },
    shipping: {
      fullName: "Ayesha Rahman",
      address1: "House 12, Road 5",
      city: "Dhaka",
      state: "Dhaka Division",
      postalCode: "1209",
      country: "Bangladesh",
      saveAddress: false,
      method: "standard",
      giftWrap: false,
    },
    payment: {
      method: "BKASH",
      senderNumber: "01711223344",
      transactionId: "8n7a2k4lq1",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash.png"),
      confirmed: true,
    },
    coupon: null,
    couponMessage: null,
    order: null,
  });

  const originalFetch = globalThis.fetch;
  const submittedBodies: Array<Record<string, unknown>> = [];
  let returnDuplicate409 = true;

  globalThis.fetch = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    submittedBodies.push(parsed);
    if (returnDuplicate409) {
      return new Response(
        JSON.stringify({
          data: null,
          error: DUPLICATE_TRANSACTION_ID_MESSAGE,
          code: "DUPLICATE_TRANSACTION_ID",
          field: "payment.transactionId",
          success: false,
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        data: {
          id: "order-cuid-99",
          orderNumber: "LL-2026-99001",
          status: "PENDING",
          paymentStatus: "PENDING",
          paymentMethod: "ROCKET",
          paymentRef: "/uploads/mukra/payments/bkash.png",
          paymentTransactionId: "9988776655",
          paymentSenderNumber: "+8801711223344",
          subtotal: 450,
          shipping: 80,
          discount: 0,
          giftWrap: 0,
          total: 530,
          items: baseOrderPayload.items,
          customerName: "Ayesha Rahman",
          email: "ayesha@example.com",
          phone: "01711223344",
          address: "House 12, Road 5",
          city: "Dhaka",
          zip: "1209",
          country: "Bangladesh",
          estimatedDelivery: "2026-12-09T00:00:00.000Z",
          createdAt: "2026-12-04T00:00:00.000Z",
          source: "database",
        },
        error: null,
        success: true,
      }),
      { status: 201, headers: { "Content-Type": "application/json" } },
    );
  };

  const view = await mount(StepPaymentComponent);
  try {
    // bKash displays +8801707302038 and zero literal <span tags
    assert.match(view.container.textContent ?? "", /\+8801707302038/);
    assert.doesNotMatch(view.container.textContent ?? "", /\+8801954447017/);
    assert.doesNotMatch(view.container.textContent ?? "", /<span/i);
    assert.doesNotMatch(view.container.textContent ?? "", /\{orderNumber\}/);

    // Switch to Nagad -> displays +8801707302038
    const radios = [...view.container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const nagadBtn = radios.find((btn) => btn.textContent?.includes("Nagad")) ?? null;
    await clickElement(nagadBtn, "Nagad radio");
    assert.match(view.container.textContent ?? "", /\+8801707302038/);
    assert.doesNotMatch(view.container.textContent ?? "", /\+8801954447017/);

    // Switch to Rocket -> displays +8801954447017 and *322# without raw <span> tags (EN & BN)
    const rocketBtn = radios.find((btn) => btn.textContent?.includes("Rocket")) ?? null;
    await clickElement(rocketBtn, "Rocket radio");
    assert.match(view.container.textContent ?? "", /\+8801954447017/);
    assert.doesNotMatch(view.container.textContent ?? "", /\+8801707302038/);
    assert.match(view.container.textContent ?? "", /\*322#/);
    assert.doesNotMatch(view.container.textContent ?? "", /<span/i);

    await act(async () => {
      useLanguageStoreRef.setState({ language: "bn" });
    });
    assert.doesNotMatch(view.container.textContent ?? "", /<span/i);
    await act(async () => {
      useLanguageStoreRef.setState({ language: "en" });
    });

    // Re-check confirmation box after switching wallet method, then submit -> 409 duplicate error
    const checkbox = view.container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await clickElement(checkbox, "Confirm payment checkbox");

    const submitBtn = view.container.querySelector<HTMLButtonElement>('button[type="submit"]');
    await clickElement(submitBtn, "Submit for Verification");

    assert.equal(submittedBodies.length, 1);
    assert.deepEqual(submittedBodies[0]?.payment, {
      method: "ROCKET",
      senderNumber: "01711223344",
      transactionId: "8N7A2K4LQ1",
      screenshotUrl: paymentAuthorizationFixture("/uploads/mukra/payments/bkash.png"),
    });
    assert.match(
      view.container.textContent ?? "",
      /This transaction ID has already been submitted for another order\./,
    );
    assert.equal(useCartStoreRef.getState().items.length, 1, "Bag must be preserved on 409");

    // Enter a fresh TrxID and resubmit -> succeeds and populates confirmation snapshot
    returnDuplicate409 = false;
    await typeInput(view.container, "#pay-transaction", "9988776655");
    await clickElement(submitBtn, "Resubmit with fresh TrxID");

    assert.equal(submittedBodies.length, 2);
    assert.equal(
      (submittedBodies[1]?.payment as { transactionId?: string }).transactionId,
      "9988776655",
    );
    assert.equal(useCheckoutStoreRef.getState().order?.number, "LL-2026-99001");
    assert.equal(useCheckoutStoreRef.getState().order?.payment?.transactionId, "9988776655");
    assert.equal(useCheckoutStoreRef.getState().order?.payment?.senderNumber, "+8801711223344");
  } finally {
    globalThis.fetch = originalFetch;
    await view.unmount();
  }

  // Verify StepConfirmation renders the submitted TrxID and sender number
  const confirmView = await mount(StepConfirmationComponent);
  try {
    assert.match(confirmView.container.textContent ?? "", /LL-2026-99001/);
    assert.match(confirmView.container.textContent ?? "", /9988776655/);
    assert.match(confirmView.container.textContent ?? "", /\+8801711223344/);
    assert.doesNotMatch(confirmView.container.textContent ?? "", /\+8801954447017|Complete your payment/);
    assert.match(confirmView.container.textContent ?? "", /do not send the payment again/);
  } finally {
    await confirmView.unmount();
  }
});

/* -------------------------------------------------------------------------- */
/*  6. Screenshot Rendering, Admin Verification Modal & RBAC                  */
/* -------------------------------------------------------------------------- */

test("ISSUE-01 media & ScreenshotViewer: supports local /uploads + Cloudinary and replaces missing /icons/image.svg with safe fallback", async () => {
  const localProps = imageDeliveryProps("/uploads/mukra/payments/receipt.png");
  assert.equal(localProps.unoptimized, true);

  const cloudProps = imageDeliveryProps(
    "https://res.cloudinary.com/demo/image/upload/v1700000000/mukra/payments/receipt.jpg",
  );
  assert.equal(typeof cloudProps.loader, "function");

  // Missing screenshot uses inline SVG icon fallback (never /icons/image.svg)
  const fallbackView = await mount(ScreenshotViewerComponent, {
    isOpen: true,
    onClose: () => {},
    orderNumber: "#LL-2026-50001",
    paymentMethod: "bKash",
    amount: 530,
    transactionId: "8N7A2K4LQ1",
    senderNumber: "+8801711223344",
    screenshotUrl: null,
  });
  try {
    const bodyText = dom.window.document.body.textContent ?? "";
    assert.match(bodyText, /#LL-2026-50001/);
    assert.match(bodyText, /8N7A2K4LQ1/);
    assert.match(bodyText, /\+8801711223344/);
    assert.match(bodyText, /No screenshot available/);
    assert.equal(
      dom.window.document.body.querySelector('img[src*="image.svg"]'),
      null,
      "Must never reference missing /icons/image.svg",
    );
  } finally {
    await fallbackView.unmount();
  }

  // Valid screenshot renders <img> and falls back cleanly on image load error
  const liveView = await mount(ScreenshotViewerComponent, {
    isOpen: true,
    onClose: () => {},
    orderNumber: "#LL-2026-50002",
    transactionId: "NAGAD778899",
    senderNumber: "+8801811223344",
    screenshotUrl: "/uploads/mukra/payments/nagad-proof.png",
  });
  try {
    const img = document.body.querySelector<HTMLImageElement>(
      'img[alt*="LL-2026-50002"]',
    );
    assert.ok(
      img,
      `Expected uploaded screenshot <img> to render, got HTML: ${document.body.innerHTML.slice(0, 400)}`,
    );
    assert.match(img.getAttribute("src") ?? "", /\/api\/admin\/orders\/LL-2026-50002\/evidence/);

    await act(async () => {
      img.dispatchEvent(new dom.window.Event("error"));
    });
    assert.match(dom.window.document.body.textContent ?? "", /No screenshot available/);
  } finally {
    await liveView.unmount();
  }
});

test("ISSUE-01 AdminOrdersPage: binds ScreenshotViewer to verifyingOrderId (not activeOrderId) and enables verify for pending bKash/Nagad/Rocket only", async (context) => {
  seedCatalogueFixture();

  const makeAdminOrder = (
    id: string,
    orderNumber: string,
    paymentMethod: "BKASH" | "NAGAD" | "ROCKET" | "COD",
    paymentStatus: "PENDING" | "PAID" | "UNPAID",
    trxId: string | null,
    sender: string | null,
    screenshot: string | null,
  ): AdminOrder =>
    toAdminOrder({
      id,
      orderNumber,
      status: paymentMethod === "COD" ? "CONFIRMED" : paymentStatus === "PAID" ? "CONFIRMED" : "PENDING",
      paymentStatus,
      paymentMethod,
      paymentRef: screenshot,
      paymentTransactionId: trxId,
      paymentSenderNumber: sender,
      subtotal: 450,
      shipping: 80,
      discount: 0,
      giftWrap: 0,
      total: 530,
      shippingName: "Ayesha Rahman",
      shippingEmail: "ayesha@example.com",
      shippingPhone: "+8801711223344",
      shippingAddress: "Dhanmondi",
      shippingCity: "Dhaka",
      shippingZip: "1209",
      shippingCountry: "Bangladesh",
      notes: null,
      trackingNumber: null,
      createdAt: "2026-12-04T10:00:00.000Z",
      items: [],
    });

  const orders: AdminOrder[] = [
    makeAdminOrder(
      "cuid-bkash-pending",
      "LL-2026-10001",
      "BKASH",
      "PENDING",
      "BKASH11111",
      "+8801711111111",
      "/uploads/mukra/payments/bkash-1.png",
    ),
    makeAdminOrder(
      "cuid-nagad-pending",
      "LL-2026-10002",
      "NAGAD",
      "PENDING",
      "NAGAD22222",
      "+8801822222222",
      "https://res.cloudinary.com/demo/image/upload/v1/mukra/payments/nagad-2.jpg",
    ),
    makeAdminOrder(
      "cuid-rocket-pending",
      "LL-2026-10003",
      "ROCKET",
      "PENDING",
      "ROCKET33333",
      "+8801933333333",
      "/uploads/mukra/payments/rocket-3.png",
    ),
    makeAdminOrder("cuid-cod-unpaid", "LL-2026-10004", "COD", "UNPAID", null, null, null),
    makeAdminOrder(
      "cuid-bkash-paid",
      "LL-2026-10005",
      "BKASH",
      "PAID",
      "BKASH55555",
      "+8801755555555",
      "/uploads/mukra/payments/bkash-5.png",
    ),
  ];

  useAdminStoreRef.setState({ orders });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: orders, source: "database", error: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });

  const view = await mount(AdminOrdersPageComponent);
  try {
    // Verify button exists for all 3 pending wallet orders, and NOT for COD or already-PAID bKash
    assert.ok(
      view.container.querySelector('button[aria-label="Verify payment for #LL-2026-10001"]'),
    );
    assert.ok(
      view.container.querySelector('button[aria-label="Verify payment for #LL-2026-10002"]'),
    );
    assert.ok(
      view.container.querySelector('button[aria-label="Verify payment for #LL-2026-10003"]'),
    );
    assert.equal(
      view.container.querySelector('button[aria-label="Verify payment for #LL-2026-10004"]'),
      null,
    );
    assert.equal(
      view.container.querySelector('button[aria-label="Verify payment for #LL-2026-10005"]'),
      null,
    );

    // Click Verify on the Nagad order directly from the table (activeOrderId is still null!)
    const verifyNagadBtn = view.container.querySelector(
      'button[aria-label="Verify payment for #LL-2026-10002"]',
    );
    await clickElement(verifyNagadBtn, "Verify payment for Nagad order");

    const dialogText = dom.window.document.body.textContent ?? "";
    assert.match(dialogText, /#LL-2026-10002/, "Must show real order number");
    assert.doesNotMatch(dialogText, /LL-00000/, "Must never show fabricated LL-00000");
    assert.doesNotMatch(dialogText, /cuid-nagad-pending/, "Must never show internal CUID");
    assert.match(dialogText, /NAGAD22222/, "Must show customer TrxID");
    assert.match(dialogText, /\+8801822222222/, "Must show customer sender number");
    assert.ok(
      dom.window.document.body.querySelector('img[alt*="LL-2026-10002"]'),
      "Must render the selected order's Cloudinary screenshot",
    );
  } finally {
    globalThis.fetch = originalFetch;
    context.mock.restoreAll();
    await view.unmount();
  }
});

test("ISSUE-01 admin decisions & RBAC: enforces orders:write and transitions pending wallet + COD orders accurately", async (context) => {
  const fixture = installTestDatabase({
    order: [
      {
        id: "ord-wallet-1",
        orderNumber: "LL-2026-70001",
        userId: "user-1",
        subtotal: 450,
        shipping: 80,
        discount: 0,
        giftWrap: 0,
        total: 530,
        status: "PENDING",
        paymentMethod: "BKASH",
        paymentStatus: "PENDING",
        paymentRef: "/uploads/mukra/payments/bk1.png",
        paymentTransactionId: "BK70001ABC",
        paymentSenderNumber: "+8801711223344",
        shippingName: "Ayesha Rahman",
        shippingEmail: "ayesha@example.com",
        shippingPhone: "+8801711223344",
        shippingAddress: "Dhanmondi",
        shippingCity: "Dhaka",
        shippingZip: "1209",
        shippingCountry: "Bangladesh",
        notes: null,
        trackingNumber: null,
        createdAt: new Date("2026-12-04T10:00:00Z"),
      },
      {
        id: "ord-wallet-2",
        orderNumber: "LL-2026-70002",
        userId: "user-1",
        subtotal: 450,
        shipping: 80,
        discount: 0,
        giftWrap: 0,
        total: 530,
        status: "PENDING",
        paymentMethod: "ROCKET",
        paymentStatus: "PENDING",
        paymentRef: "/uploads/mukra/payments/rk2.png",
        paymentTransactionId: "RK70002XYZ",
        paymentSenderNumber: "+8801911223344",
        shippingName: "Ayesha Rahman",
        shippingEmail: "ayesha@example.com",
        shippingPhone: "+8801711223344",
        shippingAddress: "Dhanmondi",
        shippingCity: "Dhaka",
        shippingZip: "1209",
        shippingCountry: "Bangladesh",
        notes: null,
        trackingNumber: null,
        createdAt: new Date("2026-12-04T10:05:00Z"),
      },
      {
        id: "ord-cod-3",
        orderNumber: "LL-2026-70003",
        userId: "user-1",
        subtotal: 450,
        shipping: 80,
        discount: 0,
        giftWrap: 0,
        total: 530,
        status: "CONFIRMED",
        paymentMethod: "COD",
        paymentStatus: "UNPAID",
        paymentRef: null,
        paymentTransactionId: null,
        paymentSenderNumber: null,
        shippingName: "Ayesha Rahman",
        shippingEmail: "ayesha@example.com",
        shippingPhone: "+8801711223344",
        shippingAddress: "Dhanmondi",
        shippingCity: "Dhaka",
        shippingZip: "1209",
        shippingCountry: "Bangladesh",
        notes: null,
        trackingNumber: null,
        createdAt: new Date("2026-12-04T10:10:00Z"),
      },
    ],
  });

  context.mock.module("next/cache", {
    namedExports: {
      revalidatePath: () => {},
    },
  });

  type GateResult =
    | { ok: false; reason: "unauthenticated" | "forbidden"; message: string }
    | {
        ok: true;
        user: { id: string; name: string; email: string; role: "SUPPORT_MANAGER" };
      };
  let currentGate: GateResult = {
    ok: false,
    reason: "unauthenticated",
    message: "Sign in to continue",
  };

  context.mock.module("../lib/auth", {
    namedExports: {
      requireActionRole: async () => currentGate,
    },
  });
  const paymentRoute = await loadAdminPaymentRoute();
  const actions = await loadAdminActions();

  // 1. Unauthenticated caller rejected (401 on API route, ok: false on Server Action)
  const unauthRes = await paymentRoute.PATCH(
    new NextRequest("http://localhost:3000/api/admin/orders/LL-2026-70001/payment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    }),
    { params: Promise.resolve({ orderNumber: "LL-2026-70001" }) },
  );
  assert.equal(unauthRes.status, 401);

  const unauthAction = await actions.decidePaymentAction("#LL-2026-70001", "approve");
  assert.equal(unauthAction.ok, false);
  assert.equal(fixture.rows("order")[0]?.paymentStatus, "PENDING");

  // 2. Unauthorized role (INVENTORY_MANAGER lacks orders:write) rejected with 403
  currentGate = {
    ok: false,
    reason: "forbidden",
    message: "You do not have permission to update orders",
  };

  const forbiddenRes = await paymentRoute.PATCH(
    new NextRequest("http://localhost:3000/api/admin/orders/LL-2026-70001/payment", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    }),
    { params: Promise.resolve({ orderNumber: "LL-2026-70001" }) },
  );
  assert.equal(forbiddenRes.status, 403);
  assert.equal((await actions.decidePaymentAction("#LL-2026-70001", "approve")).ok, false);

  // 3. Authorized SUPPORT_MANAGER approves bKash order -> CONFIRMED + PAID (preserving evidence!)
  currentGate = {
    ok: true,
    user: {
      id: "support-1",
      name: "Support Staff",
      email: "support@mukra.com",
      role: "SUPPORT_MANAGER",
    },
  };

  const approved = await actions.decidePaymentAction("#LL-2026-70001", "approve");
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.data?.status, "confirmed");
    assert.equal(approved.data?.paymentStatus, "PAID");
    assert.equal(approved.data?.paymentTransactionId, "BK70001ABC");
    assert.equal(approved.data?.paymentSenderNumber, "+8801711223344");
    assert.equal(approved.data?.paymentRef, "/api/admin/orders/LL-2026-70001/evidence");
  }

  // 4. Reject Rocket order -> CANCELLED + FAILED
  const rejected = await actions.decidePaymentAction("#LL-2026-70002", "reject");
  assert.equal(rejected.ok, true);
  if (rejected.ok) {
    assert.equal(rejected.data?.status, "cancelled");
    assert.equal(rejected.data?.paymentStatus, "FAILED");
  }

  // 5. COD collect-cash workflow remains intact -> DELIVERED + PAID
  const codCollected = await decideAdminManualPayment("LL-2026-70003", "collect-cash");
  assert.equal(codCollected.status, "delivered");
  assert.equal(codCollected.paymentStatus, "PAID");
});

test("ISSUE-01 OrderDetailSheet: displays TrxID, senderNumber, screenshot toggle and legacy 'Not recorded' fallback", async () => {
  const walletOrder = toAdminOrder({
    id: "cuid-sheet-1",
    orderNumber: "LL-2026-88001",
    status: "PENDING",
    paymentStatus: "PENDING",
    paymentMethod: "ROCKET",
    paymentRef: "/uploads/mukra/payments/rocket-sheet.png",
    paymentTransactionId: "RK88001ZZZ",
    paymentSenderNumber: "+8801911223344",
    subtotal: 450,
    shipping: 80,
    discount: 0,
    giftWrap: 0,
    total: 530,
    shippingName: "Ayesha Rahman",
    shippingEmail: "ayesha@example.com",
    shippingPhone: "+8801711223344",
    shippingAddress: "Dhanmondi",
    shippingCity: "Dhaka",
    shippingZip: "1209",
    shippingCountry: "Bangladesh",
    notes: null,
    trackingNumber: null,
    createdAt: "2026-12-04T10:00:00.000Z",
    items: [],
  });
  const legacyOrder = toAdminOrder({
    id: "cuid-sheet-legacy",
    orderNumber: "LL-2025-10099",
    status: "PENDING",
    paymentStatus: "PENDING",
    paymentMethod: "BKASH",
    paymentRef: null,
    paymentTransactionId: null,
    paymentSenderNumber: null,
    subtotal: 450,
    shipping: 80,
    discount: 0,
    giftWrap: 0,
    total: 530,
    shippingName: "Legacy Customer",
    shippingEmail: "legacy@example.com",
    shippingPhone: "+8801711000000",
    shippingAddress: "Uttara",
    shippingCity: "Dhaka",
    shippingZip: "1230",
    shippingCountry: "Bangladesh",
    notes: null,
    trackingNumber: null,
    createdAt: "2026-11-01T10:00:00.000Z",
    items: [],
  });

  useAdminStoreRef.setState({ orders: [walletOrder, legacyOrder] });

  const sheetView = await mount(OrderDetailSheetComponent, {
    orderId: "cuid-sheet-1",
    onOpenChange: () => {},
  });
  try {
    const text = dom.window.document.body.textContent ?? "";
    assert.match(text, /#LL-2026-88001/);
    assert.match(text, /RK88001ZZZ/);
    assert.match(text, /\+8801911223344/);
    assert.match(text, /View Payment Screenshot/);
    assert.match(text, /Verify Payment/);
    assert.match(text, /Reject/);

    // Switch to legacy pre-ISSUE-01 order -> renders "Not recorded" cleanly without throwing
    await sheetView.rerender({ orderId: "cuid-sheet-legacy", onOpenChange: () => {} });
    const legacyText = dom.window.document.body.textContent ?? "";
    assert.match(legacyText, /#LL-2025-10099/);
    assert.match(legacyText, /Not recorded/);
  } finally {
    await sheetView.unmount();
  }
});


/* Review fixes F-01..F-06. These are isolated contract/UI tests, NOT a live DB run. */
test("F-01 configuration: defaults, valid overrides, malformed/quoted/empty entries and conflicts", () => {
  for (const method of ["BKASH", "NAGAD", "ROCKET"] as const) {
    assert.deepEqual(resolveMerchantWalletNumbers(method, {}), DEFAULT_PAYMENT_NUMBERS[method]);
    assert.deepEqual(resolveMerchantWalletNumbers(method, { publicRaw: "01711223344,01811223344" }),
      ["+8801711223344", "+8801811223344"]);
    assert.deepEqual(resolveMerchantWalletNumbers(method, { serverRaw: "+8801711223344" }), ["+8801711223344"]);
    assert.deepEqual(resolveMerchantWalletNumbers(method, { serverRaw: "01711223344", publicRaw: "+8801711223344" }), ["+8801711223344"]);
    for (const bad of ["", "  ", '"01711223344"', "'01711223344'", "01711223344,", ",01711223344", "01711223344,,01811223344", "01711223344,bad", "123456", "01211223344", "01711223344\n", "((01711223344))", "01711+223344"]) {
      assert.deepEqual(resolveMerchantWalletNumbers(method, { serverRaw: bad, publicRaw: "01711223344" }), DEFAULT_PAYMENT_NUMBERS[method], bad);
      assert.deepEqual(resolveMerchantWalletNumbers(method, { publicRaw: bad }), DEFAULT_PAYMENT_NUMBERS[method], bad);
    }
    assert.deepEqual(resolveMerchantWalletNumbers(method, { serverRaw: "01711223344", publicRaw: "01811223344" }), DEFAULT_PAYMENT_NUMBERS[method]);
  }
});

test("F-01 parity: server-only resolved numbers hydrate the client and sender validation identically", () => {
  const authoritative = {
    BKASH: resolveMerchantWalletNumbers("BKASH", { serverRaw: "01711223344" }),
    NAGAD: resolveMerchantWalletNumbers("NAGAD", { serverRaw: "01811223344" }),
    ROCKET: resolveMerchantWalletNumbers("ROCKET", { serverRaw: "019112233449" }),
  };
  try {
    setHydratedPaymentNumbers(authoritative);
    assert.deepEqual(getPaymentNumbers(), authoritative);
    assert.deepEqual(PAYMENT_METHODS.BKASH.numbers, authoritative.BKASH);
    assert.equal(isMerchantReceiverNumber("+8801711223344", "BKASH"), true);
    const config = readFileSync("lib/config.ts", "utf8");
    for (const method of ["BKASH", "NAGAD", "ROCKET"]) {
      assert.ok(config.includes(`process.env.NEXT_PUBLIC_PAYMENT_${method}_NUMBERS`));
    }
    assert.match(readFileSync("app/(shop)/checkout/page.tsx", "utf8"), /merchantNumbers=/);
  } finally { setHydratedPaymentNumbers(null); }
});

test("F-02 allowlist: legitimate local and Cloudinary images; reject hostile URLs and cloud mismatch", () => {
  for (const local of ["receipt.jpg", "receipt.jpeg", "proof_123-xyz.PNG", "proof.webp"]) {
    const url = `/uploads/mukra/payments/${local}`;
    assert.equal(normalizePaymentScreenshotUrl(url), url);
  }
  for (const ext of ["png", "jpg", "jpeg", "webp", "avif", "gif"]) {
    const url = `https://res.cloudinary.com/approved/image/upload/f_auto,q_auto/v123/mukra/payments/proof.${ext}`;
    assert.equal(normalizePaymentScreenshotUrl(url, "approved"), url);
    assert.equal(normalizePaymentScreenshotUrl(url, "other"), null);
  }
  for (const bad of [
    "https://evil.example/proof.jpg", "http://res.cloudinary.com/demo/image/upload/proof.jpg",
    "javascript:alert(1)", "data:image/png;base64,abc", "//evil.example/proof.png",
    "/uploads/other/proof.png", "/uploads/mukra/payments/../proof.png",
    "/uploads/mukra/payments/%2e%2e/proof.png", "/uploads/mukra/payments/%252e%252e.png",
    "/uploads/mukra/payments/a%2fb.png", "/uploads/mukra/payments/a.svg",
    "/uploads/mukra/payments/a.png?x=1", "/uploads/mukra/payments/a.png#frag",
    "https://res.cloudinary.com/demo/image/upload/../proof.jpg",
    "https://res.cloudinary.com/demo/image/upload/%2e%2e/proof.jpg",
    "https://res.cloudinary.com/demo/image/upload/%252e%252e/proof.jpg",
    "https://res.cloudinary.com/demo/video/upload/proof.jpg",
    "https://res.cloudinary.com/demo/raw/upload/proof.jpg",
    "https://res.cloudinary.com/demo/image/upload/proof.svg",
    "https://res.cloudinary.com.evil.example/demo/image/upload/proof.jpg",
    "https://user@res.cloudinary.com/demo/image/upload/proof.jpg",
    "https://res.cloudinary.com/demo/image/upload/proof.jpg#fragment",
    "https://res.cloudinary.com/demo/image/upload/proof%ZZ.jpg", "https://[bad",
  ]) assert.equal(normalizePaymentScreenshotUrl(bad, null), null, bad);
});

test("F-02 UI: untrusted screenshot renders neither an image nor Open full size", async () => {
  const view = await mount(ScreenshotViewerComponent, { isOpen: true, onClose() {}, orderNumber: "UNTRUSTED", screenshotUrl: "https://evil.example/proof.png" });
  try {
    assert.equal(document.body.querySelector('a[target="_blank"]'), null);
    assert.equal(document.body.querySelector('img[alt*="UNTRUSTED"]'), null);
  } finally { await view.unmount(); }
});

const reviewUser = { id: "user-1", name: "Ayesha Rahman", email: "ayesha@example.com" };
function walletPayload(transactionId = "REVIEW123"): CreateOrderInput {
  return { ...baseOrderPayload, payment: { method: "BKASH", senderNumber: "01711223344", transactionId, screenshotUrl: paymentAuthorizationFixture(`/uploads/mukra/payments/${randomUUID()}.png`) } };
}

test("F-05 direct createOrder: require and normalize evidence for every wallet; reject merchant senders", async () => {
  const fixture = seedCatalogueFixture();
  for (const method of ["BKASH", "NAGAD", "ROCKET"] as const) {
    for (const field of ["senderNumber", "transactionId", "screenshotUrl"] as const) {
      const input = walletPayload(); input.payment.method = method;
      delete input.payment[field];
      await assert.rejects(createOrder(input, reviewUser));
    }
    const ownNumber = DEFAULT_PAYMENT_NUMBERS[method][0];
    await assert.rejects(createOrder({ ...walletPayload(), payment: { ...walletPayload().payment, method, senderNumber: ownNumber } }, reviewUser), /sender number/);
    await assert.rejects(createOrder({ ...walletPayload(), payment: { ...walletPayload().payment, method, screenshotUrl: "https://evil.example/proof.png" } }, reviewUser), /screenshot/);
    const valid = walletPayload(`  review-${method.toLowerCase()} `); valid.payment.method = method;
    const result = await createOrder(valid, reviewUser);
    assert.equal(result.order.paymentTransactionId, `REVIEW-${method}`);
    assert.equal(result.order.paymentSenderNumber, "+8801711223344");
  }
  assert.equal(fixture.rows("order").length, 3);
  assert.equal(fixture.rows("productVariant")[0]?.stock, 4);
});

test("F-05 direct COD: discard supplied wallet evidence and persist NULL", async () => {
  const fixture = seedCatalogueFixture();
  const input = walletPayload(); input.payment.method = "COD";
  await createOrder(input, reviewUser);
  for (const field of ["paymentSenderNumber", "paymentTransactionId", "paymentRef"]) assert.equal(fixture.rows("order")[0]?.[field], null);
});

test("F-05 Prisma metadata: empty targets, nested/cyclic adapter errors and unrelated constraints", () => {
  for (const meta of [
    { target: [], constraint: "Order_paymentTransactionId_key" },
    { target: [], driverAdapterError: { cause: { constraint: "Order_paymentTransactionId_key" } } },
    { target: [], driverAdapterError: { cause: { constraint: { fields: ["paymentTransactionId"] } } } },
  ]) assert.equal(isPaymentTransactionIdP2002({ code: "P2002", meta }), true);
  assert.equal(isPaymentTransactionIdP2002({ code: "P2002", meta: { target: [] }, message: 'Unique constraint failed on paymentTransactionId' }), true);
  const cyclic: { cause?: unknown } = {}; cyclic.cause = cyclic;
  assert.equal(isPaymentTransactionIdP2002({ code: "P2002", meta: { target: [], driverAdapterError: cyclic } }), false);
  assert.equal(isPaymentTransactionIdP2002({ code: "P2002", meta: { target: [], constraint: "Order_orderNumber_key" } }), false);
  assert.equal(isPaymentTransactionIdP2002({ code: "P2003", meta: { constraint: "Order_paymentTransactionId_key" } }), false);
});

// This fixture queues whole transactions, snapshots state, enforces uniqueness,
// and rolls back failed work. It models a serializable outcome, not PostgreSQL's
// actual overlapping row/index locks or isolation scheduling. Production replay
// protection relies on the unapplied reviewed unique index + atomic stock writes;
// a real PostgreSQL concurrency run remains required before migration approval.
for (const same of [true, false]) {
  test(`F-06 concurrent Promise.all: ${same ? "same" : "distinct"} TrxIDs, persisted orders and stock`, async () => {
    const fixture = seedCatalogueFixture();
    const results = await Promise.all(["CONCURRENT1", same ? " concurrent1 " : "CONCURRENT2"].map(async (trx) => {
      try { return await createOrder(walletPayload(trx), reviewUser); }
      catch (error) { return error; }
    }));
    const failures = results.filter((result) => result instanceof DuplicateTransactionIdError);
    assert.equal(failures.length, same ? 1 : 0);
    assert.equal(results.filter((result) => !!result && typeof result === "object" && "order" in result).length, same ? 1 : 2);
    assert.equal(fixture.rows("order").length, same ? 1 : 2);
    assert.equal(fixture.rows("product")[0]?.stock, 10, "Variant-backed stock must not also deduct the parent stock");
    assert.equal(fixture.rows("productVariant")[0]?.stock, same ? 8 : 6);
    assert.equal(fixture.rows("orderItem").length, same ? 1 : 2);
  });
}

test("F-03 atomic decisions: concurrent approve/reject has one winner; stale/method/status conflicts", async () => {
  const fixture = seedCatalogueFixture();
  const { order } = await createOrder(walletPayload(), reviewUser);
  const results = await Promise.all([
    decideAdminManualPayment(order.orderNumber, "approve").catch((error) => error),
    resolveManualPayment(order.orderNumber, "reject").catch((error) => error),
  ]);
  assert.equal(results.filter((result) => result instanceof PaymentDecisionConflictError).length, 1);
  await assert.rejects(resolveManualPayment(order.orderNumber, "approve"), PaymentDecisionConflictError);
  await assert.rejects(markCashCollected(order.orderNumber), PaymentDecisionConflictError);
  const cod = await createOrder(baseOrderPayload, reviewUser);
  await assert.rejects(decideAdminManualPayment(cod.order.orderNumber, "approve"), PaymentDecisionConflictError);
  await markCashCollected(cod.order.orderNumber);
  await assert.rejects(decideAdminManualPayment(cod.order.orderNumber, "collect-cash"), PaymentDecisionConflictError);
  for (const status of ["CANCELLED", "REFUNDED", "DELIVERED"]) {
    await fixture.db.order.update({ where: { orderNumber: order.orderNumber }, data: { status, paymentStatus: "PENDING" } });
    await assert.rejects(resolveManualPayment(order.orderNumber, "reject"), PaymentDecisionConflictError);
  }
});

test("F-03 API: stale and wrong-method actions return 409 without bypassing RBAC", async (context) => {
  seedCatalogueFixture();
  const { order } = await createOrder(walletPayload(), reviewUser);
  context.mock.module("../lib/auth", { namedExports: { requireActionRole: async () => ({ ok: true, user: { ...reviewUser, role: "ADMIN" } }) } });
  const route = await loadAdminPaymentRoute();
  const request = (action: string) => route.PATCH(new NextRequest("http://localhost/api/admin/orders/payment", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }), { params: Promise.resolve({ orderNumber: order.orderNumber }) });
  assert.equal((await request("collect-cash")).status, 409);
  assert.equal((await request("approve")).status, 200);
  assert.equal((await request("reject")).status, 409);
});

test("F-03 UI: Reject requires confirmation and synchronous lock blocks repeated decisions", async () => {
  let decisions = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const view = await mount(ScreenshotViewerComponent, { isOpen: true, onClose() {}, orderNumber: "CONFIRM", onReject: async () => { decisions++; await pending; } });
  try {
    await clickElement(Array.from(document.body.querySelectorAll("button")).find((button) => button.textContent === "Reject") ?? null, "Reject");
    assert.equal(decisions, 0);
    assert.match(document.body.textContent ?? "", /Reject this payment\?/);
    const confirm = Array.from(document.body.querySelectorAll("button")).find((button) => button.textContent === "Reject payment");
    assert.ok(confirm);
    await act(async () => { confirm.click(); confirm.click(); });
    assert.equal(decisions, 1);
  } finally { await act(async () => { release(); await pending; }); await view.unmount(); }
});

test("F-04 COD rapid click/Enter submissions: one request, Back disabled, lock resets after failure", async () => {
  useCartStoreRef.setState({ items: [{ productId: "prod-jogger", name: "Jogger", color: "Black", size: "3T", quantity: 1, price: 450 } as CartItem] });
  useCheckoutStoreRef.setState({ payment: { method: "COD", confirmed: true }, order: null });
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  globalThis.fetch = async () => { calls++; await pending; return new Response(JSON.stringify({ error: "Retry safely" }), { status: 500 }); };
  const view = await mount(StepPaymentComponent);
  try {
    const form = view.container.querySelector("form")!;
    await act(async () => {
      for (let i = 0; i < 5; i++) form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    });
    assert.equal(calls, 1);
    const back = Array.from(view.container.querySelectorAll("button")).find((button) => /Back/.test(button.textContent ?? ""));
    assert.equal(back?.disabled, true);
    await act(async () => { release(); await pending; });
    assert.equal(back?.disabled, false);
    await act(async () => { form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
    assert.equal(calls, 2);
  } finally { release(); globalThis.fetch = originalFetch; await view.unmount(); }
});

test("F-06 SQL constraint matches application TrxID boundary/character rules (unexecuted SQL)", () => {
  const sql = readFileSync("prisma/changes/20261204_order_payment_evidence.sql", "utf8");
  assert.equal(sql.split("^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$").length - 1, 2);
  for (const value of ["ABCD1", "A".repeat(32), "A---Z"]) assert.ok(normalizeTransactionId(value));
  for (const value of ["ABCD", "A".repeat(33), "ABC_D", "AB CD", "-ABCD", "ABCD-"]) assert.equal(normalizeTransactionId(value), null);
});

test("F-02 local compatibility: canonical allowlisted URL serves the existing payment file", async () => {
  const { mkdir, writeFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { UPLOAD_ROOT } = await import("../lib/uploads");
  const { readLocalPaymentEvidence } = await import("../lib/payment-evidence-server");
  const filename = `issue01-review-${process.pid}.png`;
  const filePath = join(UPLOAD_ROOT, "payments", filename);
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  await mkdir(join(UPLOAD_ROOT, "payments"), { recursive: true });
  await writeFile(filePath, bytes);
  try {
    const result = await readLocalPaymentEvidence(filename);
    assert.deepEqual(result.bytes, bytes);
    const fixture = seedCatalogueFixture();
    const { order } = await createOrder(walletPayload(), reviewUser);
    await fixture.db.order.update({ where: { orderNumber: order.orderNumber }, data: { paymentRef: `/uploads/payments/${filename}` } });
    const admin = await getAdminOrder(order.orderNumber);
    assert.equal(admin.paymentRef, `/api/admin/orders/${order.orderNumber}/evidence`);
    assert.equal(fixture.rows("order")[0]?.paymentRef, `/uploads/payments/${filename}`, "Serialization must not rewrite database evidence");
  } finally { await rm(filePath, { force: true }); }
});

test("F-01/F-02 server runtime resolution: authoritative env values and configured Cloudinary boundary", () => {
  const previousWindow = globalThis.window;
  const keys = ["PAYMENT_BKASH_NUMBERS", "NEXT_PUBLIC_PAYMENT_BKASH_NUMBERS", "CLOUDINARY_CLOUD_NAME", "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME"];
  const previous = keys.map((key) => process.env[key]);
  try {
    Reflect.deleteProperty(globalThis, "window");
    process.env.PAYMENT_BKASH_NUMBERS = "01711223344";
    delete process.env.NEXT_PUBLIC_PAYMENT_BKASH_NUMBERS;
    const serverNumbers = getPaymentNumbers();
    assert.deepEqual(serverNumbers.BKASH, ["+8801711223344"]);
    process.env.CLOUDINARY_CLOUD_NAME = "approved";
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "different";
    assert.ok(normalizePaymentScreenshotUrl("https://res.cloudinary.com/different/image/upload/proof.png"), "Shared forms perform structural checks, not environment-dependent policy");
    assert.ok(normalizePaymentScreenshotUrl("https://res.cloudinary.com/approved/image/upload/proof.png"));
    Object.assign(globalThis, { window: previousWindow });
    setHydratedPaymentNumbers(serverNumbers);
    assert.deepEqual(getPaymentNumbers(), serverNumbers);
    assert.ok(normalizePaymentScreenshotUrl("https://res.cloudinary.com/approved/image/upload/proof.png"), "Browser structural acceptance is identical to server structural acceptance");
  } finally {
    Object.assign(globalThis, { window: previousWindow });
    setHydratedPaymentNumbers(null);
    keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; });
  }
});

// PR #54: dependency-backed UI tests. Deferred fetch deliberately ignores abort.
for (const scenario of ["remove", "replace", "out-of-order", "failure-after-remove", "unmount"] as const) {
  test(`M3 UI: ${scenario} invalidates stale upload completions`, async () => {
    useCheckoutStoreRef.setState({ payment: { method: "BKASH", senderNumber: "01711223344", transactionId: "RACE12345", confirmed: true }, order: null });
    const oldFetch = globalThis.fetch;
    const oldCreate = URL.createObjectURL;
    const oldRevoke = URL.revokeObjectURL;
    const revoked: string[] = [];
    let serial = 0;
    URL.createObjectURL = () => `blob:race-${++serial}`;
    URL.revokeObjectURL = (url) => { revoked.push(url); };
    const pending: Array<{ resolve: (response: Response) => void; reject: (error: Error) => void; signal?: AbortSignal | null }> = [];
    globalThis.fetch = async (_url, init) => new Promise<Response>((resolve, reject) => {
      pending.push({ resolve, reject, signal: init?.signal });
    });
    const view = await mount(StepPaymentComponent);
    let unmounted = false;
    const select = async () => {
      const input = view.container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { configurable: true, value: [new File(["png"], "proof.png", { type: "image/png" })] });
      await act(async () => { input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    };
    const finish = async (index: number) => {
      await act(async () => {
        pending[index]!.resolve(new Response(JSON.stringify({ data: { url: paymentAuthorizationFixture(`/uploads/mukra/payments/race-${index}.png`), provider: "local" } }), { status: 201 }));
      });
    };
    try {
      await select(); assert.equal(pending.length, 1);
      if (scenario === "unmount") {
        await view.unmount(); unmounted = true;
        assert.equal(pending[0]!.signal?.aborted, true);
        await finish(0); assert.ok(revoked.includes("blob:race-1"));
      } else if (scenario === "remove" || scenario === "failure-after-remove") {
        await clickElement(view.container.querySelector('button[aria-label="Remove screenshot"]'), "Remove screenshot");
        assert.equal(pending[0]!.signal?.aborted, true);
        if (scenario === "remove") await finish(0);
        else await act(async () => { pending[0]!.reject(new Error("late failure")); });
        assert.equal(view.container.querySelector('img[alt="Payment screenshot preview"]'), null);
        assert.doesNotMatch(view.container.textContent ?? "", /Payment evidence uploaded/);
      } else {
        await select(); assert.equal(pending.length, 2);
        assert.equal(pending[0]!.signal?.aborted, true);
        if (scenario === "replace") {
          await finish(0);
          assert.match(view.container.textContent ?? "", /Replace screenshot/);
          await finish(1);
        } else { await finish(1); await finish(0); }
        const img = view.container.querySelector<HTMLImageElement>('img[alt="Payment screenshot preview"]');
        assert.equal(img?.getAttribute("src"), "blob:race-2");
        assert.ok(revoked.includes("blob:race-1"));
      }
    } finally {
      if (!unmounted) await view.unmount();
      globalThis.fetch = oldFetch; URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke;
    }
  });
}

for (const method of ["BKASH", "NAGAD", "ROCKET", "COD"] as const) {
  for (const status of ["UNPAID", "PENDING", "PAID", "FAILED", "REFUNDED"] as const) {
    for (const evidence of [false, true]) {
      test(`M4 confirmation: ${method}/${status}/evidence=${evidence}`, async () => {
        const existing = {
          number: "LL-2026-54321", email: "test@example.invalid", placedAt: "2026-12-04T00:00:00.000Z",
          estimatedDelivery: "2026-12-09T00:00:00.000Z", items: [],
          totals: { subtotal: 450, shipping: 80, giftWrap: 0, discount: 0, total: 530 },
        };
        const secret = "payment-evidence:v1.PRIVATE-STORAGE-REFERENCE";
        useCheckoutStoreRef.setState({ order: { ...existing, payment: { method, status, reference: existing.number, ...(evidence ? { screenshotUrl: secret } : {}) } } });
        const view = await mount(StepConfirmationComponent);
        try {
          const text = view.container.textContent ?? "";
          assert.doesNotMatch(text, /PRIVATE-STORAGE-REFERENCE/);
          assert.equal(view.container.querySelector("img"), null);
          if (method === "COD") assert.match(text, /cash on delivery only/);
          else if (status === "UNPAID" && !evidence) assert.match(text, /Complete your payment/);
          else {
            assert.doesNotMatch(text, /Complete your payment|Include this in the wallet's reference field/);
            if (status === "PAID" || evidence && status !== "FAILED" && status !== "REFUNDED") assert.match(text, /do not send the payment again/);
          }
        } finally { await view.unmount(); }
      });
    }
  }
}

test("M1 API: exhaustion returns sanitized 503 and does not send confirmation", async (context) => {
  context.mock.module("../lib/auth", { namedExports: { auth: async () => ({ user: reviewUser }) } });
  seedCatalogueFixture();
  let emails = 0;
  context.mock.module("../lib/order-email", { namedExports: { sendOrderConfirmationEmail: async () => { emails++; } } });
  context.mock.module("../lib/data/orders", { namedExports: {
    createOrder: async () => { throw new OrderTransactionRetryExhaustedError(); },
    OrderTransactionRetryExhaustedError, DuplicateTransactionIdError, DUPLICATE_TRANSACTION_ID_MESSAGE,
    isPaymentTransactionIdP2002, listOrdersForEmail,
  } });
  const route = await loadOrdersRoute();
  const response = await route.POST(new NextRequest("http://localhost/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(walletPayload("EXHAUST123")) }));
  assert.equal(response.status, 503);
  const body = await response.json() as { code: string; error: string };
  assert.equal(body.code, "ORDER_TRANSACTION_RETRY_EXHAUSTED");
  assert.doesNotMatch(body.error, /P2034|Prisma|postgres/i); assert.equal(emails, 0);
});
