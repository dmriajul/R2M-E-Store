import { z } from "zod";
import {
  BANGLADESH_DIVISIONS,
  isBangladeshDistrict,
  isBangladeshDivision,
} from "@/lib/bangladesh-locations";
import { PAYMENT_NUMBERS } from "@/lib/config";
import { mediaKindFromUrl } from "@/lib/images";
import { normalizePaymentEvidenceSubmission } from "@/lib/payment-evidence";
export { normalizePaymentScreenshotUrl, isApprovedPaymentScreenshotUrl } from "@/lib/payment-evidence";
import { PRODUCT_IMAGES_MAX } from "@/lib/media";
export {
  AUTH_ERROR_CODES,
  EMAIL_REGEX,
  LOGIN_ERROR_MESSAGES,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES,
  REGISTER_ERROR_MESSAGES,
  checkPasswordStrength,
  constantTimeCompare,
  forgotPasswordSchema,
  getLoginErrorMessage,
  getRegisterErrorMessage,
  isValidEmail,
  loginSchema,
  registerApiSchema,
  registerSchema,
  sanitizeEmail,
  sanitizeInput,
  scorePassword,
  validateEmail,
  validateLoginServerInput,
  validateRegistrationServerInput,
  type AuthErrorCode,
  type AuthErrorCopy,
  type ForgotPasswordValues,
  type LoginValues,
  type PasswordStrengthResult,
  type RegisterApiValues,
  type RegisterValues,
  type ServerLoginValidationResult,
  type ServerRegisterValidationResult,
} from "@/lib/validations/auth";

/**
 * Shared Zod schemas. The client forms and the checkout store use the same
 * definitions, and `z.infer` keeps the TypeScript types in lockstep.
 */

const requiredString = (field: string, min = 2) =>
  z.string().trim().min(min, `${field} must be at least ${min} characters`);

/* -------------------------------------------------------------------------- */
/*  Optional delivery phone                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Delivery contact phone — **optional** everywhere (checkout, saved
 * addresses, order API). It is delivery data only, never an account or login
 * identifier. Absent/blank is stored as `""` (the existing order write path
 * passes the value through unchanged); a value that *is* provided must still
 * be a valid Bangladesh mobile number so couriers can actually reach it.
 */
export const BD_MOBILE_REGEX = /^(?:\+?88)?01[3-9]\d{8}$/;
export const BD_MOBILE_MESSAGE = "Enter a Bangladesh mobile number (01XXXXXXXXX)";
const stripPhonePunctuation = (value: string): string => value.replace(/[\s()-]/g, "");

/* -------------------------------------------------------------------------- */
/*  Checkout                                                                  */
/* -------------------------------------------------------------------------- */

export const contactSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
  /** Optional delivery contact phone — checkout never requires it. */
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || BD_MOBILE_REGEX.test(stripPhonePunctuation(value)), BD_MOBILE_MESSAGE),
  marketingOptIn: z.boolean(),
});

export type ContactValues = z.infer<typeof contactSchema>;

export const COUNTRIES = [
  "Bangladesh",
  "United States",
  "United Kingdom",
  "Canada",
  "Australia",
  "India",
  "Germany",
  "France",
  "Japan",
  "Singapore",
] as const;

export const shippingSchema = z
  .object({
    fullName: requiredString("Full name", 3),
    address1: requiredString("Address", 5),
    address2: z.string().trim().optional(),
    city: requiredString("City", 2),
    state: z.string().trim().optional(),
    postalCode: requiredString("Postal code", 3),
    country: z.string().min(1, "Select a country"),
    saveAddress: z.boolean(),
    method: z.enum(["standard", "express"]),
    giftWrap: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.country !== "Bangladesh") return;

    const division = values.state ?? "";
    if (!isBangladeshDivision(division)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["state"],
        message: "Select a division in Bangladesh",
      });
    } else if (!isBangladeshDistrict(division, values.city)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["city"],
        message: "Choose a district from the selected division",
      });
    }

    if (!/^\d{4}$/.test(values.postalCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["postalCode"],
        message: "Use a 4-digit Bangladesh postal code",
      });
    }
  });

export type ShippingValues = z.infer<typeof shippingSchema>;

export const PAYMENT_METHOD_KEYS = ["COD", "BKASH", "NAGAD", "ROCKET", "SSLCOMMERZ"] as const;

/** Methods that require the customer to transfer money and upload proof. */
export const MANUAL_PAYMENT_KEYS = ["BKASH", "NAGAD", "ROCKET"] as const;

export type ManualPaymentMethodKey = (typeof MANUAL_PAYMENT_KEYS)[number];

/**
 * Expected manual-wallet TrxID shape after trim + uppercase:
 * 5–32 alphanumeric characters (e.g. bKash `8N7A2K4LQ1`, Nagad `72A8B91C`,
 * Rocket `1234567890`), with optional internal hyphens.
 */
export const WALLET_TRX_ID_REGEX = /^[A-Z0-9](?:[A-Z0-9-]{3,30}[A-Z0-9])$/;

/** Trims and uppercases a wallet TrxID, or returns `null` if blank/malformed. */
export function normalizeTransactionId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  if (!normalized || !WALLET_TRX_ID_REGEX.test(normalized)) return null;
  return normalized;
}

/**
 * Normalizes a customer's Bangladesh mobile wallet sender number to canonical
 * `+8801…` form without changing its meaning, or `null` if invalid.
 *
 * Rocket additionally supports 12-digit account numbers (11-digit mobile +
 * 1 check digit).
 */
export function normalizeSenderNumber(
  raw: unknown,
  method?: (typeof PAYMENT_METHOD_KEYS)[number],
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^[+().\-\s0-9]{10,22}$/.test(trimmed)) return null;

  const compact = trimmed.replace(/[\s().-]/g, "");
  if ((compact.match(/\+/g) ?? []).length > 1) return null;
  if (compact.includes("+") && !compact.startsWith("+")) return null;

  let digits = compact.replace(/^\+/, "");
  if (digits.startsWith("00880")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("01")) {
    digits = `88${digits}`;
  }

  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }
  if (method === "ROCKET" && /^8801[3-9]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  return null;
}

/** True when `normalizedSender` matches a configured MUKRA receiver number for `method`. */
export function isMerchantReceiverNumber(
  normalizedSender: string,
  method: ManualPaymentMethodKey,
): boolean {
  const merchantNumbers = PAYMENT_NUMBERS[method] ?? [];
  return merchantNumbers.some(
    (merchant) => normalizeSenderNumber(merchant, method) === normalizedSender,
  );
}

function validateManualWalletEvidence(
  values: {
    method: (typeof PAYMENT_METHOD_KEYS)[number];
    senderNumber?: string;
    transactionId?: string;
    screenshotUrl?: string;
  },
  ctx: z.RefinementCtx,
): void {
  if (values.method === "COD") return;
  if (!MANUAL_PAYMENT_KEYS.includes(values.method as ManualPaymentMethodKey)) return;

  const walletMethod = values.method as ManualPaymentMethodKey;

  const rawSender = values.senderNumber?.trim() ?? "";
  const normalizedSender = normalizeSenderNumber(rawSender, walletMethod);
  if (!rawSender) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["senderNumber"],
      message: "Enter the number you're sending from",
    });
  } else if (!normalizedSender) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["senderNumber"],
      message: "Enter a valid Bangladesh mobile wallet number",
    });
  } else if (isMerchantReceiverNumber(normalizedSender, walletMethod)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["senderNumber"],
      message: "Enter your own wallet number, not MUKRA's receiver number",
    });
  }

  const rawTrx = values.transactionId?.trim() ?? "";
  const normalizedTrx = normalizeTransactionId(rawTrx);
  if (!rawTrx) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["transactionId"],
      message: "Enter the transaction ID (TrxID)",
    });
  } else if (!normalizedTrx) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["transactionId"],
      message: "Enter a valid transaction ID (5–32 letters or numbers)",
    });
  }

  const normalizedScreenshot = normalizePaymentEvidenceSubmission(values.screenshotUrl);
  if (!normalizedScreenshot) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["screenshotUrl"],
      message: "Upload the payment screenshot",
    });
  }
}

/**
 * Payment step (Step 7).
 *
 * Cash on delivery needs nothing but a tap. The three mobile wallets are
 * *manual*: the customer sends the money to the store's merchant number, keeps
 * the order number as the reference and submits their sender number, TrxID and
 * payment screenshot — plus an explicit "I've completed the payment" tick.
 */
export const paymentSchema = z
  .object({
    method: z.enum(PAYMENT_METHOD_KEYS, {
      errorMap: () => ({ message: "Choose how you'd like to pay" }),
    }),
    /** Customer wallet number the money was sent from (manual methods). */
    senderNumber: z.string().trim().optional(),
    /** Signed payment-upload authorization; never a bare storage URL. */
    screenshotUrl: z.string().trim().optional(),
    /** Wallet transaction ID (TrxID) from the confirmation SMS/receipt. */
    transactionId: z.string().trim().optional(),
    /** "I've completed the payment". */
    confirmed: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.method === "COD") return;
    if (!MANUAL_PAYMENT_KEYS.includes(values.method as ManualPaymentMethodKey)) return;

    validateManualWalletEvidence(values, ctx);

    if (!values.confirmed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmed"],
        message: "Tick the box once you've sent the money",
      });
    }
  });

export type PaymentValues = z.infer<typeof paymentSchema>;

/** `POST /api/orders` payload — prices are re-checked server-side. */
export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        name: z.string().min(1),
        color: z.string().min(1),
        size: z.string().min(1),
        quantity: z.coerce.number().int().min(1).max(10),
        price: z.coerce.number().min(0),
      }),
    )
    .min(1, "Your bag is empty"),
  contact: z.object({
    name: z.string().trim().min(2, "Enter your name"),
    email: z.string().trim().email("Enter a valid email"),
    /**
     * Optional delivery phone: missing/null/blank → `""`; a provided value is
     * normalised (punctuation stripped) and must be a Bangladesh mobile.
     */
    phone: z.preprocess(
      (value) => (value === undefined || value === null ? "" : value),
      z
        .string()
        .trim()
        .transform(stripPhonePunctuation)
        .refine((value) => value === "" || BD_MOBILE_REGEX.test(value), BD_MOBILE_MESSAGE),
    ),
  }),
  shipping: z
    .object({
      address: z.string().trim().min(5, "Enter the delivery address"),
      city: z.string().trim().min(2, "Enter the city"),
      zip: z.string().trim().min(3, "Enter the postal code"),
      country: z.string().trim().min(2, "Enter the country"),
      method: z.enum(["standard", "express"]),
      giftWrap: z.boolean(),
      state: z.string().trim().optional(),
      saveAddress: z.boolean().optional(),
    })
    .superRefine((shipping, ctx) => {
      if (shipping.country !== "Bangladesh") return;
      if (!/^\d{4}$/.test(shipping.zip))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["zip"],
          message: "Use a 4-digit Bangladesh postal code",
        });
      const validDistrict = shipping.state
        ? isBangladeshDistrict(shipping.state, shipping.city)
        : BANGLADESH_DIVISIONS.some((division) =>
            division.districts.some((district) => district.name === shipping.city),
          );
      if (!validDistrict)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["city"],
          message: "Select a valid Bangladesh district",
        });
    }),
  payment: z
    .object({
      method: z.enum(PAYMENT_METHOD_KEYS),
      senderNumber: z.string().optional(),
      transactionId: z.string().optional(),
      screenshotUrl: z.string().optional(),
    })
    .superRefine((payment, ctx) => {
      validateManualWalletEvidence(payment, ctx);
    })
    .transform((payment) => {
      if (
        payment.method === "COD" ||
        !MANUAL_PAYMENT_KEYS.includes(payment.method as ManualPaymentMethodKey)
      ) {
        return { method: payment.method };
      }
      const walletMethod = payment.method as ManualPaymentMethodKey;
      return {
        method: payment.method,
        senderNumber: normalizeSenderNumber(payment.senderNumber, walletMethod) ?? undefined,
        transactionId: normalizeTransactionId(payment.transactionId) ?? undefined,
        screenshotUrl: normalizePaymentEvidenceSubmission(payment.screenshotUrl) ?? undefined,
      };
    }),
  couponCode: z.string().trim().optional(),
});

export type CreateOrderValues = z.infer<typeof createOrderSchema>;

/** Admin decision on a manual payment (`PATCH /api/admin/orders/[n]/payment`). */
export const paymentsAdminSchema = z.object({
  action: z.enum(["approve", "reject", "collect-cash"], {
    errorMap: () => ({ message: "Pick approve, reject or collect-cash" }),
  }),
  note: z.string().trim().max(280, "Keep the note under 280 characters").optional(),
});

export type PaymentsAdminValues = z.infer<typeof paymentsAdminSchema>;

/** Card numbers Apple-style: 4111 1111 1111 1111. */
export function formatCardNumber(value: string): string {
  return value
    .replace(/\D/g, "")
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ")
    .trim();
}

/** Auto-inserts the slash: "1225" → "12/25". */
export function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

/* -------------------------------------------------------------------------- */
/*  Auth (schemas and helpers re-exported from @/lib/validations/auth)        */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/*  Account area (dashboard)                                                  */
/* -------------------------------------------------------------------------- */

/** New/edit address form in the address book. */
export const addressSchema = z.object({
  label: z.string().trim().min(1, "Add a label like Home"),
  fullName: requiredString("Full name", 3),
  line1: requiredString("Address", 5),
  line2: z.string().trim().optional(),
  city: requiredString("City", 2),
  state: z.string().trim().optional(),
  postalCode: requiredString("Postal code", 3),
  country: z.string().min(1, "Select a country"),
  /** Optional delivery contact phone for this address. */
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || /^[+()\-\s0-9]{7,20}$/.test(value), "Enter a valid phone number"),
  isDefault: z.boolean(),
});

export type AddressValues = z.infer<typeof addressSchema>;

export const GENDER_OPTIONS = ["Female", "Male", "Non-binary", "Prefer not to say"] as const;

/** Profile details. Email is read-only in the UI but still validated. */
export const profileSchema = z.object({
  fullName: requiredString("Full name", 3),
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
  dateOfBirth: z
    .string()
    .trim()
    .min(1, "Add a date of birth")
    .refine((value) => !Number.isNaN(new Date(value).getTime()), "Enter a valid date"),
  gender: z.string().trim().min(1, "Pick an option"),
});

export type ProfileValues = z.infer<typeof profileSchema>;

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(8, "Use at least 8 characters")
      .regex(/[A-Z]/, "Add an uppercase letter")
      .regex(/\d/, "Add a number"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ["newPassword"],
    message: "Your new password must be different",
  });

export type PasswordChangeValues = z.infer<typeof passwordChangeSchema>;

/** Reasons offered when a customer requests a return or exchange. */
export const RETURN_REASONS = [
  "Size Too Small",
  "Size Too Big",
  "Wrong Item Sent",
  "Damaged/Defective",
  "Other",
] as const;

export const returnRequestSchema = z
  .object({
    orderId: z.string().min(1),
    orderItemIds: z.array(z.string().min(1)).min(1).max(20),
    type: z.enum(["REFUND", "EXCHANGE"]),
    reason: z.enum(RETURN_REASONS),
    details: z.string().trim().max(1000).optional(),
    requestedSize: z.string().trim().max(40).optional(),
    requestedColor: z.string().trim().max(60).optional(),
    images: z
      .array(
        z
          .string()
          .refine(
            (value) =>
              value.startsWith("https://res.cloudinary.com/") ||
              (value.startsWith("/uploads/") && !value.includes("..")),
            "Use an uploaded proof image",
          ),
      )
      .max(5),
  })
  .superRefine((values, ctx) => {
    if (values.reason === "Other" && (values.details ?? "").length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["details"],
        message: "Tell us a little more (10+ characters)",
      });
    }
    if (values.type === "EXCHANGE" && !values.requestedSize && !values.requestedColor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["requestedSize"],
        message: "Select a requested size or color",
      });
    }
  });

export type ReturnRequestValues = z.infer<typeof returnRequestSchema>;

export const returnAdminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
    restock: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("reject"),
    adminNote: z.string().trim().min(5).max(1000),
  }),
  z.object({ action: z.literal("complete") }),
]);

export type ReturnAdminActionValues = z.infer<typeof returnAdminActionSchema>;

/* -------------------------------------------------------------------------- */
/*  Admin console                                                             */
/* -------------------------------------------------------------------------- */

export const PRODUCT_CATEGORY_NAMES = [
  "Jackets & Coats",
  "Sweatshirts & Hoodies",
  "Sweaters & Cardigans",
  "Winter Bottoms / Trousers",
  "Winter Sets & Tracksuits",
  "Tops & Tees",
  "Innerwear & Thermals",
  "Accessories",
] as const;

export const PRODUCT_GENDERS = ["Girls", "Boys", "Unisex"] as const;

/** Age dropdowns run 0 → 12; stored with a trailing "Y" on the product. */
export const AGE_OPTIONS = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
] as const;

/** Size grid offered by the product form. */
export const PRODUCT_SIZE_OPTIONS = [
  "2T",
  "3T",
  "4T",
  "5",
  "6",
  "7",
  "8",
  "10",
  "12",
  "14",
  "One Size",
] as const;

const optionalNumber = (message: string) =>
  z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? undefined : value),
    z.coerce.number().min(0, message).optional(),
  );

const colourSchema = z.object({
  name: z.string().trim().min(1, "Name the colour"),
  hex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex value like #F472B6"),
});

const adminProductVariantSchema = z.object({
  size: z.enum(PRODUCT_SIZE_OPTIONS),
  color: z.string().trim().min(1, "Name the colour"),
  stock: z.coerce.number().int("Whole units only").min(0, "Stock can't be negative"),
  sku: z.string().trim().optional(),
});

export const adminProductSchema = z
  .object({
    /* Basic info */
    name: requiredString("Product name", 3),
    description: z
      .string()
      .trim()
      .min(10, "Add a description of at least 10 characters")
      .max(4000, "Keep the description under 4,000 characters"),
    category: z
      .union([z.enum(PRODUCT_CATEGORY_NAMES), z.literal("")])
      .refine(
        (value): value is (typeof PRODUCT_CATEGORY_NAMES)[number] =>
          PRODUCT_CATEGORY_NAMES.includes(value as (typeof PRODUCT_CATEGORY_NAMES)[number]),
        "Pick a category",
      ),
    categories: z.array(z.enum(PRODUCT_CATEGORY_NAMES)).min(1, "Assign at least one category"),
    gender: z.enum(PRODUCT_GENDERS, {
      errorMap: () => ({ message: "Pick who it's for" }),
    }),
    ageMin: z.enum(AGE_OPTIONS),
    ageMax: z.enum(AGE_OPTIONS),

    /* Pricing */
    price: z.coerce.number().positive("Price must be greater than 0"),
    compareAtPrice: optionalNumber("Enter a valid compare-at price"),
    costPrice: optionalNumber("Enter a valid cost"),

    /* Inventory */
    sku: z
      .string()
      .trim()
      .min(3, "SKU needs at least 3 characters")
      .regex(/^[A-Z0-9-]+$/, "Use capitals, numbers and hyphens"),
    stock: z.coerce.number().int("Whole units only").min(0, "Stock can't be negative"),
    lowStockThreshold: z.coerce
      .number()
      .int("Whole units only")
      .min(0, "Threshold can't be negative"),
    trackInventory: z.boolean(),

    /* Variants */
    colors: z.array(colourSchema).min(1, "Add at least one colour"),
    sizes: z.array(z.enum(PRODUCT_SIZE_OPTIONS)).min(1, "Pick at least one size"),
    variants: z.array(adminProductVariantSchema),

    /*
     * Media — the gallery in display order (first = cover): uploaded Cloudinary
     * or `/uploads/…` URLs, external image URLs, or legacy placeholder tokens.
     */
    images: z
      .array(
        z
          .string()
          .trim()
          .max(2048, "Image URL is too long")
          .refine(isProductImageEntry, "Each image must be an uploaded image or an http(s) URL"),
      )
      .max(PRODUCT_IMAGES_MAX, `Keep it to ${PRODUCT_IMAGES_MAX} images or fewer`),

    /* SEO */
    metaTitle: z.string().trim().max(70, "Keep the meta title under 70 characters").optional(),
    metaDescription: z
      .string()
      .trim()
      .max(160, "Keep the meta description under 160 characters")
      .optional(),
    slug: z
      .string()
      .trim()
      .min(3, "Slug needs at least 3 characters")
      .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens"),

    /* Status */
    active: z.boolean(),
    featured: z.boolean(),
    virtualBoutique: z.boolean(),
    newArrival: z.boolean(),
    bestSeller: z.boolean(),
    featuredOrder: z.coerce.number().int().min(0).max(9999),
    badge: z.enum(["none", "New", "Sale", "Bestseller", "Organic"]),
  })
  .refine((values) => values.categories.includes(values.category), {
    path: ["categories"],
    message: "The primary category must be assigned",
  })
  .refine((values) => Number(values.ageMax) >= Number(values.ageMin), {
    path: ["ageMax"],
    message: "Max age must be at least the min age",
  })
  .refine((values) => values.compareAtPrice === undefined || values.compareAtPrice > values.price, {
    path: ["compareAtPrice"],
    message: "Compare-at price should be higher than the price",
  });

export type AdminProductValues = z.infer<typeof adminProductSchema>;
/** Raw form values — numeric fields arrive as strings before Zod coerces them. */
export type AdminProductFormInput = z.input<typeof adminProductSchema>;

/**
 * The slice of a product an **SEO manager** may change: the URL slug, the
 * metadata, the badge, publication and display placement (`featuredOrder`,
 * `virtualBoutique`, `newArrival`, `bestSeller`). Name, description, pricing,
 * media and stock stay with the inventory team — `saveProductSeoAction` only
 * writes the fields below.
 */
export const adminProductSeoSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(3, "Slug needs at least 3 characters")
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens")
    .optional(),
  metaTitle: z.string().trim().max(70, "Keep the meta title under 70 characters").optional(),
  metaDescription: z
    .string()
    .trim()
    .max(160, "Keep the meta description under 160 characters")
    .optional(),
  badge: z.enum(["none", "New", "Sale", "Bestseller", "Organic"]).optional(),
  categories: z.array(z.enum(PRODUCT_CATEGORY_NAMES)).optional(),
  active: z.boolean().optional(),
  featured: z.boolean().optional(),
  featuredOrder: z.coerce.number().int().min(0).max(9999).optional(),
  virtualBoutique: z.boolean().optional(),
  newArrival: z.boolean().optional(),
  bestSeller: z.boolean().optional(),
});

export type AdminProductSeoValues = z.infer<typeof adminProductSeoSchema>;
export type AdminProductSeoFormInput = z.input<typeof adminProductSeoSchema>;

export const COUPON_TYPES = ["percentage", "fixed", "free-shipping"] as const;

export const adminCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, "Codes need at least 3 characters")
      .regex(/^[A-Za-z0-9-]+$/, "Letters, numbers and hyphens only"),
    type: z.enum(COUPON_TYPES, {
      errorMap: () => ({ message: "Pick a coupon type" }),
    }),
    value: z.coerce.number().min(0, "Value can't be negative"),
    minOrder: z.coerce.number().min(0, "Minimum order can't be negative"),
    usageLimit: z.coerce.number().int("Whole numbers only").min(0, "Use 0 for unlimited"),
    startsAt: z.string().trim().min(1, "Pick a start date"),
    endsAt: z.string().trim().min(1, "Pick an end date"),
    categories: z.array(z.string()),
    active: z.boolean(),
  })
  .refine((values) => values.type !== "percentage" || (values.value > 0 && values.value <= 100), {
    path: ["value"],
    message: "A percentage must be between 1 and 100",
  })
  .refine((values) => values.type !== "fixed" || values.value > 0, {
    path: ["value"],
    message: "Enter the amount to take off",
  })
  .refine((values) => values.endsAt >= values.startsAt, {
    path: ["endsAt"],
    message: "End date must be on or after the start date",
  });

export type AdminCouponValues = z.infer<typeof adminCouponSchema>;
export type AdminCouponFormInput = z.input<typeof adminCouponSchema>;

export const adminCategorySchema = z.object({
  name: requiredString("Category name", 2),
  slug: z
    .string()
    .trim()
    .min(2, "Slug needs at least 2 characters")
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens"),
  emoji: z.string().trim().min(1, "Pick an emoji").max(4, "One emoji only"),
  description: z.string().trim().max(160, "Keep it under 160 characters").optional(),
  /** Empty string means "top level". */
  parent: z.string(),
  /** Cover image uploaded through `/api/admin/upload`; empty/omitted = none. */
  image: z
    .string()
    .trim()
    .max(2048, "Image URL is too long")
    .refine(
      (value) => value === "" || isSafeImageReference(value),
      "Upload an image or use an http(s) URL",
    )
    .optional(),
});

export type AdminCategoryValues = z.infer<typeof adminCategorySchema>;

const optionalEmail = z
  .string()
  .trim()
  .refine((value) => value === "" || z.string().email().safeParse(value).success, {
    message: "Enter a valid email",
  });

export const settingsGeneralSchema = z.object({
  storeName: requiredString("Store name", 2),
  storeEmail: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .min(1, "Phone is required")
    .regex(/^[+()\-\s0-9]{7,20}$/, "Enter a valid phone number"),
  address: requiredString("Address", 5),
  currency: z.enum(["USD", "EUR", "GBP", "BDT"]),
  timezone: z.string().min(1, "Pick a timezone"),
});

export type SettingsGeneralValues = z.infer<typeof settingsGeneralSchema>;

export const settingsShippingSchema = z.object({
  freeShippingThreshold: z.coerce.number().min(0, "Can't be negative"),
  standardRate: z.coerce.number().min(0, "Can't be negative"),
  expressRate: z.coerce.number().min(0, "Can't be negative"),
  giftWrapPrice: z.coerce.number().min(0, "Can't be negative"),
});

export type SettingsShippingValues = z.infer<typeof settingsShippingSchema>;
export type SettingsShippingFormInput = z.input<typeof settingsShippingSchema>;

export const settingsPaymentsSchema = z.object({
  stripeKey: z.string().trim().min(8, "Enter a Stripe key"),
  stripeEnabled: z.boolean(),
  bkashMerchantId: z.string().trim().min(3, "Enter the bKash merchant ID"),
  bkashEnabled: z.boolean(),
  sslcommerzStoreId: z.string().trim().min(3, "Enter the SSLCommerz store ID"),
  sslcommerzEnabled: z.boolean(),
});

export type SettingsPaymentsValues = z.infer<typeof settingsPaymentsSchema>;

export const settingsNotificationsSchema = z.object({
  orderConfirmation: z.boolean(),
  shippingUpdate: z.boolean(),
  lowStockAlert: z.boolean(),
  adminEmail: optionalEmail,
});

export type SettingsNotificationsValues = z.infer<typeof settingsNotificationsSchema>;

const isSafeLocalPath = (value: string) =>
  value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") && !/\s/.test(value);

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !/\s/.test(value);
  } catch {
    return false;
  }
};

/** An image reference we are willing to store: a local path or an http(s) URL. */
function isSafeImageReference(value: string): boolean {
  return isSafeLocalPath(value) || isHttpUrl(value);
}

/**
 * One `Product.images` entry: an image reference, or a legacy placeholder
 * token (`floral-summer-dress-1`) that renders as branded artwork.
 */
function isProductImageEntry(value: string): boolean {
  return isSafeImageReference(value) || /^[a-z0-9][a-z0-9-]*$/.test(value);
}

const safeHeroMediaUrl = (value: string) =>
  value === "" || isSafeLocalPath(value) || isHttpUrl(value);

const safeHeroLink = (value: string) =>
  value === "" || value.startsWith("#") || isSafeLocalPath(value) || isHttpUrl(value);

export const settingsHeroSchema = z
  .object({
    heroTitle: z.string().trim().max(160, "Keep the title under 160 characters"),
    heroSubtitle: z.string().trim().max(500, "Keep the subtitle under 500 characters"),
    heroBadgeText: z.string().trim().max(100, "Keep the badge under 100 characters"),
    heroMediaUrl: z
      .string()
      .trim()
      .max(2048, "Media URL is too long")
      .refine(safeHeroMediaUrl, "Use an http(s) URL or a local path"),
    heroMediaType: z.enum(["video", "image"]),
    primaryCtaText: z.string().trim().max(80, "Keep the button label under 80 characters"),
    primaryCtaLink: z
      .string()
      .trim()
      .max(2048, "Link is too long")
      .refine(safeHeroLink, "Use an http(s) URL, local path, or anchor"),
    secondaryCtaText: z.string().trim().max(80, "Keep the button label under 80 characters"),
    secondaryCtaLink: z
      .string()
      .trim()
      .max(2048, "Link is too long")
      .refine(safeHeroLink, "Use an http(s) URL, local path, or anchor"),
  })
  .superRefine((values, context) => {
    // The storefront renders `<img>` or `<video>` from heroMediaType, so a
    // mismatched URL would show a broken hero. Unknown kinds are allowed.
    const kind = mediaKindFromUrl(values.heroMediaUrl);
    if (values.heroMediaType === "image" && kind === "video") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["heroMediaUrl"],
        message: "This is a video — upload an image, or switch the media type to Video.",
      });
    }
    if (values.heroMediaType === "video" && kind === "image") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["heroMediaUrl"],
        message: "This is an image — use a video URL, or switch the media type to Image.",
      });
    }
  });

export type SettingsHeroValues = z.infer<typeof settingsHeroSchema>;

/* -------------------------------------------------------------------------- */
/*  Theme settings                                                           */
/* -------------------------------------------------------------------------- */

import {
  THEME_PRESET_IDS,
  isValidHex,
  type ThemePresetId,
} from "@/lib/theme-settings";

const hexColor = z
  .string()
  .trim()
  .refine(isValidHex, "Use a valid HEX color (e.g. #1A2B3C)");

export const themeColorsSchema = z.object({
  primary: hexColor,
  secondary: hexColor,
  accent: hexColor,
  background: hexColor,
  surface: hexColor,
  foreground: hexColor,
  mutedForeground: hexColor,
  border: hexColor,
  buttonBg: hexColor,
  buttonForeground: hexColor,
});

/* -------------------------------------------------------------------------- */
/*  Design token schemas                                                      */
/* -------------------------------------------------------------------------- */

const fontFamily = z.string().min(1, "Choose a font family");
const weight = z.number().int().min(100).max(900);
const sizeToken = z.string().min(1, "Provide a size");
const scale = z.number().min(1).max(4);
const lineHeight = z.number().min(1).max(3);
const spacingToken = z.string().min(1, "Provide a spacing value");

export const typographySchema = z.object({
  headingFont: fontFamily,
  bodyFont: fontFamily,
  headingWeight: weight,
  bodyWeight: weight,
  baseFontSize: sizeToken,
  headingScale: scale,
  bodyLineHeight: lineHeight,
  headingLineHeight: lineHeight,
  letterSpacing: spacingToken,
});

export const radiusSchema = z.object({
  sm: sizeToken,
  md: sizeToken,
  lg: sizeToken,
  card: sizeToken,
  button: sizeToken,
  input: sizeToken,
});

export const shadowsSchema = z.object({
  sm: sizeToken,
  md: sizeToken,
  lg: sizeToken,
  card: sizeToken,
  button: sizeToken,
});

export const bordersSchema = z.object({
  width: sizeToken,
  style: z.enum(["solid", "dashed", "dotted"]),
});

export const headerSchema = z.object({
  style: z.enum(["solid", "glass", "transparent"]),
  bg: sizeToken,
  navFontSize: sizeToken,
  navSpacing: spacingToken,
  borderStyle: z.enum(["border", "shadow", "none"]),
  navLinkStyle: z.enum(["underline", "pill", "plain"]),
});

export const buttonsSchema = z.object({
  shape: z.enum(["pill", "rounded", "sharp"]),
  radius: sizeToken,
  height: sizeToken,
  paddingX: sizeToken,
  paddingY: sizeToken,
  fontWeight: weight,
  fontSize: sizeToken,
  hoverStyle: z.enum(["lift", "glow", "fill", "none"]),
  transition: sizeToken,
  primaryStyle: z.enum(["solid", "outline", "gradient"]),
  secondaryStyle: z.enum(["solid", "outline", "ghost"]),
});

export const cardsSchema = z.object({
  radius: sizeToken,
  border: z.enum(["none", "hairline", "strong"]),
  shadow: z.enum(["none", "sm", "md", "lg"]),
  imageStyle: z.enum(["contain", "cover", "rounded"]),
  titleSize: sizeToken,
  priceSize: sizeToken,
  badgeStyle: z.enum(["pill", "sharp", "rounded"]),
  padding: sizeToken,
  hover: z.enum(["lift", "glow", "none"]),
});

export const layoutSchema = z.object({
  containerWidth: sizeToken,
  sectionSpacing: spacingToken,
  pagePaddingX: spacingToken,
  gridGap: spacingToken,
  gridCols: z.number().int().min(2).max(6),
  cardGap: spacingToken,
  headingSpacing: spacingToken,
});

export const footerSchema = z.object({
  bg: sizeToken,
  textColor: sizeToken,
  spacing: spacingToken,
  border: z.enum(["none", "hairline", "strong"]),
  linkStyle: z.enum(["underline", "plain", "hover"]),
});

export const designConfigSchema = z.object({
  typography: typographySchema,
  radius: radiusSchema,
  shadows: shadowsSchema,
  borders: bordersSchema,
  header: headerSchema,
  buttons: buttonsSchema,
  cards: cardsSchema,
  layout: layoutSchema,
  footer: footerSchema,
});

/** A preset's persisted state: colors + design, validated together. */
export const themePresetStateSchema = z.object({
  colors: themeColorsSchema,
  design: designConfigSchema,
});

/** `presets` is keyed by each built-in preset id, all validated independently. */
const THEME_PRESET_TUPLE = THEME_PRESET_IDS as [ThemePresetId, ...ThemePresetId[]];

export const themePresetIdSchema = z.enum(THEME_PRESET_TUPLE);

export const themeSettingsSchema = z.object({
  activeTheme: z.enum(THEME_PRESET_TUPLE),
  presets: z.record(
    themePresetIdSchema,
    themePresetStateSchema,
  ),
});

export type ThemeSettingsValues = z.infer<typeof themeSettingsSchema>;
