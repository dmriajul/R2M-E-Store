import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { useLanguageStore, type Language } from "@/store/useLanguageStore";

/** Merge conditional class names and resolve conflicting Tailwind utilities. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format a numeric price as a localized BDT currency string.
 * Uses Bangladeshi Taka (৳) with no decimals.
 */
export function formatPrice(
  amount: number,
  currency: string = "BDT",
  locale: string = "en-BD",
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format price for Bengali locale display.
 */
export function formatPriceBn(amount: number): string {
  return new Intl.NumberFormat("bn-BD", {
    style: "currency",
    currency: "BDT",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Build a URL-safe slug from an arbitrary string. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/** Formats an ISO date for delivery estimates, e.g. "Friday, 17 October". */
export function formatDeliveryDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
}

/* -------------------------------------------------------------------------- */
/*  Deterministic date formatting (dashboard)                                 */
/*                                                                            */
/*  Order stamps are rendered during SSR *and* on hydration, so they must not  */
/*  depend on the visitor's clock or locale — every helper below reads the     */
/*  UTC fields of a fixed ISO instant. That keeps the server HTML and the      */
/*  client render byte-identical (no hydration mismatch, no ICU variance).     */
/* -------------------------------------------------------------------------- */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function parseIso(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function unitLabel(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** "Sep 26, 2026" — pinned to UTC so SSR and hydration agree. */
export function formatShortDate(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  const month = MONTHS[date.getUTCMonth()] ?? "";
  return `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

/** "Oct 1, 2026, 9:00 AM" — used by the tracking timeline. */
export function formatStamp(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;

  const month = MONTHS[date.getUTCMonth()] ?? "";
  const hour24 = date.getUTCHours();
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const meridiem = hour24 < 12 ? "AM" : "PM";

  return `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}, ${hour}:${minutes} ${meridiem}`;
}

/**
 * Relative label between two fixed instants: "2 hours ago", "3 days ago",
 * "yesterday", "tomorrow", "in 2 days", "1 week ago".
 *
 * `anchorIso` is the moment the copy is written against, so the
 * copy never drifts between the server and the browser.
 */
export function formatRelative(iso: string, anchorIso: string): string {
  const target = parseIso(iso);
  const anchor = parseIso(anchorIso);
  if (!target || !anchor) return "";

  const diff = target.getTime() - anchor.getTime();
  const abs = Math.abs(diff);

  // Calendar-day distance, so "tomorrow at midnight" reads as tomorrow even
  // though it is only a few hours away.
  const days = Math.round(
    (Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()) -
      Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate())) /
      86_400_000,
  );

  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";

  const distance = Math.abs(days);

  const text =
    abs < 3_600_000
      ? unitLabel(Math.max(1, Math.round(abs / 60_000)), "minute")
      : abs < 86_400_000
        ? unitLabel(Math.max(1, Math.round(abs / 3_600_000)), "hour")
        : distance < 7
          ? unitLabel(distance, "day")
          : unitLabel(Math.max(1, Math.round(distance / 7)), "week");

  return diff < 0 ? `${text} ago` : `in ${text}`;
}

/** "Sarah Ahmed" → "SA"; falls back to the brand initials for empty names. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return `${first}${last}`.toUpperCase() || "LL";
}

/** "2025-01-10" → "January 2025". */
export function formatMonthYear(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  const long = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return long;
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** "Wednesday, October 1, 2026" — UTC-pinned like the other admin helpers. */
export function formatLongDate(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;

  const weekday = WEEKDAYS[date.getUTCDay()] ?? "";
  const month = MONTHS_LONG[date.getUTCMonth()] ?? "";
  return `${weekday}, ${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

/** "Oct 1" — compact chart/tooltip label. */
export function formatDayMonth(iso: string): string {
  const date = parseIso(iso);
  if (!date) return iso;
  const month = MONTHS[date.getUTCMonth()] ?? "";
  return `${month} ${date.getUTCDate()}`;
}

/* -------------------------------------------------------------------------- */
/*  i18n helpers                                                              */
/* -------------------------------------------------------------------------- */

/** Get localized text based on current language setting. */
export function t(key: string, language?: Language): string {
  const lang = language ?? useLanguageStore.getState().language;

  const translations: Record<string, Record<Language, string>> = {
    // Navigation
    "nav.home": { en: "Home", bn: "হোম" },
    "nav.shop": { en: "Shop", bn: "দেখুন" },
    "nav.collections": { en: "Collections", bn: "সংগ্রহ" },
    "nav.about": { en: "About", bn: "পরিচয়" },
    "nav.search": { en: "Search", bn: "অনুসন্ধান" },
    "nav.cart": { en: "Cart", bn: "কার্ট" },
    "nav.account": { en: "Account", bn: "অ্যাকাউন্ট" },

    // Hero
    "hero.title": {
      en: "Where Magic Meets Style",
      bn: "যেখানে জাদু আর শৈলীর মিলন ঘটে",
    },
    "hero.subtitle": {
      en: "Discover beautifully crafted, comfy & stylish clothing for your little ones. Ages 0–14 Y.",
      bn: "আপনার স্নিগ্ধ ছোট্টদের জন্য সুন্দরভাবে তৈরি, আরামদায়ক এবং আকর্ষণীয় পোশাক আবিষ্কার করুন। ০-১৪ বছর বয়স।",
    },

    // Homepage sections
    "sections.featured": { en: "Featured Products", bn: "বিশেষ পণ্যসমূহ" },
    "sections.collections": {
      en: "Shop By Category",
      bn: "ক্যাটাগরি অনুযায়ী কেনাকাটা করুন",
    },
    "sections.newArrivals": { en: "New Arrivals", bn: "নতুন সংগ্রহ" },
    "sections.bestSellers": { en: "Best Sellers", bn: "জনপ্রিয় পোশাক" },
    "sections.featuredEyebrow": { en: "Featured", bn: "বিশেষ নির্বাচন" },
    "sections.newArrivalsEyebrow": { en: "Just Landed", bn: "নতুন এসেছে" },
    "sections.bestSellersEyebrow": {
      en: "Loved by Families",
      bn: "পরিবারের পছন্দ",
    },
    "sections.featuredDescription": {
      en: "A curated selection from the current release. Each piece is made in small numbers and finished by hand.",
      bn: "বর্তমান সংগ্রহ থেকে বাছাই করা বিশেষ পোশাক। প্রতিটি সীমিত সংখ্যায় তৈরি ও যত্নসহকারে সম্পন্ন।",
    },
    "sections.newArrivalsDescription": {
      en: "Discover the latest pieces added to the MUKRA collection.",
      bn: "MUKRA সংগ্রহে সদ্য যুক্ত হওয়া পোশাকগুলো দেখুন।",
    },
    "sections.bestSellersDescription": {
      en: "Explore the pieces families keep coming back for.",
      bn: "পরিবারগুলোর বারবার পছন্দের পোশাকগুলো দেখুন।",
    },
    "sections.featuresEyebrow": { en: "Why Mukra", bn: "কেন মুকরা" },
    "sections.features": {
      en: "The Mukra Standard",
      bn: "মুকরার মানক",
    },
    "sections.featuresDescription": {
      en: "Thoughtful details behind every order. These are the promises we keep, whether the wardrobe is full or just being unpacked.",
      bn: "প্রতিটি অর্ডারের পেছনে রয়েছে যত্নশীল বিস্তারিত ও আমাদের প্রতিশ্রুতি, ওয়ারড্রোব পূর্ণ হোক বা সদ্য খোলা।",
    },
    "sections.featuresCloser": {
      en: "Designed for the few · Built to last",
      bn: "অল্প প্রিয়জনদের জন্য · টেকসই তৈরি",
    },
    "sections.emptyTitle": {
      en: "The collection is being curated",
      bn: "সংগ্রহ প্রস্তুত করা হচ্ছে",
    },
    "sections.emptyDescription": {
      en: "Our new pieces are almost ready. Check back soon, or browse the full collection meanwhile.",
      bn: "আমাদের নতুন পোশাক প্রায় তৈরি। শীঘ্রই ফিরে দেখুন, অথবা এর মধ্যে সম্পূর্ণ সংগ্রহ ঘুরে দেখুন।",
    },
    "sections.browseCollection": {
      en: "Browse the Collection",
      bn: "সংগ্রহ দেখুন",
    },
    "sections.clearFilters": {
      en: "Clear Filters",
      bn: "ফিল্টার মুছুন",
    },
    "sections.backToHome": {
      en: "Back to Home",
      bn: "হোমে ফিরুন",
    },
    "sections.catalogueEmptyEyebrow": {
      en: "Curated in small numbers",
      bn: "অল্প সংখ্যায় বাছাই করা",
    },
    "sections.catalogueEmptyTitle": {
      en: "The collection is being curated",
      bn: "সংগ্রহ প্রস্তুত করা হচ্ছে",
    },
    "sections.catalogueEmptyDescription": {
      en: "Our next release is in its final stitch. New pieces are coming soon. Browse categories to explore the collection.",
      bn: "আমাদের পরবর্তী সংগ্রহ শেষ পর্যায়ে। নতুন পোশাক শীঘ্রই আসছে। সংগ্রহটি দেখতে ক্যাটাগরিগুলো ঘুরে দেখুন।",
    },
    "sections.catalogueEmptySecondaryCta": {
      en: "Browse Categories",
      bn: "ক্যাটাগরি দেখুন",
    },
    "sections.catalogueEmptyPerks": {
      en: "Fast nationwide delivery · 3-day / 72-hour easy exchange",
      bn: "সারাদেশে দ্রুত ডেলিভারি · ৩ দিনের সহজ এক্সচেঞ্জ",
    },
    "sections.filterEmptyEyebrow": {
      en: "No matches",
      bn: "কোনো মিল নেই",
    },
    "sections.filterEmptyTitle": {
      en: "Nothing in this edit yet",
      bn: "এই বাছাইয়ে এখনো কিছু নেই",
    },
    "sections.filterEmptyDescription": {
      en: "No pieces match this combination right now. Clear the filters to see the full wardrobe.",
      bn: "এই সমন্বয়ে এখন কোনো পোশাক নেই। সব পোশাক দেখতে ফিল্টারগুলো মুছে ফেলুন।",
    },
    "sections.databaseUnconfiguredEyebrow": {
      en: "Opening soon",
      bn: "শীঘ্রই চালু হচ্ছে",
    },
    "sections.databaseUnconfiguredTitle": {
      en: "The catalogue is almost live",
      bn: "ক্যাটালগ শীঘ্রই চালু হবে",
    },
    "sections.databaseUnconfiguredDescription": {
      en: "Products will appear here as soon as the store is connected to its catalogue. Nothing was lost. The shop is simply being set up.",
      bn: "স্টোরের ক্যাটালগ সংযুক্ত হওয়ামাত্র পণ্যগুলো এখানে দেখা যাবে। কিছুই হারায়নি। দোকানটি এখন সেটআপ করা হচ্ছে।",
    },
    "sections.databaseUnconfiguredCta": {
      en: "Browse Categories",
      bn: "ক্যাটাগরি দেখুন",
    },
    "sections.databaseUnavailableTitle": {
      en: "We'll be right back",
      bn: "আমরা শীঘ্রই ফিরছি",
    },
    "sections.databaseUnavailableDescription": {
      en: "The shop is having a moment with its inventory system. Nothing was lost. Please refresh in a little while and the collection will be right here.",
      bn: "দোকানের ইনভেন্টরি সিস্টেমে সাময়িক সমস্যা হচ্ছে। কিছুই হারায়নি। একটু পরে রিফ্রেশ করুন, সংগ্রহ এখানেই থাকবে।",
    },
    "sections.databaseUnavailableCta": {
      en: "Try Again",
      bn: "আবার চেষ্টা করুন",
    },
    "features.freeShipping": {
      en: "Fast Nationwide Delivery",
      bn: "দ্রুত সারাদেশ ডেলিভারি",
    },
    "features.freeShippingBody": {
      en: "Reliable delivery across all 64 districts in Bangladesh. Dhaka: 1-2 working days, outside Dhaka: 3-5 days. Standard delivery charges apply at checkout.",
      bn: "বাংলাদেশের সব ৬৪ জেলায় নির্ভরযোগ্য ডেলিভারি। ঢাকা: ১ থেকে ২ কর্মদিবস, ঢাকার বাইরে: ৩ থেকে ৫ দিন। চেকআউটে স্ট্যান্ডার্ড ডেলিভারি ফি প্রযোজ্য।",
    },
    "features.easyReturns": {
      en: "3-Day / 72-Hour Easy Exchange",
      bn: "৩ দিনের সহজ এক্সচেঞ্জ",
    },
    "features.easyReturnsBody": {
      en: "Changed your mind? Exchange within 3 days (72 hours) for another size, effortlessly.",
      bn: "মন বদলেছে? ৩ দিনের (৭২ ঘণ্টার) মধ্যে অন্য সাইজের জন্য সহজে এক্সচেঞ্জ করুন।",
    },
    "features.secureCheckout": {
      en: "Secure Checkout",
      bn: "নিরাপদ চেকআউট",
    },
    "features.secureCheckoutBody": {
      en: "Encrypted payments with bKash, Nagad, Rocket, or cash on delivery.",
      bn: "বিকাশ, নগদ, রকেট দিয়ে এনক্রিপ্টেড পেমেন্ট, অথবা ক্যাশ অন ডেলিভারি।",
    },
    "features.premiumQuality": {
      en: "Premium Quality",
      bn: "প্রিমিয়াম মান",
    },
    "features.premiumQualityBody": {
      en: "Small-batch pieces in breathable fabrics, finished and checked by hand.",
      bn: "শ্বাসপ্রশ্বাসযোগ্য কাপড়ে ছোট ব্যাচে তৈরি, হাতে সম্পন্ন ও যাচাই করা।",
    },
    "stats.happyCustomers": {
      en: "Happy Customers",
      bn: "সন্তুষ্ট গ্রাহক",
    },
    "stats.premiumProducts": {
      en: "Premium Products",
      bn: "প্রিমিয়াম পণ্য",
    },
    "stats.countries": { en: "Countries", bn: "দেশ" },

    // Cart
    "cart.empty": { en: "Your bag is empty", bn: "আপনার কার্ট খালি" },
    "cart.items": { en: "items", bn: "আইটেম" },
    "cart.total": { en: "Total", bn: "মোট" },
    "cart.checkout": { en: "Checkout", bn: "চেকআউট" },
    "cart.continue": { en: "Continue Shopping", bn: "শপিং চালিয়ে যান" },

    // Product
    "product.add_to_cart": { en: "Add to Cart", bn: "কার্টে যোগ করুন" },
    "product.view_details": { en: "View Details", bn: "বিস্তারিত দেখুন" },
    "product.in_stock": { en: "In Stock", bn: "স্টক আছে" },
    "product.out_of_stock": { en: "Out of Stock", bn: "স্টক নেই" },
    "product.quick_view": { en: "Quick View", bn: "দ্রুত দেখুন" },
    "category.jackets": { en: "Jackets & Coats", bn: "জ্যাকেট ও কোট" },
    "category.sweatshirts": {
      en: "Sweatshirts & Hoodies",
      bn: "সোয়েটশার্ট ও হুডি",
    },
    "category.sweaters": {
      en: "Sweaters & Cardigans",
      bn: "সোয়েটার ও কার্ডিগান",
    },
    "category.winterBottoms": {
      en: "Winter Bottoms / Trousers",
      bn: "শীতের প্যান্ট ও ট্রাউজার",
    },
    "category.winterSets": {
      en: "Winter Sets & Tracksuits",
      bn: "শীতের সেট ও ট্র্যাকস্যুট",
    },
    "category.tops": { en: "Tops & Tees", bn: "টপস ও টি-শার্ট" },
    "category.innerwear": {
      en: "Innerwear & Thermals",
      bn: "অন্তর্বাস ও থার্মাল পোশাক",
    },
    "category.accessories": { en: "Accessories", bn: "অনুষঙ্গ" },
    "category.pantsBottoms": { en: "Pants & Bottoms", bn: "প্যান্ট ও বটমস" },
    "category.frocksDresses": { en: "Frocks & Dresses", bn: "ফ্রক ও ড্রেস" },
    "category.outerwear": { en: "Outerwear", bn: "আউটারওয়্যার" },
    "category.watches": { en: "Watches", bn: "ঘড়ি" },
    "category.jewelry": { en: "Jewelry", bn: "গয়না" },
    "category.all": { en: "All", bn: "সব" },
    "carousel.goToSlide": { en: "Go to slide", bn: "স্লাইডে যান" },

    // Checkout
    "checkout.shipping": { en: "Shipping", bn: "শিপিং" },
    "checkout.payment": { en: "Payment", bn: "পেমেন্ট" },
    "checkout.confirm": { en: "Confirm", bn: "নিশ্চিত করুন" },
    "checkout.place_order": { en: "Place Order", bn: " অর্ডার করুন" },
    "checkout.total": { en: "Order Total", bn: "অর্ডার মোট" },

    // Payment methods
    "payment.cod": { en: "Cash on Delivery", bn: "পরিবহনে নগদ পেমেন্ট" },
    "payment.bkash": { en: "bKash", bn: "বিকাশ" },
    "payment.nagad": { en: "Nagad", bn: "নগদ" },
    "payment.rocket": { en: "Rocket", bn: "রকেট" },
    "payment.sslcommerz": { en: "Card / Online Banking", bn: "কার্ড / অনলাইন ব্যাংকিং" },

    // Footer
    "footer.shop": { en: "Shop", bn: "দেখুন" },
    "footer.support": { en: "Support", bn: "সমর্থন" },
    "footer.legal": { en: "Legal", bn: "আইনি" },
    "footer.about": { en: "About Us", bn: "আমাদের সম্পর্কে" },
    "footer.contact": { en: "Contact", bn: "যোগাযোগ" },
    "footer.privacy": { en: "Privacy Policy", bn: "গোপনীয়তা নীতি" },
    "footer.terms": { en: "Terms & Conditions", bn: "শর্তাবলী" },

    // Common
    "common.loading": { en: "Loading...", bn: "লোড হচ্ছে..." },
    "common.error": { en: "Error", bn: "ত্রুটি" },
    "common.success": { en: "Success", bn: "সফল" },
    "common.cancel": { en: "Cancel", bn: "বাতিল" },
    "common.confirm": { en: "Confirm", bn: "নিশ্চিত করুন" },
    "common.close": { en: "Close", bn: "বন্ধ করুন" },
    "common.back": { en: "Back", bn: "পিছনে" },
    "common.next": { en: "Next", bn: "পরবর্তী" },
    "common.save": { en: "Save", bn: "সংরক্ষণ করুন" },
    "common.delete": { en: "Delete", bn: "অপসারণ" },
    "common.edit": { en: "Edit", bn: "সম্পাদনা" },
    "common.search": { en: "Search...", bn: "অনুসন্ধান করুন..." },
    "common.no_results": { en: "No results found", bn: "কোনো ফলাফল পাওয়া গেল না" },
    "common.all": { en: "All", bn: "সব" },
    "common.filter": { en: "Filter", bn: "ফিল্টার" },
    "common.sort": { en: "Sort", bn: "সাজান" },
    "common.shopNow": { en: "Shop Now", bn: "এখনই কিনুন" },
    "common.explore": { en: "Explore Collection", bn: "অন্বেষণ করুন" },
    "common.viewAll": { en: "View All", bn: "সব দেখুন" },
    "common.addToCart": { en: "Add to Cart", bn: "কার্টে যোগ করুন" },
    "common.added": { en: "Added", bn: "যোগ করা হয়েছে" },
    "common.inBag": { en: "In bag", bn: "ব্যাগে আছে" },
    "common.catalogue": { en: "Catalogue", bn: "ক্যাটালগ" },
    "common.pieces": { en: "pieces", bn: "টি পণ্য" },
    "common.discoverLook": {
      en: "Discover the look",
      bn: "এই স্টাইলটি দেখুন",
    },

    // Shipping
    "shipping.free": { en: "Fast Delivery", bn: "দ্রুত ডেলিভারি" },
    "shipping.freeNationwide": {
      en: "DELIVERY TO ALL 64 DISTRICTS",
      bn: "সব ৬৪ জেলায় ডেলিভারি",
    },
    "shipping.standard": { en: "Standard Shipping", bn: "স্ট্যান্ডার্ড শিপিং" },
    "shipping.express": { en: "Express Shipping", bn: "এক্সপ্রেস শিপিং" },
    "shipping.gift_wrap": { en: "Gift Wrap", bn: "গিফট র‍্যাপ" },

    // Admin
    "admin.orders": { en: "Orders", bn: "অর্ডার" },
    "admin.products": { en: "Products", bn: "পণ্য" },
    "admin.customers": { en: "Customers", bn: "গ্রাহক" },
    "admin.analytics": { en: "Analytics", bn: "বিশ্লেষণ" },
    "admin.settings": { en: "Settings", bn: "সেটিংস" },

    // Forms
    "form.name": { en: "Full Name", bn: "পূর্ণ নাম" },
    "form.email": { en: "Email", bn: "ইমেইল" },
    "form.phone": { en: "Phone", bn: "ফোন" },
    "form.address": { en: "Address", bn: "ঠিকানা" },
    "form.city": { en: "City", bn: "শহর" },
    "form.postal_code": { en: "Postal Code", bn: "পোস্টাল কোড" },
    "form.country": { en: "Country", bn: "দেশ" },

    // Language toggle
    "lang.en": { en: "EN", bn: "EN" },
    "lang.bn": { en: "বাংলা", bn: "বাংলা" },
  };

  return translations[key]?.[lang] ?? key;
}

/** Get all translations for a key as an object. */
export function getTranslations(key: string): Record<Language, string> {
  const translations: Record<string, Record<Language, string>> = {
    "nav.home": { en: "Home", bn: "হোম" },
    "nav.shop": { en: "Shop", bn: "দেখুন" },
    "nav.collections": { en: "Collections", bn: "সংগ্রহ" },
    "nav.about": { en: "About", bn: "পরিচয়" },
    "nav.search": { en: "Search", bn: "অনুসন্ধান" },
    "nav.cart": { en: "Cart", bn: "কার্ট" },
    "nav.account": { en: "Account", bn: "অ্যাকাউন্ট" },
    "hero.title": {
      en: "Where Magic Meets Style",
      bn: "যেখানে জাদু আর শৈলীর মিলন ঘটে",
    },
    "hero.subtitle": {
      en: "Discover beautifully crafted, comfy & stylish clothing for your little ones. Ages 0–14 Y.",
      bn: "আপনার স্নিগ্ধ ছোট্টদের জন্য সুন্দরভাবে তৈরি, আরামদায়ক এবং আকর্ষণীয় পোশাক আবিষ্কার করুন। ০-১৪ বছর বয়স।",
    },
    "sections.featured": { en: "Featured Products", bn: "বিশেষ পণ্যসমূহ" },
    "sections.collections": {
      en: "Shop By Category",
      bn: "ক্যাটাগরি অনুযায়ী কেনাকাটা করুন",
    },
    "sections.newArrivals": { en: "New Arrivals", bn: "নতুন সংগ্রহ" },
    "sections.bestSellers": { en: "Best Sellers", bn: "জনপ্রিয় পোশাক" },
    "sections.featuredEyebrow": { en: "Featured", bn: "বিশেষ নির্বাচন" },
    "sections.newArrivalsEyebrow": { en: "Just Landed", bn: "নতুন এসেছে" },
    "sections.bestSellersEyebrow": {
      en: "Loved by Families",
      bn: "পরিবারের পছন্দ",
    },
    "sections.featuredDescription": {
      en: "A curated selection from the current release. Each piece is made in small numbers and finished by hand.",
      bn: "বর্তমান সংগ্রহ থেকে বাছাই করা বিশেষ পোশাক। প্রতিটি সীমিত সংখ্যায় তৈরি ও যত্নসহকারে সম্পন্ন।",
    },
    "sections.newArrivalsDescription": {
      en: "Discover the latest pieces added to the MUKRA collection.",
      bn: "MUKRA সংগ্রহে সদ্য যুক্ত হওয়া পোশাকগুলো দেখুন।",
    },
    "sections.bestSellersDescription": {
      en: "Explore the pieces families keep coming back for.",
      bn: "পরিবারগুলোর বারবার পছন্দের পোশাকগুলো দেখুন।",
    },
    "sections.featuresEyebrow": { en: "Why Mukra", bn: "কেন মুকরা" },
    "sections.features": {
      en: "The Mukra Standard",
      bn: "মুকরার মানক",
    },
    "sections.featuresDescription": {
      en: "Thoughtful details behind every order. These are the promises we keep, whether the wardrobe is full or just being unpacked.",
      bn: "প্রতিটি অর্ডারের পেছনে রয়েছে যত্নশীল বিস্তারিত ও আমাদের প্রতিশ্রুতি, ওয়ারড্রোব পূর্ণ হোক বা সদ্য খোলা।",
    },
    "sections.featuresCloser": {
      en: "Designed for the few · Built to last",
      bn: "অল্প প্রিয়জনদের জন্য · টেকসই তৈরি",
    },
    "sections.emptyTitle": {
      en: "The collection is being curated",
      bn: "সংগ্রহ প্রস্তুত করা হচ্ছে",
    },
    "sections.emptyDescription": {
      en: "Our new pieces are almost ready. Check back soon, or browse the full collection meanwhile.",
      bn: "আমাদের নতুন পোশাক প্রায় তৈরি। শীঘ্রই ফিরে দেখুন, অথবা এর মধ্যে সম্পূর্ণ সংগ্রহ ঘুরে দেখুন।",
    },
    "sections.browseCollection": {
      en: "Browse the Collection",
      bn: "সংগ্রহ দেখুন",
    },
    "sections.clearFilters": {
      en: "Clear Filters",
      bn: "ফিল্টার মুছুন",
    },
    "sections.backToHome": {
      en: "Back to Home",
      bn: "হোমে ফিরুন",
    },
    "sections.catalogueEmptyEyebrow": {
      en: "Curated in small numbers",
      bn: "অল্প সংখ্যায় বাছাই করা",
    },
    "sections.catalogueEmptyTitle": {
      en: "The collection is being curated",
      bn: "সংগ্রহ প্রস্তুত করা হচ্ছে",
    },
    "sections.catalogueEmptyDescription": {
      en: "Our next release is in its final stitch. New pieces are coming soon. Browse categories to explore the collection.",
      bn: "আমাদের পরবর্তী সংগ্রহ শেষ পর্যায়ে। নতুন পোশাক শীঘ্রই আসছে। সংগ্রহটি দেখতে ক্যাটাগরিগুলো ঘুরে দেখুন।",
    },
    "sections.catalogueEmptySecondaryCta": {
      en: "Browse Categories",
      bn: "ক্যাটাগরি দেখুন",
    },
    "sections.catalogueEmptyPerks": {
      en: "Fast nationwide delivery · 3-day / 72-hour easy exchange",
      bn: "সারাদেশে দ্রুত ডেলিভারি · ৩ দিনের সহজ এক্সচেঞ্জ",
    },
    "sections.filterEmptyEyebrow": {
      en: "No matches",
      bn: "কোনো মিল নেই",
    },
    "sections.filterEmptyTitle": {
      en: "Nothing in this edit yet",
      bn: "এই বাছাইয়ে এখনো কিছু নেই",
    },
    "sections.filterEmptyDescription": {
      en: "No pieces match this combination right now. Clear the filters to see the full wardrobe.",
      bn: "এই সমন্বয়ে এখন কোনো পোশাক নেই। সব পোশাক দেখতে ফিল্টারগুলো মুছে ফেলুন।",
    },
    "sections.databaseUnconfiguredEyebrow": {
      en: "Opening soon",
      bn: "শীঘ্রই চালু হচ্ছে",
    },
    "sections.databaseUnconfiguredTitle": {
      en: "The catalogue is almost live",
      bn: "ক্যাটালগ শীঘ্রই চালু হবে",
    },
    "sections.databaseUnconfiguredDescription": {
      en: "Products will appear here as soon as the store is connected to its catalogue. Nothing was lost. The shop is simply being set up.",
      bn: "স্টোরের ক্যাটালগ সংযুক্ত হওয়ামাত্র পণ্যগুলো এখানে দেখা যাবে। কিছুই হারায়নি। দোকানটি এখন সেটআপ করা হচ্ছে।",
    },
    "sections.databaseUnconfiguredCta": {
      en: "Browse Categories",
      bn: "ক্যাটাগরি দেখুন",
    },
    "sections.databaseUnavailableTitle": {
      en: "We'll be right back",
      bn: "আমরা শীঘ্রই ফিরছি",
    },
    "sections.databaseUnavailableDescription": {
      en: "The shop is having a moment with its inventory system. Nothing was lost. Please refresh in a little while and the collection will be right here.",
      bn: "দোকানের ইনভেন্টরি সিস্টেমে সাময়িক সমস্যা হচ্ছে। কিছুই হারায়নি। একটু পরে রিফ্রেশ করুন, সংগ্রহ এখানেই থাকবে।",
    },
    "sections.databaseUnavailableCta": {
      en: "Try Again",
      bn: "আবার চেষ্টা করুন",
    },
    "features.freeShipping": {
      en: "Fast Nationwide Delivery",
      bn: "দ্রুত সারাদেশ ডেলিভারি",
    },
    "features.freeShippingBody": {
      en: "Reliable delivery across all 64 districts in Bangladesh. Dhaka: 1-2 working days, outside Dhaka: 3-5 days. Standard delivery charges apply at checkout.",
      bn: "বাংলাদেশের সব ৬৪ জেলায় নির্ভরযোগ্য ডেলিভারি। ঢাকা: ১ থেকে ২ কর্মদিবস, ঢাকার বাইরে: ৩ থেকে ৫ দিন। চেকআউটে স্ট্যান্ডার্ড ডেলিভারি ফি প্রযোজ্য।",
    },
    "features.easyReturns": {
      en: "3-Day / 72-Hour Easy Exchange",
      bn: "৩ দিনের সহজ এক্সচেঞ্জ",
    },
    "features.easyReturnsBody": {
      en: "Changed your mind? Exchange within 3 days (72 hours) for another size, effortlessly.",
      bn: "মন বদলেছে? ৩ দিনের (৭২ ঘণ্টার) মধ্যে অন্য সাইজের জন্য সহজে এক্সচেঞ্জ করুন।",
    },
    "features.secureCheckout": {
      en: "Secure Checkout",
      bn: "নিরাপদ চেকআউট",
    },
    "features.secureCheckoutBody": {
      en: "Encrypted payments with bKash, Nagad, Rocket, or cash on delivery.",
      bn: "বিকাশ, নগদ, রকেট দিয়ে এনক্রিপ্টেড পেমেন্ট, অথবা ক্যাশ অন ডেলিভারি।",
    },
    "features.premiumQuality": {
      en: "Premium Quality",
      bn: "প্রিমিয়াম মান",
    },
    "features.premiumQualityBody": {
      en: "Small-batch pieces in breathable fabrics, finished and checked by hand.",
      bn: "শ্বাসপ্রশ্বাসযোগ্য কাপড়ে ছোট ব্যাচে তৈরি, হাতে সম্পন্ন ও যাচাই করা।",
    },
    "stats.happyCustomers": {
      en: "Happy Customers",
      bn: "সন্তুষ্ট গ্রাহক",
    },
    "stats.premiumProducts": {
      en: "Premium Products",
      bn: "প্রিমিয়াম পণ্য",
    },
    "stats.countries": { en: "Countries", bn: "দেশ" },
    "cart.empty": { en: "Your bag is empty", bn: "আপনার কার্ট খালি" },
    "cart.items": { en: "items", bn: "আইটেম" },
    "cart.total": { en: "Total", bn: "মোট" },
    "cart.checkout": { en: "Checkout", bn: "চেকআউট" },
    "cart.continue": { en: "Continue Shopping", bn: "শপিং চালিয়ে যান" },
    "product.add_to_cart": { en: "Add to Cart", bn: "কার্টে যোগ করুন" },
    "product.view_details": { en: "View Details", bn: "বিস্তারিত দেখুন" },
    "product.in_stock": { en: "In Stock", bn: "স্টক আছে" },
    "product.out_of_stock": { en: "Out of Stock", bn: "স্টক নেই" },
    "product.quick_view": { en: "Quick View", bn: "দ্রুত দেখুন" },
    "category.jackets": { en: "Jackets & Coats", bn: "জ্যাকেট ও কোট" },
    "category.sweatshirts": {
      en: "Sweatshirts & Hoodies",
      bn: "সোয়েটশার্ট ও হুডি",
    },
    "category.sweaters": {
      en: "Sweaters & Cardigans",
      bn: "সোয়েটার ও কার্ডিগান",
    },
    "category.winterBottoms": {
      en: "Winter Bottoms / Trousers",
      bn: "শীতের প্যান্ট ও ট্রাউজার",
    },
    "category.winterSets": {
      en: "Winter Sets & Tracksuits",
      bn: "শীতের সেট ও ট্র্যাকস্যুট",
    },
    "category.tops": { en: "Tops & Tees", bn: "টপস ও টি-শার্ট" },
    "category.innerwear": {
      en: "Innerwear & Thermals",
      bn: "অন্তর্বাস ও থার্মাল পোশাক",
    },
    "category.accessories": { en: "Accessories", bn: "অনুষঙ্গ" },
    "category.pantsBottoms": { en: "Pants & Bottoms", bn: "প্যান্ট ও বটমস" },
    "category.frocksDresses": { en: "Frocks & Dresses", bn: "ফ্রক ও ড্রেস" },
    "category.outerwear": { en: "Outerwear", bn: "আউটারওয়্যার" },
    "category.watches": { en: "Watches", bn: "ঘড়ি" },
    "category.jewelry": { en: "Jewelry", bn: "গয়না" },
    "category.all": { en: "All", bn: "সব" },
    "carousel.goToSlide": { en: "Go to slide", bn: "স্লাইডে যান" },
    "checkout.shipping": { en: "Shipping", bn: "শিপিং" },
    "checkout.payment": { en: "Payment", bn: "পেমেন্ট" },
    "checkout.confirm": { en: "Confirm", bn: "নিশ্চিত করুন" },
    "checkout.place_order": { en: "Place Order", bn: " অর্ডার করুন" },
    "checkout.total": { en: "Order Total", bn: "অর্ডার মোট" },
    "payment.cod": { en: "Cash on Delivery", bn: "পরিবহনে নগদ পেমেন্ট" },
    "payment.bkash": { en: "bKash", bn: "বিকাশ" },
    "payment.nagad": { en: "Nagad", bn: "নগদ" },
    "payment.rocket": { en: "Rocket", bn: "রকেট" },
    "payment.sslcommerz": {
      en: "Card / Online Banking",
      bn: "কার্ড / অনলাইন ব্যাংকিং",
    },
    "footer.shop": { en: "Shop", bn: "দেখুন" },
    "footer.support": { en: "Support", bn: "সমর্থন" },
    "footer.legal": { en: "Legal", bn: "আইনি" },
    "footer.about": { en: "About Us", bn: "আমাদের সম্পর্কে" },
    "footer.contact": { en: "Contact", bn: "যোগাযোগ" },
    "footer.privacy": { en: "Privacy Policy", bn: "গোপনীয়তা নীতি" },
    "footer.terms": { en: "Terms & Conditions", bn: "শর্তাবলী" },
    "common.loading": { en: "Loading...", bn: "লোড হচ্ছে..." },
    "common.error": { en: "Error", bn: "ত্রুটি" },
    "common.success": { en: "Success", bn: "সফল" },
    "common.cancel": { en: "Cancel", bn: "বাতিল" },
    "common.confirm": { en: "Confirm", bn: "নিশ্চিত করুন" },
    "common.close": { en: "Close", bn: "বন্ধ করুন" },
    "common.back": { en: "Back", bn: "পিছনে" },
    "common.next": { en: "Next", bn: "পরবর্তী" },
    "common.save": { en: "Save", bn: "সংরক্ষণ করুন" },
    "common.delete": { en: "Delete", bn: "অপসারণ" },
    "common.edit": { en: "Edit", bn: "সম্পাদনা" },
    "common.search": { en: "Search...", bn: "অনুসন্ধান করুন..." },
    "common.no_results": { en: "No results found", bn: "কোনো ফলাফল পাওয়া গেল না" },
    "common.all": { en: "All", bn: "সব" },
    "common.filter": { en: "Filter", bn: "ফিল্টার" },
    "common.sort": { en: "Sort", bn: "সাজান" },
    "common.shopNow": { en: "Shop Now", bn: "এখনই কিনুন" },
    "common.explore": { en: "Explore Collection", bn: "অন্বেষণ করুন" },
    "common.viewAll": { en: "View All", bn: "সব দেখুন" },
    "common.addToCart": { en: "Add to Cart", bn: "কার্টে যোগ করুন" },
    "common.added": { en: "Added", bn: "যোগ করা হয়েছে" },
    "common.inBag": { en: "In bag", bn: "ব্যাগে আছে" },
    "common.catalogue": { en: "Catalogue", bn: "ক্যাটালগ" },
    "common.pieces": { en: "pieces", bn: "টি পণ্য" },
    "common.discoverLook": {
      en: "Discover the look",
      bn: "এই স্টাইলটি দেখুন",
    },
    "shipping.free": { en: "Fast Delivery", bn: "দ্রুত ডেলিভারি" },
    "shipping.freeNationwide": {
      en: "DELIVERY TO ALL 64 DISTRICTS",
      bn: "সব ৬৪ জেলায় ডেলিভারি",
    },
    "shipping.standard": { en: "Standard Shipping", bn: "স্ট্যান্ডার্ড শিপিং" },
    "shipping.express": { en: "Express Shipping", bn: "এক্সপ্রেস শিপিং" },
    "shipping.gift_wrap": { en: "Gift Wrap", bn: "গিফট র‍্যাপ" },
    "admin.orders": { en: "Orders", bn: "অর্ডার" },
    "admin.products": { en: "Products", bn: "পণ্য" },
    "admin.customers": { en: "Customers", bn: "গ্রাহক" },
    "admin.analytics": { en: "Analytics", bn: "বিশ্লেষণ" },
    "admin.settings": { en: "Settings", bn: "সেটিংস" },
    "form.name": { en: "Full Name", bn: "পূর্ণ নাম" },
    "form.email": { en: "Email", bn: "ইমেইল" },
    "form.phone": { en: "Phone", bn: "ফোন" },
    "form.address": { en: "Address", bn: "ঠিকানা" },
    "form.city": { en: "City", bn: "শহর" },
    "form.postal_code": { en: "Postal Code", bn: "পোস্টাল কোড" },
    "form.country": { en: "Country", bn: "দেশ" },
    "lang.en": { en: "EN", bn: "EN" },
    "lang.bn": { en: "বাংলা", bn: "বাংলা" },
  };

  return translations[key] ?? { en: key, bn: key };
}

const CATEGORY_TRANSLATION_KEYS: Readonly<Record<string, string>> = {
  "Jackets & Coats": "category.jackets",
  "Sweatshirts & Hoodies": "category.sweatshirts",
  "Sweaters & Cardigans": "category.sweaters",
  "Winter Bottoms / Trousers": "category.winterBottoms",
  "Winter Sets & Tracksuits": "category.winterSets",
  "Tops & Tees": "category.tops",
  "Innerwear & Thermals": "category.innerwear",
  Accessories: "category.accessories",
  "Pants & Bottoms": "category.pantsBottoms",
  "Frocks & Dresses": "category.frocksDresses",
  Outerwear: "category.outerwear",
  Watches: "category.watches",
  Jewelry: "category.jewelry",
  All: "category.all",
};

/** Translate a known product or collection category; preserve unknown labels. */
export function translateCategory(category: string, language?: Language): string {
  const key = CATEGORY_TRANSLATION_KEYS[category];
  return key ? t(key, language) : category;
}
