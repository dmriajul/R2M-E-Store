/**
 * Orders data layer.
 *
 * Every order — placed, listed or updated — lives in Postgres. There is no
 * in-memory order log: without a database the call throws
 * `DatabaseUnavailableError` and the API answers 503.
 */

import { setTimeout as retryDelay } from "node:timers/promises";
import { PaymentEvidenceSubmissionError, verifyPaymentEvidenceUpload } from "@/lib/payment-evidence-authorization";
import { AdminDataError } from "@/lib/data/admin-errors";
import { CATEGORY_META } from "@/lib/site";
import { computeTotals, lookupCoupon } from "@/lib/cart";
import { validateCoupon } from "@/lib/data/coupons";
import { findProductsByIds, toProductCategory } from "@/lib/data/products";
import { getPrismaErrorCode, requireDatabase } from "@/lib/prisma";
import {
  generateOrderNumber,
  getPaymentMethod,
  initialOrderState,
  isManualPayment,
} from "@/lib/payments";
import {
  isMerchantReceiverNumber,
  normalizeSenderNumber,
  normalizeTransactionId,
} from "@/lib/validations";
import type {
  CartItem,
  CreateOrderInput,
  OrderRecord,
  PaymentKey,
  PaymentStatusKey,
  Product,
} from "@/types";

export const DUPLICATE_TRANSACTION_ID_MESSAGE =
  "This transaction ID has already been submitted for another order.";

export class DuplicateTransactionIdError extends Error {
  readonly code = "DUPLICATE_TRANSACTION_ID" as const;

  constructor(message = DUPLICATE_TRANSACTION_ID_MESSAGE) {
    super(message);
    this.name = "DuplicateTransactionIdError";
  }
}

/** No provider/driver details escape this controlled checkout failure. */
export class OrderTransactionRetryExhaustedError extends Error {
  readonly code = "ORDER_TRANSACTION_RETRY_EXHAUSTED";
  constructor() {
    super("Your order could not be completed right now. Please try again.");
    this.name = "OrderTransactionRetryExhaustedError";
  }
}

// Only the transaction catch may issue this marker. Preparation/read errors,
// unknown commit outcomes and unrelated errors must never trigger a retry.
class RetryableOrderTransactionAbort extends Error {}

/**
 * True ONLY when `error` is a Prisma `P2002` unique violation specifically on
 * `Order.paymentTransactionId` (`Order_paymentTransactionId_key`).
 *
 * Returns `false` for `Order.orderNumber` collisions or any other unique index.
 */
export function isPaymentTransactionIdP2002(error: unknown): boolean {
  if (getPrismaErrorCode(error) !== "P2002") return false;

  const pending: unknown[] = [error];
  const seen = new Set<unknown>();
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as Record<string, unknown>;
    const meta = record.meta && typeof record.meta === "object"
      ? record.meta as Record<string, unknown> : undefined;
    const target = meta?.target;
    if (Array.isArray(target) && target.length > 0) {
      if (target.some((field) => typeof field === "string" && /paymentTransactionId/i.test(field))) return true;
      continue;
    }
    for (const value of [target, meta?.constraint, record.constraint, record.message]) {
      if (typeof value !== "string") continue;
      if (/Order_orderNumber_key|\borderNumber\b/i.test(value)) continue;
      if (/\bpaymentTransactionId\b|Order_paymentTransactionId_key/i.test(value)) return true;
    }
    pending.push(record.cause, meta?.driverAdapterError);
    // Adapter errors may wrap a PostgreSQL constraint in a nested cause.
    if (record.constraint && typeof record.constraint === "object") pending.push(record.constraint);
    if (Array.isArray(record.fields) && record.fields.includes("paymentTransactionId")) return true;
  }

  return false;
}

/** Rounds money to cents, matching `lib/cart.ts`. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function gradientFor(category: string): string {
  return CATEGORY_META[toProductCategory(category)].gradient;
}

function emojiFor(category: string): string {
  return CATEGORY_META[toProductCategory(category)].emoji;
}

/**
 * Rebuilds each submitted line from the **database's** copy of the product —
 * price, category artwork and variant stock are all re-read server-side, so
 * nothing on the line is trusted from the client.
 */
function lineToCartItem(
  line: CreateOrderInput["items"][number],
  product: Product,
  index: number,
): CartItem {
  const variantStock = product.variants?.find(
    (variant) => variant.color === line.color && variant.size === line.size,
  )?.stock;

  return {
    lineId: `${line.productId}-${line.color}-${line.size}-${index}`,
    productId: line.productId,
    id: line.productId,
    name: product.name,
    price: product.price,
    quantity: line.quantity,
    color: line.color,
    size: line.size,
    ageRange: product.ageRange,
    imageGradient: gradientFor(product.category),
    emoji: emojiFor(product.category),
    stock: variantStock ?? product.stock,
    addedAt: new Date().toISOString(),
  };
}

export interface PlaceOrderResult {
  order: OrderRecord;
  source: "database";
}

/**
 * Creates an order: the catalogue is re-read and totals are recomputed here
 * (never trusted from the client), the order number is generated, and the
 * payment state follows the method — COD is confirmed + unpaid, wallets are
 * pending until an admin verifies.
 */
export async function createOrder(
  input: CreateOrderInput,
  user: { id?: string; name: string; email: string },
): Promise<PlaceOrderResult> {
  // Snapshot caller-owned input once. Every aborted attempt repeats all of the
  // preparation below, including fresh pricing/coupon policy and HMAC checks.
  const snapshot = structuredClone(input);
  const shopper = { ...user };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await createOrderAttempt(snapshot, shopper);
    } catch (error) {
      if (!(error instanceof RetryableOrderTransactionAbort)) throw error;
      if (attempt === 2) throw new OrderTransactionRetryExhaustedError();
      const base = 50 * 2 ** attempt;
      // 50–100 ms, then 100–200 ms; never sleep with a transaction open.
      await retryDelay(base + Math.floor(Math.random() * (base + 1)));
    }
  }
  throw new OrderTransactionRetryExhaustedError();
}

async function createOrderAttempt(
  input: CreateOrderInput,
  user: { id?: string; name: string; email: string },
): Promise<PlaceOrderResult> {
  const method = input.payment?.method ?? "COD";
  if (!user.id) throw new Error("Sign in before placing an order");
  if (!getPaymentMethod(method).active) throw new Error("Payment method is unavailable");

  const catalogue = await findProductsByIds(input.items.map((line) => line.productId));
  const productsById = new Map(catalogue.products.map((product) => [product.id, product]));

  for (const line of input.items) {
    if (!productsById.has(line.productId)) {
      throw new Error(`Product not available: ${line.name}`);
    }
  }

  const cart = input.items.map((line, index) =>
    lineToCartItem(line, productsById.get(line.productId)!, index),
  );

  /* Totals are recomputed here — the client's numbers are never trusted. */
  const base = computeTotals(cart, {
    method: input.shipping.method,
    giftWrap: input.shipping.giftWrap,
  });

  const couponCode = input.couponCode?.trim();
  const stored = couponCode ? await validateCoupon(couponCode, base.subtotal) : null;
  // The checkout's own percentage table (WELCOME15, LITTLE10…) stays valid too.
  const legacy = couponCode && !stored?.valid ? lookupCoupon(couponCode) : null;

  const discount = round(
    stored?.valid ? stored.discount : legacy ? (base.subtotal * legacy.percent) / 100 : 0,
  );
  const freeShipping = stored?.valid && stored.coupon?.type === "free-shipping";
  const shipping = freeShipping ? 0 : base.shipping;

  const totals = {
    ...base,
    shipping,
    discount,
    total: round(Math.max(0, base.subtotal + shipping + base.giftWrap - discount)),
  };

  const { status, paymentStatus } = initialOrderState(method);
  const manualWallet = isManualPayment(method);

  let paymentTransactionId: string | null = null;
  let paymentSenderNumber: string | null = null;
  let paymentScreenshotUrl: string | null = null;

  if (manualWallet && (method === "BKASH" || method === "NAGAD" || method === "ROCKET")) {
    paymentTransactionId = normalizeTransactionId(input.payment.transactionId);
    if (!paymentTransactionId) throw new Error("Invalid or missing wallet transaction ID");
    paymentSenderNumber = normalizeSenderNumber(input.payment.senderNumber, method);
    if (!paymentSenderNumber || isMerchantReceiverNumber(paymentSenderNumber, method)) {
      throw new Error("Invalid wallet sender number: use the customer's number, not the merchant receiver");
    }
    paymentScreenshotUrl = verifyPaymentEvidenceUpload(input.payment.screenshotUrl, user.id);
    if (paymentScreenshotUrl && !paymentScreenshotUrl.startsWith("/uploads/")) {
      const { normalizeServerPaymentScreenshotUrl } = await import("@/lib/payment-evidence-server");
      paymentScreenshotUrl = normalizeServerPaymentScreenshotUrl(paymentScreenshotUrl);
    }
    if (!paymentScreenshotUrl) throw new Error("Invalid or missing payment screenshot URL");
  }

  const orderNumber = generateOrderNumber();
  const estimated = new Date(
    Date.now() + (input.shipping.method === "express" ? 3 : 7) * 86_400_000,
  );

  const record: OrderRecord = {
    id: orderNumber,
    orderNumber,
    status,
    paymentStatus,
    paymentMethod: method,
    paymentRef: paymentScreenshotUrl ?? undefined,
    paymentTransactionId: paymentTransactionId ?? undefined,
    paymentSenderNumber: paymentSenderNumber ?? undefined,
    subtotal: totals.subtotal,
    shipping: totals.shipping,
    discount: totals.discount,
    giftWrap: totals.giftWrap,
    total: totals.total,
    items: input.items.map((line) => {
      const product = productsById.get(line.productId)!;
      return {
        ...line,
        name: product.name,
        price: product.price,
      };
    }),
    customerName: input.contact.name,
    email: input.contact.email,
    phone: input.contact.phone,
    address: input.shipping.address,
    city: input.shipping.city,
    zip: input.shipping.zip,
    country: input.shipping.country,
    estimatedDelivery: estimated.toISOString(),
    createdAt: new Date().toISOString(),
    source: "database",
  };

  let created: { id: string };
  try {
    created = await requireDatabase(async (db) => {
      // Aggregate requested quantities per product/variant so a single atomic
      // decrement is issued for each (prevents overselling on duplicate lines).
      const aggregate = new Map<
        string,
        { productId: string; color: string; size: string; quantity: number }
      >();
      for (const line of input.items) {
        const key = `${line.productId}\u0000${line.color}\u0000${line.size}`;
        const previous = aggregate.get(key);
        aggregate.set(key, {
          productId: line.productId,
          color: line.color,
          size: line.size,
          quantity: (previous?.quantity ?? 0) + line.quantity,
        });
      }

      return db.$transaction(async (tx) => {
        if (paymentScreenshotUrl) {
          // This predicate read AND the order insert must share SERIALIZABLE
          // isolation. PostgreSQL aborts a concurrent conflicting claim (P2034).
          // No process-local replay cache, check-then-write outside a transaction,
          // or reference uniqueness inferred from the unrelated TrxID index.
          const used = await tx.order.findFirst({ where: { paymentRef: paymentScreenshotUrl }, select: { id: true } });
          if (used) throw new PaymentEvidenceSubmissionError();
          // Recheck expiry after any wait to begin the transaction.
          verifyPaymentEvidenceUpload(input.payment.screenshotUrl, user.id);
        }
        // Atomically decrement stock; fail the whole transaction if any line
        // cannot be satisfied (SELECT ... FOR UPDATE semantics via conditional
        // updateMany).
        for (const entry of aggregate.values()) {
          const product = (await tx.product.findUnique({
            where: { id: entry.productId },
            include: { variants: true },
          })) as {
            id: string;
            name: string;
            variants: Array<{
              id: string;
              color: string;
              size: string;
              stock: number;
            }>;
          } | null;

          if (!product) {
            throw new Error(`Product not found: ${entry.productId}`);
          }

          if (product.variants && product.variants.length > 0) {
            const variant = product.variants.find(
              (candidate) => candidate.color === entry.color && candidate.size === entry.size,
            );
            if (!variant) {
              throw new Error(`Variant not found for ${product.name}`);
            }
            const result = (await tx.productVariant.updateMany({
              where: { id: variant.id, stock: { gte: entry.quantity } },
              data: { stock: { decrement: entry.quantity } },
            })) as { count: number };
            if (result.count === 0) {
              throw new Error(`Not enough stock for: ${product.name}`);
            }
          } else {
            const result = (await tx.product.updateMany({
              where: { id: product.id, stock: { gte: entry.quantity } },
              data: { stock: { decrement: entry.quantity } },
            })) as { count: number };
            if (result.count === 0) {
              throw new Error(`Not enough stock for: ${product.name}`);
            }
          }
        }

        if (!user.id) throw new Error("Sign in before placing an order");
        if (input.shipping.saveAddress) {
          const address = {
            userId: user.id,
            name: input.contact.name,
            phone: input.contact.phone,
            address1: input.shipping.address,
            city: input.shipping.city,
            state: input.shipping.state ?? null,
            zip: input.shipping.zip,
            country: input.shipping.country,
          };
          const existing = await tx.address.findFirst({ where: address });
          if (!existing) await tx.address.create({ data: address });
        }

        const row = (await tx.order.create({
          data: {
            orderNumber,
            userId: user.id,
            subtotal: totals.subtotal,
            shipping: totals.shipping,
            discount: totals.discount,
            giftWrap: totals.giftWrap,
            total: totals.total,
            status,
            paymentMethod: method,
            paymentStatus,
            paymentRef: paymentScreenshotUrl,
            paymentTransactionId,
            paymentSenderNumber,
            shippingName: input.contact.name,
            shippingEmail: input.contact.email,
            shippingPhone: input.contact.phone,
            shippingAddress: input.shipping.address,
            shippingCity: input.shipping.city,
            shippingZip: input.shipping.zip,
            shippingCountry: input.shipping.country,
            estimatedDelivery: estimated,
            items: {
              create: cart.map((line) => ({
                productId: line.productId,
                name: line.name,
                color: line.color,
                size: line.size,
                quantity: line.quantity,
                price: line.price,
              })),
            },
          },
        })) as { id: string };

        return row;
      }, manualWallet ? { isolationLevel: "Serializable" } : undefined).catch((error: unknown) => {
        // Prisma P2034 is a known aborted transaction (write conflict/deadlock).
        // In particular, do not retry P2002, validation, receipt or network errors.
        if (manualWallet && getPrismaErrorCode(error) === "P2034") {
          throw new RetryableOrderTransactionAbort();
        }
        throw error;
      });
    });
  } catch (error) {
    if (isPaymentTransactionIdP2002(error)) {
      throw new DuplicateTransactionIdError();
    }
    throw error;
  }

  return { order: { ...record, id: created.id }, source: "database" };
}

/** Orders for the signed-in shopper. */
export async function listOrdersForEmail(
  email: string,
  userId?: string,
): Promise<{ orders: OrderRecord[]; source: "database" }> {
  const orders = await requireDatabase(async (db) => {
    const rows = (await db.order.findMany({
      where: userId ? { userId } : { shippingEmail: email },
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          include: { product: { select: { sizes: true, colors: true } } },
        },
      },
    })) as unknown as Array<Record<string, unknown>>;

    return rows.map((row) => hydrate(row));
  });

  return { orders, source: "database" };
}

export async function findOrderByNumber(orderNumber: string): Promise<OrderRecord | null> {
  return requireDatabase(async (db) => {
    const row = (await db.order.findFirst({
      where: { orderNumber },
      include: {
        items: {
          include: { product: { select: { sizes: true, colors: true } } },
        },
      },
    })) as unknown as Record<string, unknown> | null;
    return row ? hydrate(row) : null;
  });
}

/**
 * Admin decision on a manual payment.
 * `approve` → CONFIRMED + PAID, `reject` → CANCELLED + FAILED.
 */
export async function resolveManualPayment(
  orderNumber: string,
  decision: "approve" | "reject",
): Promise<{ order: OrderRecord | null; source: "database" }> {
  const order = await requireDatabase(async (db) => {
    try {
      const row = await db.order.update({
        where: paymentDecisionWhere(orderNumber, decision),
        data: { status: decision === "approve" ? "CONFIRMED" : "CANCELLED",
          paymentStatus: decision === "approve" ? "PAID" : "FAILED" },
        include: { items: true },
      });
      return hydrate(row as Record<string, unknown>);
    } catch (error) {
      if (getPrismaErrorCode(error) === "P2025") throw new PaymentDecisionConflictError();
      throw error;
    }
  });
  return { order, source: "database" };
}

export class PaymentDecisionConflictError extends AdminDataError {
  readonly code = "PAYMENT_DECISION_CONFLICT";
  constructor() {
    super("This order has already changed or is not eligible for this payment action. Refresh and review its current status.");
    this.name = "PaymentDecisionConflictError";
  }
}

/** Prisma's extended unique WHERE makes the eligibility check + write one atomic SQL update. */
export function paymentDecisionWhere(orderNumber: string, decision: "approve" | "reject" | "collect-cash") {
  return {
    orderNumber,
    paymentMethod: decision === "collect-cash" ? "COD" : { in: ["BKASH", "NAGAD", "ROCKET"] },
    paymentStatus: decision === "collect-cash" ? "UNPAID" : "PENDING",
    status: { notIn: decision === "collect-cash" ? ["CANCELLED", "REFUNDED"] : ["CANCELLED", "REFUNDED", "DELIVERED"] },
  };
}

/** "Mark as paid" once an unpaid COD parcel has been handed over. */
export async function markCashCollected(orderNumber: string): Promise<boolean> {
  return requireDatabase(async (db) => {
    try {
      await db.order.update({
        where: paymentDecisionWhere(orderNumber, "collect-cash"),
        data: { paymentStatus: "PAID", status: "DELIVERED" },
      });
      return true;
    } catch (error) {
      if (getPrismaErrorCode(error) === "P2025") throw new PaymentDecisionConflictError();
      throw error;
    }
  });
}

/** Row → `OrderRecord` (numbers/ISO strings, no Prisma types leaking). */
function hydrate(row: Record<string, unknown>): OrderRecord {
  const items = Array.isArray(row.items) ? (row.items as Array<Record<string, unknown>>) : [];
  const asIso = (value: unknown): string | undefined =>
    value instanceof Date ? value.toISOString() : typeof value === "string" ? value : undefined;

  return {
    id: String(row.id),
    orderNumber: String(row.orderNumber),
    status: row.status as OrderRecord["status"],
    paymentStatus: row.paymentStatus as PaymentStatusKey,
    paymentMethod: row.paymentMethod as PaymentKey,
    // Customer reads must not disclose legacy permanent storage URLs.
    paymentRef: undefined,
    paymentTransactionId: (row.paymentTransactionId as string | null) ?? undefined,
    paymentSenderNumber: (row.paymentSenderNumber as string | null) ?? undefined,
    subtotal: Number(row.subtotal),
    shipping: Number(row.shipping),
    discount: Number(row.discount),
    giftWrap: Number(row.giftWrap),
    total: Number(row.total),
    items: items.map((line) => ({
      id: typeof line.id === "string" ? line.id : undefined,
      productId: String(line.productId),
      name: String(line.name),
      color: String(line.color),
      size: String(line.size),
      quantity: Number(line.quantity),
      price: Number(line.price),
      availableSizes: Array.isArray((line.product as Record<string, unknown> | undefined)?.sizes)
        ? ((line.product as Record<string, unknown>).sizes as string[])
        : undefined,
      availableColors: Array.isArray((line.product as Record<string, unknown> | undefined)?.colors)
        ? ((line.product as Record<string, unknown>).colors as string[])
        : undefined,
    })),
    customerName: String(row.shippingName),
    email: String(row.shippingEmail),
    // Optional delivery phone (`String?`): NULL/missing → "" so displays and
    // emails never show the literal "null"; a stored value is kept as-is.
    phone: typeof row.shippingPhone === "string" ? row.shippingPhone : "",
    address: String(row.shippingAddress),
    city: String(row.shippingCity),
    zip: String(row.shippingZip),
    country: String(row.shippingCountry ?? "Bangladesh"),
    notes: (row.notes as string | null) ?? undefined,
    trackingNumber: (row.trackingNumber as string | null) ?? undefined,
    estimatedDelivery: asIso(row.estimatedDelivery),
    createdAt: asIso(row.createdAt) ?? new Date().toISOString(),
    source: "database",
  };
}

/** Copy used by the confirmation screen and the order API response. */
export function paymentInstructionsFor(order: OrderRecord): string[] {
  const config = getPaymentMethod(order.paymentMethod);
  if (!config.numbers || !isManualPayment(config.key)) return [];
  return [...config.numbers];
}
