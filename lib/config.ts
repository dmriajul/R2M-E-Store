/**
 * Central runtime configuration.
 *
 * Everything here reads from the environment but never throws when a value is
 * missing — each getter falls back to the demo value the storefront already
 * uses, so `npm run dev` works on a bare checkout.
 */

import { isCloudinaryConfigured, isDatabaseConfigured, isSSLCommerzEnabled } from "@/lib/integrations";

/* -------------------------------------------------------------------------- */
/*  Currency                                                                  */
/* -------------------------------------------------------------------------- */

export type CurrencyCode = "USD" | "EUR" | "GBP" | "BDT";

const SYMBOLS: Readonly<Record<CurrencyCode, string>> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  BDT: "৳",
};

/** Default is BDT for Bangladesh market. */
export const STORE_CURRENCY: CurrencyCode = ((): CurrencyCode => {
  const raw = (process.env.NEXT_PUBLIC_CURRENCY ?? "BDT").toUpperCase();
  return raw in SYMBOLS ? (raw as CurrencyCode) : "BDT";
})();

export function currencySymbol(code: CurrencyCode = STORE_CURRENCY): string {
  return SYMBOLS[code] ?? "৳";
}

/**
 * Format money in BDT style — no decimals.
 * Examples: "৳3,499", "৳80", "৳5,000"
 */
export function formatMoney(amount: number, code: CurrencyCode = STORE_CURRENCY): string {
  const symbol = currencySymbol(code);
  // Format with thousands separator, no decimals
  const formatted = new Intl.NumberFormat("en-BD", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${symbol}${formatted}`;
}

/* -------------------------------------------------------------------------- */
/*  Store                                                                     */
/* -------------------------------------------------------------------------- */

export const STORE = {
  name: process.env.NEXT_PUBLIC_STORE_NAME ?? "Mukra",
  /** Free shipping threshold in BDT */
  freeShippingThreshold: Number(process.env.NEXT_PUBLIC_FREE_SHIPPING_THRESHOLD ?? 5000),
  supportEmail: process.env.STORE_SUPPORT_EMAIL ?? "support@mukrashop.com",
} as const;

/* -------------------------------------------------------------------------- */
/*  Shipping Rates                                                            */
/* -------------------------------------------------------------------------- */

export const SHIPPING_RATES = {
  /** Inside Dhaka — 1-2 days delivery */
  standard: 80,
  /** Outside Dhaka — 3-5 days delivery */
  express: 150,
  /** Gift wrap option */
  giftWrap: 50,
  /** Free shipping threshold */
  freeThreshold: 5000,
} as const;

/* -------------------------------------------------------------------------- */
/*  Payments                                                                  */
/* -------------------------------------------------------------------------- */

export type ManualWalletConfigKey = "BKASH" | "NAGAD" | "ROCKET";

export interface MerchantPaymentNumbers {
  readonly BKASH: readonly string[];
  readonly NAGAD: readonly string[];
  readonly ROCKET: readonly string[];
}

export const DEFAULT_PAYMENT_NUMBERS: MerchantPaymentNumbers = {
  BKASH: ["+8801707302038"],
  NAGAD: ["+8801707302038"],
  ROCKET: ["+8801954447017"],
} as const;

const QUOTE_OR_CONTROL_CHARS = /["'`“”‘’\\\u0000-\u001F\u007F]/;
const warnedConfigIssues = new Set<string>();

function warnPaymentConfigOnce(key: string, message: string): void {
  if (warnedConfigIssues.has(key)) return;
  warnedConfigIssues.add(key);
  console.warn(`[config:payments] ${message}`);
}

/**
 * Validates and canonicalizes a single configured merchant wallet number to
 * `+8801…` form (11-digit BD mobile, plus 12-digit check-digit accounts for
 * Rocket). Rejects empty, quoted, or malformed strings.
 */
export function validateConfiguredWalletNumber(
  raw: unknown,
  method: ManualWalletConfigKey,
): string | null {
  if (typeof raw !== "string") return null;
  if (QUOTE_OR_CONTROL_CHARS.test(raw)) return null;

  const trimmed = raw.trim();
  if (!trimmed || !/^(?:\+880|880|00880|0)1[3-9]\d{8,9}$/.test(trimmed)) return null;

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

type ParsedWalletOverride =
  | { state: "unset" }
  | { state: "valid"; numbers: string[] }
  | { state: "invalid" };

function parseWalletNumbersOverride(
  raw: string | undefined,
  method: ManualWalletConfigKey,
): ParsedWalletOverride {
  if (raw === undefined) return { state: "unset" };
  if (QUOTE_OR_CONTROL_CHARS.test(raw)) return { state: "invalid" };
  if (raw.trim() === "") return { state: "invalid" };

  const segments = raw.split(",");
  const canonical: string[] = [];
  for (const segment of segments) {
    const normalized = validateConfiguredWalletNumber(segment, method);
    if (!normalized) {
      return { state: "invalid" };
    }
    if (!canonical.includes(normalized)) {
      canonical.push(normalized);
    }
  }

  return canonical.length > 0 ? { state: "valid", numbers: canonical } : { state: "invalid" };
}

/**
 * Client-side cache hydrated by `CheckoutPage` (Server Component) so runtime
 * server-side `PAYMENT_*_NUMBERS` overrides match identically across SSR,
 * browser hydration, client validation, and server API validation without
 * bundling server-only env vars into client JavaScript.
 */
let hydratedClientPaymentNumbers: MerchantPaymentNumbers | null = null;

export function setHydratedPaymentNumbers(numbers: MerchantPaymentNumbers | null): void {
  if (!numbers) {
    hydratedClientPaymentNumbers = null;
    return;
  }
  const sanitizeList = (
    entries: readonly string[] | undefined,
    method: ManualWalletConfigKey,
  ): readonly string[] => {
    if (!entries || entries.length === 0) return [...DEFAULT_PAYMENT_NUMBERS[method]];
    const valid: string[] = [];
    for (const entry of entries) {
      const normalized = validateConfiguredWalletNumber(entry, method);
      if (!normalized) return [...DEFAULT_PAYMENT_NUMBERS[method]];
      if (!valid.includes(normalized)) valid.push(normalized);
    }
    return valid.length > 0 ? valid : [...DEFAULT_PAYMENT_NUMBERS[method]];
  };

  hydratedClientPaymentNumbers = {
    BKASH: sanitizeList(numbers.BKASH, "BKASH"),
    NAGAD: sanitizeList(numbers.NAGAD, "NAGAD"),
    ROCKET: sanitizeList(numbers.ROCKET, "ROCKET"),
  };
}

function readStaticWalletEnv(method: ManualWalletConfigKey): {
  publicRaw: string | undefined;
  serverRaw: string | undefined;
} {
  // Next.js SWC only inlines statically referenced `process.env.NEXT_PUBLIC_*`
  // properties in client bundles — never dynamic `process.env[name]` lookups.
  const isServer = typeof window === "undefined";
  switch (method) {
    case "BKASH":
      return {
        publicRaw: process.env.NEXT_PUBLIC_PAYMENT_BKASH_NUMBERS,
        serverRaw: isServer ? process.env.PAYMENT_BKASH_NUMBERS : undefined,
      };
    case "NAGAD":
      return {
        publicRaw: process.env.NEXT_PUBLIC_PAYMENT_NAGAD_NUMBERS,
        serverRaw: isServer ? process.env.PAYMENT_NAGAD_NUMBERS : undefined,
      };
    case "ROCKET":
      return {
        publicRaw: process.env.NEXT_PUBLIC_PAYMENT_ROCKET_NUMBERS,
        serverRaw: isServer ? process.env.PAYMENT_ROCKET_NUMBERS : undefined,
      };
  }
}

/**
 * Resolves the effective merchant receiver numbers for `method`, validating
 * every entry and falling back safely to the approved MUKRA default whenever
 * an override is unset, malformed, quoted, or conflicting.
 */
export function resolveMerchantWalletNumbers(
  method: ManualWalletConfigKey,
  explicitEnv?: { publicRaw?: string; serverRaw?: string },
): string[] {
  if (!explicitEnv && typeof window !== "undefined" && hydratedClientPaymentNumbers) {
    return [...hydratedClientPaymentNumbers[method]];
  }

  const fallback = [...DEFAULT_PAYMENT_NUMBERS[method]];
  const { publicRaw, serverRaw } = explicitEnv ?? readStaticWalletEnv(method);

  const pub = parseWalletNumbersOverride(publicRaw, method);
  const srv = parseWalletNumbersOverride(serverRaw, method);

  if (pub.state === "invalid") {
    warnPaymentConfigOnce(
      `invalid-public-${method}`,
      `Invalid NEXT_PUBLIC_PAYMENT_${method}_NUMBERS value; falling back to default.`,
    );
    return fallback;
  }
  if (srv.state === "invalid") {
    warnPaymentConfigOnce(
      `invalid-server-${method}`,
      `Invalid PAYMENT_${method}_NUMBERS value; falling back to default.`,
    );
    return fallback;
  }

  if (pub.state === "valid" && srv.state === "valid") {
    if (pub.numbers.join(",") !== srv.numbers.join(",")) {
      warnPaymentConfigOnce(
        `conflict-${method}`,
        `Conflicting NEXT_PUBLIC_PAYMENT_${method}_NUMBERS and PAYMENT_${method}_NUMBERS values; falling back to default.`,
      );
      return fallback;
    }
    return pub.numbers;
  }

  if (pub.state === "valid") return pub.numbers;
  if (srv.state === "valid") return srv.numbers;
  return fallback;
}

export function getPaymentNumbers(): MerchantPaymentNumbers {
  return {
    BKASH: resolveMerchantWalletNumbers("BKASH"),
    NAGAD: resolveMerchantWalletNumbers("NAGAD"),
    ROCKET: resolveMerchantWalletNumbers("ROCKET"),
  };
}

export const PAYMENT_NUMBERS: MerchantPaymentNumbers = {
  get BKASH() {
    return resolveMerchantWalletNumbers("BKASH");
  },
  get NAGAD() {
    return resolveMerchantWalletNumbers("NAGAD");
  },
  get ROCKET() {
    return resolveMerchantWalletNumbers("ROCKET");
  },
};

export const SSLCOMMERZ = {
  enabled: isSSLCommerzEnabled(),
  storeId: process.env.SSLCOMMERZ_STORE_ID ?? "",
  sandbox: process.env.SSLCOMMERZ_SANDBOX !== "false",
} as const;

/* -------------------------------------------------------------------------- */
/*  Feature flags                                                             */
/* -------------------------------------------------------------------------- */

export const FEATURES = {
  database: isDatabaseConfigured(),
  cloudinary: isCloudinaryConfigured(),
  sslcommerz: SSLCOMMERZ.enabled,
  /** Auth provider available; login also requires configured Turnstile verification. */
  auth: true,

  /* ---------------------------------------------------------------------- */
  /*  Storefront surfaces currently switched off                             */
  /* ---------------------------------------------------------------------- */
  /*  Both components still exist and still compile — they are simply not
      rendered. Flip either flag back to `true` to restore the surface; no
      other change is needed.

        • welcomeOverlay  → components/ui/WelcomeOverlay.tsx
                            full-screen "Welcome to MUKRA" intro, once per
                            browser session.

        • virtualBoutique → components/sections/VirtualBoutique.tsx
                            scroll-driven showcase section on the home page,
                            fed by products flagged `virtualBoutique`.       */

  /** Session intro overlay. Currently hidden. */
  welcomeOverlay: false,
  /** Scroll-driven Virtual Boutique section. Currently hidden. */
  virtualBoutique: false,
} as const;

/** Auth.js needs a secret; the demo fallback keeps local/dev builds signed-in-able. */
export const AUTH_SECRET =
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET ||
  (process.env.NODE_ENV !== "production"
    ? "mukra-demo-secret-change-me-in-production"
    : undefined);

export const AUTH_URL = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000";

/** Server-side summary shown by `/api/health` and the admin console footer. */
export function integrationStatus() {
  return {
    database: FEATURES.database ? "configured" : "unconfigured",
    cloudinary: FEATURES.cloudinary ? "configured" : "local-disk",
    sslcommerz: FEATURES.sslcommerz ? "enabled" : "disabled",
    currency: STORE_CURRENCY,
  } as const;
}
