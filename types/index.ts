/**
 * Shared domain types for the MUKRA storefront (kids fashion, ages 0–12).
 * Keep these framework-agnostic — they are consumed by the store, API routes,
 * and server components.
 */

export type CurrencyCode = "USD" | "EUR" | "GBP" | "BDT";

/** Merchandising categories. */
export type ProductCategory =
  | "Jackets & Coats"
  | "Sweatshirts & Hoodies"
  | "Sweaters & Cardigans"
  | "Winter Bottoms / Trousers"
  | "Winter Sets & Tracksuits"
  | "Tops & Tees"
  | "Innerwear & Thermals"
  | "Accessories";

export type ProductGender = "Girls" | "Boys" | "Unisex";

export type ProductBadge = "New" | "Sale" | "Bestseller" | "Organic";

/** Age buckets used by the shop filters. */
export type AgeFilter = "All Ages" | "0-2Y" | "3-5Y" | "6-8Y" | "9-12Y";

export type ProductStatus = "draft" | "active" | "archived";

export interface Product {
  id: string;
  /** URL-safe identifier used for product routes and demo-photo lookup. */
  slug: string;
  name: string;
  /** Short marketing line shown on cards and in search. */
  tagline: string;
  description: string;
  /** Current price in Bangladeshi taka. */
  price: number;
  /** Was-price, present only while an item is discounted. */
  originalPrice?: number;
  /**
   * @deprecated Back-compat alias of `originalPrice`, kept so the Step 2
   * featured card keeps rendering sale prices without changes.
   */
  compareAtPrice?: number;
  currency: CurrencyCode;
  /** Product image URLs, including demo photography or uploaded assets. */
  images: string[];

  /* ---- Kids-specific attributes ---- */
  category: ProductCategory;
  /** Additional memberships in the existing storefront category taxonomy. */
  categories?: ProductCategory[];
  /** Display label, e.g. "3-6Y". Source of truth for age filtering. */
  ageRange: string;
  gender: ProductGender;
  /** Colour names; hex values live in `COLOR_HEX`. */
  colors: string[];
  sizes: string[];
  material: string;
  badge?: ProductBadge;
  /* ---- Merchandising ---- */
  tags: string[];
  rating: number;
  reviewCount: number;
  /** Units on hand. `inStock` is derived from this at module load. */
  stock: number;
  /** Available quantity for each selected size and colour, when tracked by variant. */
  variants?: ProductInventoryVariant[];
  inStock: boolean;
  featured: boolean;
  virtualBoutique?: boolean;
  newArrival?: boolean;
  bestSeller?: boolean;
  featuredOrder?: number;
  status: ProductStatus;
  createdAt: string;
  /**
   * Present on database-backed rows (Prisma `Product.updatedAt`); the seeded
   * catalogue only carries `createdAt`, so consumers fall back to that.
   */
  updatedAt?: string;
}

export interface ProductInventoryVariant {
  size: string;
  color: string;
  stock: number;
}

export interface AdminProductVariant extends ProductInventoryVariant {
  sku?: string;
}

/** Optional choices captured when an item is added to the cart. */
export interface ProductVariant {
  size?: string;
  color?: string;
  stock?: number;
}

/** How a cart line is keyed: same product in two sizes = two lines. */
export function buildLineId(
  productId: string,
  color: string,
  size: string,
): string {
  return `${productId}-${color}-${size}`;
}

/**
 * One line in the shopping bag. Flat and display-ready: the bag and the
 * checkout summary render straight from these fields, so a line survives
 * without the full `Product` record.
 */
export interface CartItem {
  /** Composite key: `${productId}-${color}-${size}`. */
  lineId: string;
  productId: string;
  /** Database order-line id, present on persisted orders. */
  orderItemId?: string;
  availableSizes?: string[];
  availableColors?: string[];
  /**
   * @deprecated Alias of `productId`, kept so earlier card components that
   * assert `item.id === product.id` keep working. Use `lineId` for updates.
   */
  id: string;
  name: string;
  price: number;
  quantity: number;
  color: string;
  size: string;
  ageRange: string;
  /** Tailwind gradient stops for the thumbnail, e.g. "from-pink-400 to-rose-600". */
  imageGradient: string;
  /** Category emoji painted over the thumbnail. */
  emoji: string;
  /** Units on hand when the line was created — used to clamp the quantity. */
  stock: number;
  /** ISO timestamp of when the line was added. */
  addedAt: string;
}

/* -------------------------------------------------------------------------- */
/*  Checkout                                                                  */
/* -------------------------------------------------------------------------- */

export type ShippingMethod = "standard" | "express";

export type PaymentMethod = "card" | "mobile" | "sslcommerz";

export interface CouponState {
  code: string;
  /** Percentage off the subtotal. */
  percent: number;
}

/** Order summary produced when an order is placed (mock — no processing). */
export interface PlacedOrder {
  number: string;
  email: string;
  placedAt: string;
  /** ISO date. */
  estimatedDelivery: string;
  items: CartItem[];
  totals: {
    subtotal: number;
    shipping: number;
    giftWrap: number;
    discount: number;
    total: number;
  };
  /** Database row id, or the demo in-memory id, when the order was persisted. */
  id?: string;
  /** Payment snapshot written by the Step 7 checkout flow. */
  payment?: OrderPaymentSnapshot;
}

/* -------------------------------------------------------------------------- */
/*  Auth                                                                      */
/* -------------------------------------------------------------------------- */

export interface AuthSession {
  name: string;
  email: string;
  phone?: string;
}

export type UserRole = "customer" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: UserRole;
  createdAt: string;
}

export interface Address {
  id: string;
  /** Short handle shown on the card, e.g. "Home" or "Office". */
  label: string;
  fullName: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  phone: string;
  isDefault: boolean;
}

export interface Order {
  id: string;
  userId: string;
  items: CartItem[];
  total: number;
  currency: CurrencyCode;
  status: "pending" | "paid" | "shipped" | "delivered" | "cancelled";
  createdAt: string;
}

/** Parent review shown on the product page. */
export interface Review {
  id: string;
  author: string;
  location: string;
  rating: number;
  title: string;
  body: string;
  /** Human-friendly relative date, e.g. "2 weeks ago". */
  date: string;
  verified: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Dashboard (account area)                                                  */
/* -------------------------------------------------------------------------- */

/** Statuses shown on the order list, the filter tabs and the badge colours. */
export type OrderStatus = "pending" | "confirmed" | "processing" | "shipped" | "delivered" | "cancelled" | "refunded";

/** How one row of the tracking timeline should read. */
export type OrderStepState = "done" | "current" | "pending" | "cancelled";

export interface OrderTimelineStep {
  key: string;
  label: string;
  emoji: string;
  /** ISO instant, or an empty string while the step is still pending. */
  timestamp: string;
  /** Free-text rider, e.g. "Expected Oct 2". */
  note?: string;
  state: OrderStepState;
}

/** Money breakdown for a placed order. */
export interface OrderTotals {
  subtotal: number;
  shipping: number;
  giftWrap: number;
  discount: number;
  total: number;
}

/** One order in the demo account area (a real backend replaces this). */
export interface DashboardOrder {
  /** Without the leading "#", e.g. "LL-2025-00142". */
  id: string;
  /** Display form including the "#". */
  number: string;
  placedAt: string;
  status: OrderStatus;
  items: CartItem[];
  totals: OrderTotals;
  /** Human line under the header, e.g. "Arriving tomorrow". */
  deliveryNote: string;
  timeline: OrderTimelineStep[];
  shipping: {
    fullName: string;
    address: Address;
    carrier: string;
    trackingNumber: string;
  };
  payment: {
    label: string;
    status: "paid" | "pending" | "refunded";
  };
  /** Present only on cancelled orders. */
  cancelledReason?: string;
}

export interface NotificationItem {
  id: string;
  emoji: string;
  title: string;
  body?: string;
  createdAt: string;
  read: boolean;
  /** Optional deep link the notification points at. */
  href?: string;
}

export interface KidProfile {
  name: string;
  /** ISO date. */
  birthday: string;
}

/** The signed-in shopper (mock — auth is decorative in this build). */
export interface DashboardUser {
  name: string;
  email: string;
  phone: string;
  /** ISO date. */
  memberSince: string;
  dateOfBirth: string;
  gender: string;
  kids: KidProfile[];
  rewardPoints: number;
  totalSpent: number;
}

/**
 * Whose account the in-memory dashboard data belongs to.
 *
 * `demo` marks the seeded demo shopper (`sarah@example.com`) — the only identity
 * the mock orders/addresses/notifications belong to. Every other account starts
 * with empty collections, so one shopper's records can never surface under
 * another account.
 */
export interface DashboardIdentity {
  id: string;
  email: string;
}

export type DashboardPreferenceKey =
  | "emailNotifications"
  | "smsNotifications"
  | "marketingEmails"
  | "birthdayReminders";

export type DashboardPreferences = Record<DashboardPreferenceKey, boolean>;

/* -------------------------------------------------------------------------- */
/*  Admin console                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Order lifecycle as the operations team sees it.
 *
 * `confirmed` is written when a manual wallet payment (bKash / Nagad / Rocket)
 * is verified — it matches the Prisma `CONFIRMED` status, and the order becomes
 * `processing` once the team starts preparing it.
 */
export type AdminOrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

/** Stock state used by the products table and the low-stock alert. */
export type StockState = "in-stock" | "low-stock" | "out-of-stock";

/** A product as the admin console stores it (extra ops fields on top of `Product`). */
export interface AdminProduct extends Product {
  sku: string;
  categories: ProductCategory[];
  virtualBoutique: boolean;
  newArrival: boolean;
  bestSeller: boolean;
  featuredOrder: number;
  /** What we pay per unit — used for the margin readout. */
  costPrice: number;
  variants: AdminProductVariant[];
  lowStockThreshold: number;
  trackInventory: boolean;
  metaTitle: string;
  metaDescription: string;
}

export interface AdminOrder {
  id: string;
  /** Display form with the leading "#". */
  number: string;
  customer: {
    name: string;
    email: string;
    phone: string;
  };
  items: CartItem[];
  totals: OrderTotals;
  status: AdminOrderStatus;
  paymentMethod: string;
  placedAt: string;
  shipping: Address;
  /** Admin-only notes appended from the order detail sheet. */
  notes: string[];
  timeline: OrderTimelineStep[];
  /** Manual-payment verification state (Step 7). */
  paymentStatus?: PaymentStatusKey;
  /** Payment screenshot URL supplied by the customer. */
  paymentRef?: string;
  /** Normalized uppercase wallet transaction ID (TrxID) supplied by the customer. */
  paymentTransactionId?: string;
  /** Normalized customer wallet sender number supplied by the customer. */
  paymentSenderNumber?: string;
}

export interface AdminCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  joinedAt: string;
  active: boolean;
  /** Derived from `ADMIN_ORDERS` so the list always agrees with the orders table. */
  orderCount: number;
  totalSpent: number;
  addresses: Address[];
}

export type CouponType = "percentage" | "fixed" | "free-shipping";

export type CouponStatus = "active" | "expired" | "depleted" | "scheduled";

export interface AdminCoupon {
  id: string;
  code: string;
  type: CouponType;
  /** Percentage points, dollars off, or 0 for free shipping. */
  value: number;
  minOrder: number;
  uses: number;
  /** 0 = unlimited. */
  usageLimit: number;
  startsAt: string;
  endsAt: string;
  categories: string[];
  active: boolean;
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  emoji: string;
  description: string;
  /** Parent category name, or null for a top-level category. */
  parent: string | null;
  /**
   * Cover image — a Cloudinary delivery URL (or `/uploads/…` in demo mode).
   * `null` falls back to the bundled tile photography on the storefront.
   */
  image: string | null;
}

/** One bar in the revenue chart. */
export interface RevenuePoint {
  label: string;
  value: number;
}

export interface AdminKpi {
  id: string;
  emoji: string;
  label: string;
  value: string;
  /** Change vs the previous period; negative reads as a drop. */
  trend: number;
  trendUnit: "percent" | "count";
  /** Seven-point sparkline series. */
  spark: number[];
}

export interface Bestseller {
  productId: string;
  name: string;
  unitsSold: number;
  revenue: number;
}

export interface BreakdownRow {
  label: string;
  value: number;
  hint?: string;
}

export interface AdminNotification {
  id: string;
  emoji: string;
  title: string;
  createdAt: string;
  href: string;
  read: boolean;
}

export interface AdminSettings {
  general: {
    storeName: string;
    storeEmail: string;
    phone: string;
    address: string;
    currency: CurrencyCode;
    timezone: string;
  };
  shipping: {
    freeShippingThreshold: number;
    standardRate: number;
    expressRate: number;
    giftWrapPrice: number;
  };
  payments: {
    stripeKey: string;
    stripeEnabled: boolean;
    bkashMerchantId: string;
    bkashEnabled: boolean;
    sslcommerzStoreId: string;
    sslcommerzEnabled: boolean;
  };
  notifications: {
    orderConfirmation: boolean;
    shippingUpdate: boolean;
    lowStockAlert: boolean;
    adminEmail: string;
  };
}

/** Uniform envelope for future API route responses. */
export interface ApiResponse<TData> {
  data: TData | null;
  error: string | null;
  /** Machine-readable error code (mapped to user-friendly messages on the client). */
  code?: string | null;
  /** Field associated with a validation error, if applicable. */
  field?: string;
  success: boolean;
  /** Which backend answered: the database, or the demo/mock layer. */
  source?: "database" | "mock";
}

export type ReturnStatusKey = "PENDING" | "APPROVED" | "REJECTED" | "RECEIVED" | "COMPLETED";
export type ReturnTypeKey = "REFUND" | "EXCHANGE";

export interface ReturnRequestRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  orderItemId: string;
  itemName: string;
  itemSize: string;
  itemColor: string;
  quantity: number;
  type: ReturnTypeKey;
  reason: string;
  details?: string;
  requestedSize?: string;
  requestedColor?: string;
  images: string[];
  status: ReturnStatusKey;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/*  Backend integration (Step 7)                                              */
/* -------------------------------------------------------------------------- */

/**
 * Mirrors the Prisma `Role` enum.
 *
 * `ADMIN` is the original two-role build's staff value and is kept as a legacy
 * alias: it is normalised to `SUPER_ADMIN` wherever a role is read (session,
 * middleware, console), so a database that has not been re-seeded keeps full
 * access.
 */
export type AuthRole =
  | "CUSTOMER"
  | "ADMIN"
  | "SUPER_ADMIN"
  | "INVENTORY_MANAGER"
  | "SEO_MANAGER"
  | "SUPPORT_MANAGER";

/** The four console roles — what `ADMIN`/`SUPER_ADMIN` normalises to. */
export type AdminRole =
  | "SUPER_ADMIN"
  | "INVENTORY_MANAGER"
  | "SEO_MANAGER"
  | "SUPPORT_MANAGER";

/** What a session/JWT carries: a shopper, or one of the four console roles. */
export type SessionRole = "CUSTOMER" | AdminRole;

/** The signed-in user as the API and the session expose it (never the hash). */
export interface AuthUser {
  emailVerified?: Date | string | null;
  /** Phone-OTP verification state — see `lib/phone-verification.ts`. */
  phoneVerified?: Date | string | null;
  id: string;
  name: string;
  /** Nullable: a phone-only account has no email (never an empty string). */
  email: string | null;
  phone?: string | null;
  role: AuthRole;
  avatar?: string;
  locked?: boolean;
}

/** The signed-in operator as the console consumes it (role already normalised). */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
}

/**
 * A user account as the **Staff & Roles** console lists it.
 *
 * `AdminUser` is the *signed-in* operator; this is any account on file — the
 * super admin can move one between the five roles from `/admin/staff`.
 */
export interface AdminUserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  /** Always normalised: the legacy `ADMIN` value never reaches the console. */
  role: SessionRole;
  /** ISO date the account was created (or the demo's fixed join date). */
  joinedAt: string;

  /* ---- Trash (soft delete) ---- */

  /**
   * ISO timestamp the account was moved to the trash, or `null` while it is
   * live. **Staff & Roles → Trash** lists exactly the accounts that carry it,
   * and `isTrashed()` in `lib/rbac.ts` is the predicate the console reads.
   */
  deletedAt?: string | null;
  /** Id of the super admin who moved the account to the trash. */
  deletedById?: string | null;
  /**
   * Display name behind `deletedById`, resolved by the data layer while that
   * admin still exists — so the trash can say *who* deleted an account.
   */
  deletedBy?: string | null;
}

/**
 * One row of an account's role-change audit trail (the Prisma `RoleChange`
 * table).
 *
 * Written the moment a super admin moves an account between roles, and listed
 * under **Role history** in the account detail sheet. `actorEmail` is stored as
 * a plain string rather than a relation, so deleting (or purging) an operator
 * never removes the trail of what they did.
 */
export interface AdminRoleChange {
  id: string;
  /** The account whose role changed. */
  userId: string;
  /** The role the account held before the change (always normalised). */
  fromRole: SessionRole;
  /** The role the account holds now (always normalised). */
  toRole: SessionRole;
  /** Who made the change — the signed-in super admin's email. */
  actorEmail: string;
  /** ISO timestamp of the change. */
  createdAt: string;
}

/**
 * An account plus its audit trail — what `getUserDetailAction()` hands the
 * console's account detail sheet.
 */
export interface AdminUserDetail extends AdminUserAccount {
  /** The role changes recorded for this account, **newest first**. */
  history: readonly AdminRoleChange[];
}

/** Mirrors the Prisma `PaymentMethod` enum (card payments map to SSLCOMMERZ). */
export type PaymentKey = "COD" | "BKASH" | "NAGAD" | "ROCKET" | "SSLCOMMERZ";

/** Mirrors the Prisma `PaymentStatus` enum. */
export type PaymentStatusKey = "UNPAID" | "PENDING" | "PAID" | "FAILED" | "REFUNDED";

/** Mirrors the Prisma `OrderStatus` enum. */
export type OrderStatusKey =
  | "PENDING"
  | "CONFIRMED"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED";

/** Payment details attached to a placed order. */
export interface OrderPaymentSnapshot {
  method: PaymentKey;
  status: PaymentStatusKey;
  /** Order number the customer quotes as the transfer reference. */
  reference: string;
  /** Customer wallet number the money was sent from (manual methods only). */
  senderNumber?: string;
  /** Normalized wallet transaction ID (manual methods only). */
  transactionId?: string;
  /** Uploaded proof of payment (Cloudinary URL or `/uploads` path). */
  screenshotUrl?: string;
}

/** One line of an order as it arrives at `POST /api/orders`. */
export interface OrderLineInput {
  id?: string;
  productId: string;
  name: string;
  color: string;
  size: string;
  quantity: number;
  price: number;
  availableSizes?: string[];
  availableColors?: string[];
}

/** `POST /api/orders` body. */
export interface CreateOrderInput {
  items: OrderLineInput[];
  contact: { name: string; email: string; phone: string };
  shipping: {
    address: string;
    city: string;
    zip: string;
    country: string;
    method: "standard" | "express";
    giftWrap: boolean;
    state?: string;
    saveAddress?: boolean;
  };
  payment: {
    method: PaymentKey;
    senderNumber?: string;
    transactionId?: string;
    screenshotUrl?: string;
  };
  couponCode?: string;
}

/** What `POST /api/orders` returns and `GET /api/orders` lists. */
export interface OrderRecord {
  id: string;
  orderNumber: string;
  status: OrderStatusKey;
  paymentStatus: PaymentStatusKey;
  paymentMethod: PaymentKey;
  paymentRef?: string;
  paymentTransactionId?: string;
  paymentSenderNumber?: string;
  subtotal: number;
  shipping: number;
  discount: number;
  giftWrap: number;
  total: number;
  items: OrderLineInput[];
  customerName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  zip: string;
  country: string;
  notes?: string;
  trackingNumber?: string;
  estimatedDelivery?: string;
  createdAt: string;
  /** Always `database` — orders exist only as persisted rows. */
  source: "database";
}

/**
 * Success body of `POST /api/admin/upload` (flat — not the `ApiResponse`
 * envelope — because the upload contract is consumed field by field).
 */
export interface AdminUploadResult {
  /**
   * Delivery URL. Cloudinary: `…/image/upload/f_auto,q_auto,w_1920,c_limit/v…/mukra/<folder>/<id>.<ext>`;
   * demo mode: `/uploads/<folder>/<file>`.
   */
  url: string;
  /** `mukra/<folder>/<id>` on Cloudinary, `local:<folder>/<file>` on disk. */
  publicId: string;
  /** Stored pixel size (after the 1920px cap); `null` if it couldn't be read. */
  width: number | null;
  height: number | null;
  /** Stored format: `jpg` | `png` | `webp` | `avif`. */
  format: string;
  /** Stored size in bytes. */
  size: number;
}

/** Error body of `/api/admin/upload` (any non-2xx status). */
export interface AdminUploadErrorBody {
  error: string;
}

/** Response of `POST /api/upload`. */
export interface UploadResult {
  url: string;
  publicId: string;
  width?: number;
  height?: number;
  bytes?: number;
  format?: string;
  kind: "image";
  provider: "cloudinary" | "local";
  storage: string;
}
