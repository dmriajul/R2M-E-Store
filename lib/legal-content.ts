/**
 * Legal & help content — English + বাংলা.
 *
 * Every document is written for parents, not lawyers: short sentences, no
 * jargon, and the same friendly tone the rest of the storefront uses. Both
 * languages are exported from this one file so the pages, the footer and any
 * future footer/email templates stay in sync.
 *
 * Prices in the shipping policy follow the real store config (free over
 * ৳5000, Standard ৳80, Express ৳150, Gift Wrap ৳50) — see the README
 * storefront's USD formatting.
 */

export type LegalLang = "en" | "bn";

export interface LegalSection {
  /** Stable id — used for the accordion's aria wiring. */
  id: string;
  /** Section heading (shown next to the icon). */
  title: string;
  /** Emoji shown in the round chip. */
  icon: string;
  paragraphs: string[];
  /** Optional contextual internal links rendered as a clean list under the section. */
  links?: { label: string; href: string }[];
}

export interface LegalDoc {
  /** Page heading. */
  title: string;
  /** One-line warm intro under the heading. */
  subtitle: string;
  sections: LegalSection[];
  /** Closing line shown next to the "last updated" stamp. */
  footerNote: string;
  /** Optional official external privacy links rendered near the document footer. */
  externalLinks?: { label: string; href: string }[];
}

export interface LegalContent {
  en: LegalDoc;
  bn: LegalDoc;
}

export interface LegalMeta {
  slug: string;
  /** English label used in the footer and page titles. */
  label: string;
  /** Bengali label. */
  labelBn: string;
}

export const LEGAL_DOCS = {
  terms: { slug: "terms", label: "Terms & Conditions", labelBn: "শর্তাবলী" },
  returns: { slug: "returns", label: "Return Policy", labelBn: "রিটার্ন পলিসি" },
  privacy: { slug: "privacy", label: "Privacy Policy", labelBn: "গোপনীয়তা নীতি" },
  shipping: { slug: "shipping", label: "Shipping Info", labelBn: "শিপিং তথ্য" },
  faq: { slug: "faq", label: "FAQ", labelBn: "সাধারণ প্রশ্ন" },
} as const satisfies Readonly<Record<string, LegalMeta>>;

/** Both languages must agree on the date; kept next to the copy on purpose. */
export const LEGAL_UPDATED: Readonly<Record<LegalLang, string>> = {
  en: "1 January 2027",
  bn: "১ জানুয়ারি ২০২৭",
};

export const LEGAL_CONTACT = {
  email: "support@mukrashop.com",
  phone: "+880 1707 302038",
} as const;

/* -------------------------------------------------------------------------- */
/*  Terms & Conditions                                                         */
/* -------------------------------------------------------------------------- */

const terms: LegalContent = {
  en: {
    title: "Terms & Conditions",
    subtitle: "The simple terms behind shopping at MUKRA. Read them once, shop with confidence.",
    sections: [
      {
        id: "welcome",
        title: "Welcome & Acceptance",
        icon: "",
        paragraphs: [
          "Thank you for shopping with MUKRA at mukrashop.com. We are a small family business that picks comfy, safe and long-lasting clothes for kids, and we treat every order like it is for our own children.",
          "These Terms & Conditions explain the simple rules that apply when you browse our store or place an order. By using this site or placing an order, you agree to these terms in full.",
          "Nothing here is meant to catch you out. If anything is unclear, message us and a real person will explain it. You can also read our Privacy Policy, Return Policy, Shipping Info and FAQ for the full picture.",
        ],
        links: [
          { label: "Read our Privacy Policy", href: "/privacy" },
          { label: "Read our FAQ", href: "/faq" },
        ],
      },
      {
        id: "eligibility",
        title: "Eligibility & Account Responsibility",
        icon: "",
        paragraphs: [
          "MUKRA is a store for parents and guardians aged 18 and over who are buying clothes for their children. By shopping with us you confirm that you meet this age requirement.",
          "You are responsible for providing accurate and complete delivery and contact details, including a valid phone number and a delivery address that our courier can reach.",
          "If you create an account, keep your login details safe and do not share them with anyone. You are responsible for all activity that happens under your account.",
        ],
      },
      {
        id: "products-pricing",
        title: "Products, Pricing (BDT) & Order Acceptance",
        icon: "",
        paragraphs: [
          "All prices on mukrashop.com are shown in Bangladeshi Taka (BDT) and include all applicable charges. Product photos and colours are a close representation, but colours may look slightly different from screen to screen depending on your device settings.",
          "If a size or colour sells out before your order is packed, we will call you first. We will offer a swap, a voucher, or a full refund. We never quietly send a substitute item without your agreement.",
          "We may cancel or verify an order if we spot a pricing error or suspected fraud. If that happens we will contact you right away and explain the reason. Placing an order is an offer, and we confirm it once it is accepted and packed.",
        ],
        links: [
          { label: "Find the right fit in our Size Guide", href: "/size-guide" },
        ],
      },
      {
        id: "payments",
        title: "Payments & Security",
        icon: "",
        paragraphs: [
          "Cash on Delivery: pay the delivery partner in cash when your parcel arrives. There is no extra fee, so please keep exact change ready if you can.",
          "bKash, Nagad and Rocket: send the exact amount to the merchant number shown at checkout, add your order number as the reference, then upload a screenshot. Our team checks it within 1 to 2 hours and confirms your order.",
          "Card payments through SSLCommerz are coming soon. Until then, mobile wallets and Cash on Delivery cover all orders.",
          "We never ask for your password, OTP, or bKash, Nagad or card PIN by phone, email or message. Please do not share those details with anyone who claims to be from MUKRA.",
        ],
      },
      {
        id: "shipping",
        title: "Shipping & Delivery",
        icon: "",
        paragraphs: [
          "We deliver to all 64 districts of Bangladesh. Standard delivery costs ৳80 and Express delivery costs ৳150, which reaches you in 2 to 3 business days. You can also add optional Gift Wrap for ৳50.",
          "Delivery is free on orders over ৳5000. The free-shipping threshold applies to the order subtotal before any delivery charge.",
          "Standard delivery timelines: inside Dhaka 1 to 2 working days, the rest of Bangladesh 3 to 5 working days, and remote areas 5 to 7 working days. Express delivery is faster at 2 to 3 business days.",
          "Orders placed before 2:00 PM on a working day usually leave our warehouse the same day. During Eid, Puja and sale peaks, delivery may take one or two extra days, and we will tell you if your order is affected.",
        ],
        links: [
          { label: "Read full delivery times and charges in our Shipping Info", href: "/shipping" },
        ],
      },
      {
        id: "cancellation",
        title: "Order Cancellation Policy",
        icon: "",
        paragraphs: [
          "You may request to cancel an order before 2:00 PM on a working day, as long as it has not been dispatched yet. Message us with your order number and we will cancel it and refund any payment you made.",
          "Once your parcel has been dispatched, cancellation is no longer available. From that point, our Return Policy applies, and you can return or exchange the item within the 3-day, 72-hour window.",
        ],
        links: [
          { label: "Read our Returns & Exchanges policy", href: "/returns" },
          { label: "Check your orders in My Orders", href: "/dashboard/orders" },
        ],
      },
      {
        id: "returns",
        title: "Returns, Exchanges & Refunds",
        icon: "",
        paragraphs: [
          "We offer an easy 3-day, 72-hour return and exchange policy. You have 3 days (72 hours) from the day your parcel arrives to start a return or exchange.",
          "The first exchange on an order is free within the 72-hour window, as long as the size or colour you want is in stock. After that, a small delivery charge applies and we will tell you the cost before doing anything.",
          "Innerwear, personalised items and final sale pieces cannot be returned, for hygiene and stock reasons. Refunds reach your wallet within the timeline stated in our Return Policy.",
        ],
        links: [
          { label: "Read the full Returns & Exchanges policy", href: "/returns" },
        ],
      },
      {
        id: "ip",
        title: "Intellectual Property & Reviews",
        icon: "",
        paragraphs: [
          "MUKRA owns all rights to its brand name, logo, product photos, descriptions and other content on this site. You may not copy, resell or reuse this content without our permission.",
          "When you leave a review or send us a message, please keep it respectful and honest. We may publish your review to help other parents, but we will never publish your full contact details.",
        ],
      },
      {
        id: "liability",
        title: "Limitation of Liability & Governing Law",
        icon: "",
        paragraphs: [
          "To the fullest extent allowed by law, MUKRA is not liable for any indirect, incidental or consequential loss, including lost profits, that arises from your use of this site or any order placed through it. Our total liability for any claim is limited to the amount you paid for the relevant order.",
          "These Terms & Conditions and any contract formed by placing an order are governed by the laws of Bangladesh. Any dispute will be subject to the courts of Bangladesh.",
        ],
      },
      {
        id: "changes",
        title: "Changes to Terms & Contact Us",
        icon: "",
        paragraphs: [
          "We may update these terms from time to time. When we do, we will change the date at the bottom of this page. If a change is important, we will email our registered customers. The version on this page is always the one that applies to your order.",
          "If you have questions about these terms, reach us directly and a real person will help.",
        ],
        links: [
          { label: "Email support@mukrashop.com", href: "mailto:support@mukrashop.com" },
          { label: "Email orders@mukrashop.com", href: "mailto:orders@mukrashop.com" },
          { label: "Call +880 1707 302038", href: "tel:+8801707302038" },
          { label: "Message us on WhatsApp +880 1954 447017", href: "https://wa.me/8801954447017" },
          { label: "Visit the Contact page", href: "/contact" },
        ],
      },
    ],
    footerNote: "Questions about these terms? Email us. We answer within one working day.",
  },
  bn: {
    title: "শর্তাবলী",
    subtitle: "MUKRA-তে কেনাকাটার সহজ শর্ত। একবার পড়ে নিন, নিশ্চিন্তে কেনাকাটা করুন।",
    sections: [
      {
        id: "welcome",
        title: "স্বাগতম আর সম্মতি",
        icon: "",
        paragraphs: [
          "mukrashop.com-এ MUKRA-তে কেনাকাটার জন্য অনেক ধন্যবাদ। আমরা একটি ছোট পারিবারিক ব্যবসা। আমরা বাচ্চাদের জন্য আরামদায়ক, নিরাপদ আর টেকসই পোশাক বাছাই করি, আর প্রতিটি অর্ডারের যত্ন নিজের সন্তানের মতোই করি।",
          "এই শর্তাবলীতে ব্যাখ্যা করা আছে, আপনি আমাদের দোকান দেখলে বা অর্ডার করলে কী সাধারণ নিয়ম প্রযোজ্য। এই সাইট ব্যবহার করা বা অর্ডার করার মাধ্যমে আপনি এই শর্তগুলো সম্পূর্ণ মেনে নেন।",
          "এখানে কোনো লুকানো শর্ত নেই। কিছু বুঝতে অসুবিধা হলে সরাসরি মেসেজ দিন। একজন সত্যিকারের মানুষ বুঝিয়ে দেবেন। সম্পূর্ণ তথ্যের জন্য আমাদের গোপনীয়তা নীতি, রিটার্ন নীতি, শিপিং তথ্য আর FAQ দেখতে পারেন।",
        ],
        links: [
          { label: "আমাদের গোপনীয়তা নীতি দেখুন", href: "/privacy" },
          { label: "FAQ দেখুন", href: "/faq" },
        ],
      },
      {
        id: "eligibility",
        title: "অধিকার ও অ্যাকাউন্টের দায়িত্ব",
        icon: "",
        paragraphs: [
          "MUKRA ১৮ বছর বা তার বেশি বয়সের বাবা-মা ও অভিভাবকদের জন্য একটি দোকান, যারা তাদের বাচ্চাদের জন্য কাপড় কিনেন। আমাদের সাথে কেনাকাটা করে আপনি এই বয়সের নিয়ম পূরণ করছেন বলে নিশ্চিত করেন।",
          "আপনি ডেলিভারি আর যোগাযোগের তথ্য ঠিক আর সম্পূর্ণ দেওয়ার দায়িত্বে আছেন, যার মধ্যে সঠিক ফোন নম্বর আর কুরিয়ার পৌঁছতে পারা যায় এমন ডেলিভারির ঠিকানা অন্তর্ভুক্ত।",
          "আপনি অ্যাকাউন্ট তৈরি করলে লগইন তথ্য নিরাপদে রাখুন আর কার সাথেই শেয়ার করবেন না। আপনার অ্যাকাউন্টের নিচে যে সব কার্যকলাপ হয়, তার জন্য আপনি দায়িত্বশীল।",
        ],
      },
      {
        id: "products-pricing",
        title: "পণ্য, দাম (BDT) আর অর্ডার অনুমোদন",
        icon: "",
        paragraphs: [
          "mukrashop.com-এ সব দাম বাংলাদেশি টাকা (BDT)-তে দেখানো হয়, আর সমস্ত প্রযোজ্য খরচ যুক্ত থাকে। পণ্যের ছবি আর রঙ খুব কাছের প্রতিনিধিত্ব, কিন্তু আপনার ডিভাইসের সেটিংসের উপর নির্ভর করে রঙ একটু আলাদা লাগতে পারে।",
          "যদি পার্সেল প্যাক করার আগেই কোনো সাইজ বা রঙ শেষ হয়ে যায়, আমরা আগে ফোন দিই। আপনাকে আমরা অন্য সাইজ, ভাউচার বা পুরো টাকা ফেরত নেওয়ার অপশন দেব। আপনার সম্মতি ছাড়া কোনো দিন চুপচাপ অন্য পণ্য পাঠাই না।",
          "দামের ভুল বা সন্দেহজনক জালিয়াতি দেখতে পেলে আমরা অর্ডার ক্যান্সেল বা যাচাই করতে পারি। তখন আমরা তাড়াতাড়ি আপনাকে জানিয়ে কারণ বলব। অর্ডার করা একটি প্রস্তাব, আর আমরা তা অনুমোদন করে প্যাক করার পরই অর্ডার কনফার্ম করি।",
        ],
        links: [
          { label: "আমাদের সাইজ গাইড থেকে ঠিক সাইজ পান", href: "/size-guide" },
        ],
      },
      {
        id: "payments",
        title: "পেমেন্ট আর নিরাপত্তা",
        icon: "",
        paragraphs: [
          "ক্যাশ অন ডেলিভারি: পার্সেল হাতে পেয়ে নগদ টাকা দেবেন। বাড়তি কোনো ফি নেই, তাই সম্ভব হলে খুচরা টাকা প্রস্তুত রাখুন।",
          "বিকাশ, নগদ ও রকেট: checkout-এ দেখানো মেরচান্ট নম্বরে ঠিক পরিমাণ টাকা পাঠান, রেফারেন্সে অর্ডার নম্বর দিন, তারপর স্ক্রিনশট আপলোড করুন। ১ থেকে ২ ঘণ্টার মধ্যে আমাদের টিম যাচাই করে অর্ডার কনফার্ম করে।",
          "SSLCommerz-এর মাধ্যমে কার্ড পেমেন্ট শিগগিরই আসছে। ততদিন মোবাইল ওয়ালেট আর ক্যাশ অন ডেলিভারি সব অর্ডার কাভার করে।",
          "আমরা কখনোই ফোনে, ইমেইলে বা মেসেজে আপনার পাসওয়ার্ড, OTP বা বিকাশ, নগদ বা কার্ডের PIN চাই না। নিজেকে MUKRA-র পরিচয় দিয়ে কেউ এসব চাইলে তাকে কিছু দেবেন না।",
        ],
      },
      {
        id: "shipping",
        title: "শিপিং আর ডেলিভারি",
        icon: "",
        paragraphs: [
          "আমরা বাংলাদেশের ৬৪ জেলায় ডেলিভারি করি। স্ট্যান্ডার্ড ডেলিভারির খরচ ৳৮০, আর এক্সপ্রেস ডেলিভারির খরচ ৳১৫০, যা ২ থেকে ৩ কর্মদিবসে পৌঁছায়। ইচ্ছে করলে আপনি ৳৫০ গিফ্ট উর্পও যোগ করতে পারেন।",
          "৳৫০০০-এর বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি। ফ্রি শিপিং থ্রেশহোল্ড অর্ডারের সাবটটালের উপর প্রযোজ্য, ডেলিভারি খরচের আগে।",
          "স্ট্যান্ডার্ড ডেলিভারির সময়: ঢাকার ভিতরে ১ থেকে ২ কর্মদিবস, বাংলাদেশের অন্যান্য এলাকা ৩ থেকে ৫ কর্মদিবস, আর দুর্গম এলাকা ৫ থেকে ৭ কর্মদিবস। এক্সপ্রেস ডেলিভারি তখন দ্রুত, ২ থেকে ৩ কর্মদিবসে।",
          "কাজের দিনে দুপুর ২টার আগে অর্ডার সাধারণত ওই দিনই গুদাম থেকে বেরিয়ে যায়। ঈদ, পূজা বা সেলের ভিড়ে ডেলিভারিতে এক-দুই দিন বেশি লাগতে পারে, আর আপনার অর্ডারে প্রভাব পড়লে আমরা আগেই জানিয়ে দেব।",
        ],
        links: [
          { label: "সম্পূর্ণ ডেলিভারি সময় আর খরচ শিপিং তথ্যে দেখুন", href: "/shipping" },
        ],
      },
      {
        id: "cancellation",
        title: "অর্ডার ক্যান্সেল নীতি",
        icon: "",
        paragraphs: [
          "কাজের দিনে দুপুর ২টার আগে যতক্ষণ অর্ডার রওনা হয়নি, ততক্ষণ আপনি অর্ডার ক্যান্সেল করতে বলতে পারেন। অর্ডার নম্বর দিয়ে জানান, আমরা ক্যান্সেল করে দেব আর আপনি যে টাকা পেয়েছেন তা ফেরত দেব।",
          "পার্সেল রওনা হয়ে গেলে ক্যান্সেল সম্ভব নয়। তখন থেকে আমাদের রিটার্ন নীতি প্রযোজ্য, আর আপনি ৩ দিন, ৭২ ঘণ্টার বাইরে পণ্য ফেরত দিতে বা বদলাতে পারেন।",
        ],
        links: [
          { label: "আমাদের রিটার্ন ও এক্সচেঞ্জ নীতি দেখুন", href: "/returns" },
          { label: "My Orders-এ আপনার অর্ডার দেখুন", href: "/dashboard/orders" },
        ],
      },
      {
        id: "returns",
        title: "রিটার্ন, এক্সচেঞ্জ আর রিফান্ড",
        icon: "",
        paragraphs: [
          "আমরা সহজ ৩ দিন, ৭২ ঘণ্টার রিটার্ন আর এক্সচেঞ্জ নীতি দিই। পার্সেল পৌঁছানোর দিন থেকে ৩ দিনের (৭২ ঘণ্টার) মধ্যে আপনি রিটার্ন বা এক্সচেঞ্জ শুরু করতে পারেন।",
          "৭২ ঘণ্টার ব্যাপারে অর্ডারের প্রথম এক্সচেঞ্জ ফ্রি, যতক্ষণ আপনি চান এমন সাইজ বা রঙ মজুত থাকে। তার পর আবার বদলাতে হলে একটি ছোট ডেলিভারি খরচ প্রযোজ্য হয়, আর কিছু করার আগেই আমরা খরচটা জানিয়ে দিই।",
          "অভ্যন্তরীণ পোশাক, পার্সনালাইজড পণ্য আর ফাইনাল সেলের পণ্য হাইজিন আর মজুতের কারণে ফেরত নেওয়া যায় না। রিফান্ড আপনার ওয়ালেটে আমাদের রিটার্ন নীতিতে বলা সময়ের মধ্যে পৌঁছায়।",
        ],
        links: [
          { label: "সম্পূর্ণ রিটার্ন ও এক্সচেঞ্জ নীতি দেখুন", href: "/returns" },
        ],
      },
      {
        id: "ip",
        title: "মালিকানা আর রিভিউ",
        icon: "",
        paragraphs: [
          "MUKRA নিজের ব্র্যান্ডের নাম, লোগো, পণ্যের ছবি, বর্ণনা আর এই সাইটের অন্যান্য কন্টেন্টের সব অধিকার রাখে। আমাদের অনুমতি ছাড়া এই কন্টেন্ট কপি, বিক্রি বা আবার ব্যবহার করতে পারবেন না।",
          "আপনি রিভিউ দিলে বা আমাদের বার্তা দিলে সম্মানজনক আর সত্যিকার কথা লিখুন। অন্য বাবা-মাদের সাহায্যে আমরা আপনার রিভিউ প্রকাশ করতে পারি, কিন্তু আপনার সম্পূর্ণ যোগাযোগের তথ্য কখনো প্রকাশ করি না।",
        ],
      },
      {
        id: "liability",
        title: "দায়িত্বের সীমা আর প্রযোজ্য আইন",
        icon: "",
        paragraphs: [
          "আইন যতটুকু অনুমতি দেয়, MUKRA এই সাইটের ব্যবহার বা এর মাধ্যমে করা কোনো অর্ডারের কারণে হতাশা, দুর্ঘটনা বা তার ফলে হওয়া কোনো অসংঘটিত ক্ষতির জন্য দায়ী নয়, যার মধ্যে লোপস পায়। যে কোনো দাবির জন্য আমাদের মোট দায়িত্ব সংশ্লিষ্ট অর্ডারে আপনি যে টাকা পেয়েছেন তার পরিমাণে সীমিত।",
          "এই শর্তাবলী আর অর্ডার করার মাধ্যমে তৈরি হওয়া যে কোনো চুক্তি বাংলাদেশের আইন দ্বারা নিয়ন্ত্রিত হয়। কোনো বিবাদ বাংলাদেশের আদালতের অধিক্ষেত্রে প্রযোজ্য হবে।",
        ],
      },
      {
        id: "changes",
        title: "শর্ত পরিবর্তন আর যোগাযোগ",
        icon: "",
        paragraphs: [
          "আমরা সময় সময় এই শর্ত পরিবর্তন করতে পারি। পরিবর্তন করলে এই পেজের নিচের তারিখটি বদলে দেব। গুরুত্বপূর্ণ পরিবর্তন হলে ইমেইল করে আমরা আমাদের রেজিস্টার্ড গ্রাহকদের জানাই। এই পেজে থাকা সর্বশেষ সংস্করণটিই আপনার অর্ডারের ক্ষেত্রে প্রযোজ্য।",
          "এই শর্ত নিয়ে কিছু জানতে চান? সরাসরি আমাদের সাথে যোগাযোগ করুন, একজন সত্যিকারের মানুষ সাহায্য করবেন।",
        ],
        links: [
          { label: "support@mukrashop.com ইমেইল করুন", href: "mailto:support@mukrashop.com" },
          { label: "orders@mukrashop.com ইমেইল করুন", href: "mailto:orders@mukrashop.com" },
          { label: "+880 1707 302038 নম্বরে কল দিন", href: "tel:+8801707302038" },
          { label: "WhatsApp-এ +880 1954 447017 নম্বরে মেসেজ দিন", href: "https://wa.me/8801954447017" },
          { label: "যোগাযোগ পেজ দেখুন", href: "/contact" },
        ],
      },
    ],
    footerNote: "শর্ত নিয়ে কিছু জানতে চান? ইমেইল করুন। এক কর্মদিবসের মধ্যে উত্তর পাবেন।",
  },
};

/* -------------------------------------------------------------------------- */
/*  Return & refund policy                                                     */
/* -------------------------------------------------------------------------- */

const returns: LegalContent = {
  en: {
    title: "Return & Refund Policy",
    subtitle:
      "3 days (72 hours) from delivery to change your mind. Returns are meant to be easy.",
    sections: [
      {
        id: "easy-returns",
        title: "Returns Made Easy",
        icon: "",
        paragraphs: [
          "You have 3 days (72 hours) from the day your parcel arrives to start a return. We keep the window short and simple, so you can act before life gets busy.",
          "The clock starts on the day your parcel reaches your door, not the day you placed the order. If you are unsure what to send back, our FAQ walks you through it.",
        ],
        links: [
          { label: "View your orders and start a return in My Orders", href: "/dashboard/orders" },
          { label: "Read the FAQ for quick answers", href: "/faq" },
        ],
      },
      {
        id: "can-return",
        title: "What Can Be Returned",
        icon: "",
        paragraphs: [
          "Clothing, shoes, bags and accessories can be returned as long as they are unworn, unwashed, with their original tags attached and packaging intact.",
          "A size or colour that simply did not work out is fine too, as long as you start the return within the 3-day (72-hour) window.",
          "If an item arrived damaged, stained or different from what you ordered, tell us straight away. We will fix it rather than leave you to deal with it.",
        ],
        links: [
          { label: "Check the Size Guide before you exchange", href: "/size-guide" },
        ],
      },
      {
        id: "cannot-return",
        title: "What Can't Be Returned",
        icon: "",
        paragraphs: [
          "For hygiene reasons, innerwear, underwear, swimwear and earrings cannot be returned once the packaging is opened.",
          "Customised or personalised items, such as a name printed on a shirt or a made-to-measure outfit, are made just for you and cannot be returned.",
          "Gift cards and items marked as final sale in a clearance offer are also not returnable.",
          "Anything that has been worn, washed, altered, or has had its tags removed cannot be returned or exchanged.",
        ],
      },
      {
        id: "how-to-return",
        title: "How to Start a Return",
        icon: "",
        paragraphs: [
          "1. Find your order in My Orders and note the order number, or simply message us with the order number.",
          "2. Share a quick photo of the item you want to return.",
          "3. We reply within one working day with a return confirmation and the pickup address.",
          "4. Pack the item in its original packaging with the tags on, and hand it to our courier or drop it at the address we send you.",
          "5. Once it reaches us, we inspect it and start your refund or exchange. You will get a message either way.",
        ],
        links: [
          { label: "Open My Orders to start a request", href: "/dashboard/orders" },
          { label: "Email your order number to orders@mukrashop.com", href: "mailto:orders@mukrashop.com" },
          { label: "Message us on WhatsApp", href: "https://wa.me/8801954447017" },
        ],
      },
      {
        id: "exchanges",
        title: "Exchanges",
        icon: "",
        paragraphs: [
          "Need a different size or colour? Within 3 days (72 hours) of delivery, the first exchange on an order is free, as long as the item you want is in stock.",
          "If the new size costs more, you pay only the difference. If it costs less, we refund the difference the same way you paid.",
          "To swap again after your first free exchange, a standard delivery charge of ৳80 applies. We will always tell you the cost before doing anything.",
        ],
        links: [
          { label: "See the Size Guide for the right fit", href: "/size-guide" },
          { label: "Check delivery times and charges in Shipping Info", href: "/shipping" },
        ],
      },
      {
        id: "refund-timeline",
        title: "Refunds",
        icon: "",
        paragraphs: [
          "We check returned items within 2 working days of receiving them. After we approve the return, you choose how your money comes back.",
          "We refund to your bKash, Nagad or Rocket wallet, or by bank transfer once the item has been inspected. If you prefer, we can also issue store credit instead.",
          "For Cash on Delivery orders, we refund through a mobile wallet. Just tell us which number to send it to. Voucher orders are refunded as a new voucher code with a fresh 12-month validity.",
          "We never ask for your password, OTP or PIN, and we never store them.",
        ],
        links: [
          { label: "Read refund answers in the FAQ", href: "/faq" },
        ],
      },
      {
        id: "damaged-items",
        title: "Damaged or Wrong Items",
        icon: "",
        paragraphs: [
          "Please open your parcel as soon as it arrives. If anything is damaged, wrong or missing, share a quick photo or short video within 72 hours and keep the packaging.",
          "We arrange a free pickup and send a replacement at no extra cost, or refund you in full if you prefer. You should not pay a single taka for our mistake.",
        ],
        links: [
          { label: "Email support@mukrashop.com", href: "mailto:support@mukrashop.com" },
          { label: "Send a photo on WhatsApp", href: "https://wa.me/8801954447017" },
          { label: "Call +880 1707 302038", href: "tel:+8801707302038" },
        ],
      },
      {
        id: "privacy-and-contact",
        title: "Privacy & Contact",
        icon: "",
        paragraphs: [
          "The details you share with us, such as your order number and photos, are used only to process your return or exchange. You can read exactly how we handle your information in our privacy policy.",
          "If you have started a return and heard nothing, or you have any other question, reach out. We are happy to help.",
        ],
        links: [
          { label: "Read our Privacy Policy", href: "/privacy" },
          { label: "Read our Terms & Conditions", href: "/terms" },
          { label: "Visit the Contact Page", href: "/contact" },
          { label: "Email support@mukrashop.com", href: "mailto:support@mukrashop.com" },
          { label: "Email orders@mukrashop.com", href: "mailto:orders@mukrashop.com" },
          { label: "Call +880 1707 302038", href: "tel:+8801707302038" },
          { label: "Message us on WhatsApp", href: "https://wa.me/8801954447017" },
        ],
      },
    ],
    footerNote:
      "Started a return and heard nothing? Message us with your order number and we will chase it.",
  },
  bn: {
    title: "রিটার্ন ও রিফান্ড পলিসি",
    subtitle:
      "পার্সেল পৌঁছানোর ৩ দিনের (৭২ ঘণ্টার) মধ্যে মন বদলাতে পারবেন। রিটার্ন সহজ রাখাই আমাদের লক্ষ্য।",
    sections: [
      {
        id: "easy-returns",
        title: "সহজ রিটার্ন পলিসি",
        icon: "",
        paragraphs: [
          "পার্সেল হাতে পাওয়ার দিন থেকে ৩ দিনের (৭২ ঘণ্টার) সময় পাবেন রিটার্ন শুরু করার জন্য। সময়টা ছোট আর সহজ রাখি, যাতে দিনকার ব্যস্ততার আগেই আপনি ব্যবস্থা নিতে পারেন।",
          "সময়টা শুরু হয় পার্সেল আপনার দ্বারে পৌঁছানোর দিন থেকে, অর্ডার দেওয়ার দিন থেকে নয়। কী ফেরত দেওয়া যায় ঠিক করতে একবার আমাদের FAQ দেখুন।",
        ],
        links: [
          { label: "মাই অর্ডারস-এ অর্ডার দেখে রিটার্ন শুরু করুন", href: "/dashboard/orders" },
          { label: "ঝট উত্তর জানতে FAQ দেখুন", href: "/faq" },
        ],
      },
      {
        id: "can-return",
        title: "কী ফেরত দেওয়া যাবে",
        icon: "",
        paragraphs: [
          "পোশাক, জুতা, ব্যাগ বা অ্যাকসেসরিজ অব্যবহৃত, না ধোয়া এবং ট্যাগ আর প্যাকেজিং অটুট থাকলে ফেরত দেওয়া যাবে।",
          "সাইজ বা রঙ পছন্দ না হলেও ফেরত দিতে পারবেন, শর্ত হল ৩ দিনের (৭২ ঘণ্টার) মধ্যে রিটার্ন শুরু করতে হবে।",
          "ক্ষতিগ্রস্ত, দাগযুক্ত বা অর্ডার থেকে আলাদা কিছু পেলে সঙ্গে সঙ্গে আমাদের জানান। আমরা একে সমাধান করব, আপনাকে হাতে করতে দেব না।",
        ],
        links: [
          { label: "এক্সচেঞ্জ আগে সাইজ গাইড দেখুন", href: "/size-guide" },
        ],
      },
      {
        id: "cannot-return",
        title: "কী ফেরত যাবে না",
        icon: "",
        paragraphs: [
          "স্বাস্থ্যগত কারণে প্যাকেজ খোলার পর ভেতরের পোশাক (ইনারওয়্যার, আন্ডারওয়্যার), সাঁতারের পোশাক এবং কানের দুল ফেরত নেওয়া যায় না।",
          "আপনার জন্য নির্দিষ্ট কাস্টমাইজ বা পার্সোনালাইজ করা পণ্য, যেমন নাম লেখানো শার্ট বা মাপ অনুযায়ী বানানো পোশাক, ফেরত নেওয়া যায় না।",
          "গিফট কার্ড এবং ক্লিয়ারেন্স অফারে ফাইনাল সেল লেখা পণ্য ফেরত যাবে না।",
          "ব্যবহার করা, ধোয়া, বদল করা বা ট্যাগ খুলে ফেলা পণ্য ফেরত বা এক্সচেঞ্জ করা যাবে না।",
        ],
      },
      {
        id: "how-to-return",
        title: "কীভাবে রিটার্ন শুরু করবেন",
        icon: "",
        paragraphs: [
          "১. মাই অর্ডারস-এ আপনার অর্ডার খুঁজে অর্ডার নম্বরটি নেওয়া করুন, অথবা শুধু অর্ডার নম্বর দিয়ে আমাদের জানান।",
          "২. ফেরত দিতে চাওয়া পণ্যটির একটি ছবি পাঠান।",
          "৩. এক কর্মদিবসের মধ্যে আমরা রিটার্ন কনফার্মেশন আর পিকআপ ঠিকানা পাঠিয়ে দিই।",
          "৪. ট্যাগসহ পণ্যটি তার আগের প্যাকেজিংয়ে ভরে আমাদের কুরিয়ারকে দিয়ে দিন, অথবা আমরা যে ঠিকানা পাঠাই সেখানে রেখে দিন।",
          "৫. পণ্য আমাদের হাতে পৌঁছালে যাচাই করে রিফান্ড বা এক্সচেঞ্জ শুরু করি। আপনাকে মেসেজ দিয়ে জানিয়ে দিই।",
        ],
        links: [
          { label: "মাই অর্ডারস খুলে অনুরোধ শুরু করুন", href: "/dashboard/orders" },
          { label: "orders@mukrashop.com-এ অর্ডার নম্বর পাঠান", href: "mailto:orders@mukrashop.com" },
          { label: "হোয়াটসঅ্যাপে মেসেজ করুন", href: "https://wa.me/8801954447017" },
        ],
      },
      {
        id: "exchanges",
        title: "এক্সচেঞ্জ",
        icon: "",
        paragraphs: [
          "অন্য সাইজ বা রঙ দরকার? ডেলিভারির ৩ দিনের (৭২ ঘণ্টার) মধ্যে স্টকে থাকলে একটি অর্ডারে প্রথম এক্সচেঞ্জ সম্পূর্ণ ফ্রি।",
          "নতুন সাইজের দাম বেশি হলে শুধু পার্থক্যটুকু দেবেন; দাম কম হলে যেভাবে পেমেন্ট করেছিলেন সেভাবেই ফেরত পাবেন।",
          "প্রথম ফ্রি এক্সচেঞ্জের পর আবার বদলাতে চাইলে স্ট্যান্ডার্ড ডেলিভারি চার্জ ৳৮০ প্রযোজ্য হবে। কিছু করার আগেই আমরা খরচটা জানিয়ে দিই।",
        ],
        links: [
          { label: "ঠিক মিলের জন্য সাইজ গাইড দেখুন", href: "/size-guide" },
          { label: "ডেলিভারি সময় আর চার্জ দেখতে শিপিং তথ্য", href: "/shipping" },
        ],
      },
      {
        id: "refund-timeline",
        title: "রিফান্ড",
        icon: "",
        paragraphs: [
          "ফেরত আসা পণ্য পাওয়ার ২ কর্মদিবসের মধ্যে আমরা যাচাই করি। রিটার্ন অনুমোদনের পর আপনি বাছে নিতে পারেন টাকা কোন উপায়ে ফেরত পাবেন।",
          "আমরা টাকা আপনার বিকাশ, নগদ বা রকেট ওয়ালেটে ফেরত দিই, অথবা পণ্য যাচাই হওয়ার পর ব্যাংক ট্রান্সফারের মাধ্যমেও দিতে পারি। আপনি চাইলে স্টোর ক্রেডিটও নিতে পারেন।",
          "ক্যাশ অন ডেলিভারিতে কেনা পণ্যের টাকা আমরা মোবাইল ওয়ালেটে ফেরত দিই। কোন নম্বরে পাঠাব, শুধু জানিয়ে দিন। ভাউচারে কেনা অর্ডার নতুন ১২ মাসের ভাউচার কোড হিসেবে ফেরত পাবেন।",
          "আমরা কখনো আপনার পাসওয়ার্ড, OTP বা PIN চাই না, আর সেগুলো সংরক্ষণও করি না।",
        ],
        links: [
          { label: "FAQ-তে রিফান্ডের উত্তর দেখুন", href: "/faq" },
        ],
      },
      {
        id: "damaged-items",
        title: "ক্ষতিগ্রস্ত বা ভুল পণ্য",
        icon: "",
        paragraphs: [
          "পার্সেল পেয়েই খুলে দেখুন। কিছু নষ্ট, ভুল বা কম থাকলে ৭২ ঘণ্টার মধ্যে একটি ছবি বা ছোট ভিডিও পাঠান, প্যাকেজটা রেখে দিন।",
          "আমরা ফ্রি পিকআপের ব্যবস্থা করি আর এক টাকাও খরচ ব্যতিত রিপ্লেসমেন্ট পাঠাই। চাইলে পুরো টাকা ফেরতও দিতে পারি। আমাদের ভুলের জন্য আপনার এক টাকাও খরচ করা উচিত নয়।",
        ],
        links: [
          { label: "support@mukrashop.com-এ মেইল করুন", href: "mailto:support@mukrashop.com" },
          { label: "হোয়াটসঅ্যাপে ছবি পাঠান", href: "https://wa.me/8801954447017" },
          { label: "+880 1707 302038-এ ফোন করুন", href: "tel:+8801707302038" },
        ],
      },
      {
        id: "privacy-and-contact",
        title: "গোপনীয়তা আর যোগাযোগ",
        icon: "",
        paragraphs: [
          "আপনি যে তথ্য দিতে পারেন, যেমন অর্ডার নম্বর বা ছবি, সেগুলো শুধু রিটার্ন বা এক্সচেঞ্জ নির্বাহে ব্যবহার করি। আপনার তথ্য আমরা ঠিক কীভাবে নিয়ে থাকি তা আমাদের প্রাইভেসি পলিসিতে পড়তে পারেন।",
          "রিটার্ন শুরু করে উত্তর না পাচ্ছেন, অথবা আপনার অন্য কোনো প্রশ্ন থাকে তবে যোগাযোগ করুন। সাহায্য করতে আমরা সবসময় আছি।",
        ],
        links: [
          { label: "আমাদের প্রাইভেসি পলিসি দেখুন", href: "/privacy" },
          { label: "আমাদের শর্তাবলী দেখুন", href: "/terms" },
          { label: "যোগাযোগ পেজ দেখুন", href: "/contact" },
          { label: "support@mukrashop.com-এ মেইল করুন", href: "mailto:support@mukrashop.com" },
          { label: "orders@mukrashop.com-এ মেইল করুন", href: "mailto:orders@mukrashop.com" },
          { label: "+880 1707 302038-এ ফোন করুন", href: "tel:+8801707302038" },
          { label: "হোয়াটসঅ্যাপে মেসেজ করুন", href: "https://wa.me/8801954447017" },
        ],
      },
    ],
    footerNote:
      "রিটার্ন শুরু করেছেন কিন্তু উত্তর পাচ্ছেন না? অর্ডার নম্বর দিয়ে মেসেজ দিন, আমরা দেখে নেব।",
  },
};

/* -------------------------------------------------------------------------- */
/*  Privacy policy                                                             */
/* -------------------------------------------------------------------------- */

const privacy: LegalContent = {
  en: {
    title: "Privacy Policy",
    subtitle: "Your information is yours. Here is exactly what we do with it, in plain words. 🔒",
    sections: [
      {
        id: "privacy-matters",
        title: "Your Privacy Matters",
        icon: "🔒",
        paragraphs: [
          "We are parents too. We believe your family's information should stay yours, so this page explains in plain words what we keep, why we keep it, and how you can ask us to remove it.",
          "MUKRA is a store for parents and guardians aged 18 and over, buying clothes for their children. We do not knowingly collect personal information directly from children. If you are under 18, please use this site together with a parent or guardian.",
          "If anything here is unclear, ask us. We would rather answer a question than have you search through a wall of legal text. You can also read our Terms & Conditions, Return Policy, Shipping Info and FAQ for the full picture.",
        ],
      },
      {
        id: "what-we-collect",
        title: "What We Collect",
        icon: "📋",
        paragraphs: [
          "Account and profile data: your name and email when you sign up, including your Google Sign-In name and email if you choose to sign in with Google, plus a safely stored password if you create an account. We never see your password in plain text.",
          "Order and delivery details: your name, phone number, email address, delivery address and order history. That is everything needed to bring your parcel to your door across all 64 districts of Bangladesh.",
          "Payment verification: when you pay by mobile wallet or Cash on Delivery, we keep the wallet sender number and the transaction ID or screenshot you share, so we can match your payment to your order. We never ask for, and never store, your bKash, Nagad or card PIN, and we never ask for your password.",
          "Contact form messages: the name, email or phone, topic and message you send us when you reach out for help.",
          "Basic device and usage data: your browser, device type and which pages and products are viewed, in aggregate, to keep the store working and to understand what parents find useful.",
        ],
      },
      {
        id: "how-we-use-it",
        title: "How We Use It",
        icon: "🎯",
        paragraphs: [
          "To process and deliver your order to any of the 64 districts in Bangladesh, and to send you delivery updates on the phone number or email you gave us.",
          "To send you order, account and support emails, including password reset and verification messages when you ask for them.",
          "To prevent spam, fraud and bot activity, and to keep your account and checkout safe.",
          "To answer your sizing, return and exchange questions. Returns and exchanges follow our 3-day, 72-hour easy return policy.",
          "To improve store performance and understand which products and ads are useful to parents, in aggregate. We do not sell your data, and we do not send marketing messages unless you asked for them.",
        ],
        links: [
          { label: "Read our Returns & Exchanges policy (3-day, 72-hour easy returns)", href: "/returns" },
          { label: "Check delivery times and charges in our Shipping Info", href: "/shipping" },
        ],
      },
      {
        id: "who-we-share-with",
        title: "Who We Share With",
        icon: "🤝",
        paragraphs: [
          "Delivery and courier partners receive only your name, phone number and delivery address, so they can hand over your parcel.",
          "Supabase and Vercel host our database and website. They store your account and order data on secure servers and process it on our behalf under strict confidentiality.",
          "Mailjet sends our transactional and support emails on our behalf.",
          "Google provides Sign-In and our GA4 analytics. When you sign in with Google, Google shares your verified name and email with us.",
          "Meta Pixel measures how our ads perform, so we can show relevant ads to parents.",
          "Cloudflare Turnstile protects our forms from spam and bots.",
          "We never sell your personal data to anyone, at any time. Each partner below publishes its own privacy policy, and you can read them to learn more about how they handle data.",
        ],
      },
      {
        id: "cookies",
        title: "Cookies & Tracking",
        icon: "🍪",
        paragraphs: [
          "Essential cookies keep you signed in, remember your shopping bag and remember your language preference. These are needed for the store to work and cannot be switched off.",
          "Analytics cookies from GA4 tell us, in aggregate, which pages are useful so we can improve the store. If you prefer to opt out of Google Analytics, you can use the official opt-out tool below.",
          "Marketing cookies from Meta Pixel help us measure how our ads perform and show relevant ads.",
          "Security cookies from Cloudflare Turnstile help keep our forms safe from spam and bots.",
          "You can manage, block or clear cookies in your browser settings at any time. Clearing cookies will reset your saved bag, sign-in and language preference, but the store will keep working.",
        ],
      },
      {
        id: "your-rights",
        title: "Your Rights & Data Retention",
        icon: "⚖️",
        paragraphs: [
          "You can ask us to see the information we hold about you, ask us to correct something that is wrong, or ask us to delete your account and order history.",
          "You can also ask us to stop sending marketing emails. We will still send order and delivery messages, because you need those to receive your parcel.",
          "For accounting, tax and dispute resolution, we keep required order records for the legally required period. After that period ends, we delete them.",
          "Send your request from the email address on your account, or from any contact method below, and we will act on it within 7 working days.",
        ],
        links: [
          { label: "Contact us to exercise your rights", href: "/contact" },
          { label: "View your orders in My Orders", href: "/dashboard/orders" },
        ],
      },
      {
        id: "contact",
        title: "Contact Us",
        icon: "📧",
        paragraphs: [
          `Email ${LEGAL_CONTACT.email} for general help, or orders@mukrashop.com for order and return questions.`,
          `Message us on WhatsApp at +880 1954 447017, or call ${LEGAL_CONTACT.phone}, between 10:00 AM and 10:00 PM Bangladesh time.`,
          "For anything about your information, write Privacy in the subject line so it reaches the right desk quickly.",
        ],
        links: [
          { label: "Email support@mukrashop.com", href: "mailto:support@mukrashop.com" },
          { label: "Email orders@mukrashop.com", href: "mailto:orders@mukrashop.com" },
          { label: "Call +880 1707 302038", href: "tel:+8801707302038" },
          { label: "Message us on WhatsApp +880 1954 447017", href: "https://wa.me/8801954447017" },
          { label: "Visit the Contact page", href: "/contact" },
          { label: "Read the Terms & Conditions", href: "/terms" },
          { label: "Read the FAQ", href: "/faq" },
        ],
      },
    ],
    footerNote: "We keep this policy short on purpose. If a sentence is hard to read, tell us and we will rewrite it.",
    externalLinks: [
      { label: "Supabase Privacy Policy (database & auth hosting)", href: "https://supabase.com/privacy" },
      { label: "Vercel Privacy Policy (storefront hosting)", href: "https://vercel.com/legal/privacy-policy" },
      { label: "Google Privacy Policy (Sign-In & GA4)", href: "https://policies.google.com/privacy" },
      { label: "Google Analytics Opt-Out", href: "https://tools.google.com/dlpage/gaoptout" },
      { label: "Meta Privacy Policy (Meta Pixel & ad measurement)", href: "https://www.facebook.com/privacy/policy/" },
      { label: "Mailjet Privacy Policy (order, auth & support emails)", href: "https://www.mailjet.com/legal/privacy-policy/" },
      { label: "Cloudflare Privacy Policy (Turnstile spam protection)", href: "https://www.cloudflare.com/privacypolicy/" },
    ],
  },
  bn: {
    title: "গোপনীয়তা নীতি",
    subtitle: "আপনার তথ্য আপনারই। আমরা কী করি, তা একদম সোজা কথায়। 🔒",
    sections: [
      {
        id: "privacy-matters",
        title: "আপনার গোপনীয়তা গুরুত্বপূর্ণ",
        icon: "🔒",
        paragraphs: [
          "আমরাও বাবা-মা। আমরা বিশ্বাস করি, আপনার পরিবারের তথ্য আপনার কাছেই থাকা উচিত। তাই এই পেজে সহজ ভাষায় বলা আছে, কোন তথ্য রাখি, কেন রাখি, আর কীভাবে মুছে ফেলতে বলতে পারবেন।",
          "MUKRA ১৮ বছর বা তার বেশি বয়সের বাবা-মা ও অভিভাবকদের জন্য একটি দোকান, যারা তাদের বাচ্চাদের জন্য কাপড় কিনেন। আমরা জানে করে শিশুদের কোনো প্রামাণিক তথ্য সরাসরি সংগ্রহ করি না। আপনি যদি ১৮ বছরের কম বয়সের হন, তবে এই সাইট বাবা-মা বা অভিভাবকের সাথে ব্যবহার করুন।",
          "কিছু বুঝতে অসুবিধা হলে জিজ্ঞেস করুন। লম্বা আইনি লেখার ভেতরে আপনাকে খুঁজতে পাঠানোর চেয়ে প্রশ্নের উত্তর দেওয়াই আমরা পছন্দ করি। আমাদের শর্তাবলী, রিটার্ন নীতি, শিপিং তথ্য আর FAQ দেখে সম্পূর্ণ তথ্য পেতে পারেন।",
        ],
      },
      {
        id: "what-we-collect",
        title: "আমরা কী তথ্য নিই",
        icon: "📋",
        paragraphs: [
          "অ্যাকাউন্ট ও প্রোফাইলের তথ্য: সাইন আপ করার সময় আপনার নাম ও ইমেইল, গুগল সাইন ইন ব্যবহার করলে গুগলের যে নাম ও ইমেইল, আর অ্যাকাউন্ট তৈরি করলে নিরাপদে রাখা পাসওয়ার্ড। পাসওয়ার্ড আমরা কখনো সোজা ভাষায় দেখতে পাই না।",
          "অর্ডার ও ডেলিভারির তথ্য: আপনার নাম, ফোন নম্বর, ইমেইল, ডেলিভারির ঠিকানা আর অর্ডারের ইতিহাস। বাংলাদেশের ৬৪ জেলায় আপনার পার্সেল পৌঁছাতে এগুলোই দরকার।",
          "পেমেন্ট যাচাই: মোবাইল ওয়ালেট বা ক্যাশ অন ডেলিভারিতে পেমেন্ট করলে আমরা ওয়ালেট সেন্ডার নম্বর আর আপনি যে ট্রান্সাকশন আইডি বা স্ক্রিনশট দিয়েছেন তা রাখি, যাতে পেমেন্ট অর্ডারের সাথে মিলিয়ে দেখতে পারি। বিকাশ, নগদ বা কার্ডের PIN আমরা কখনো চাইি না বা রাখি না, আর পাসওয়ার্ডও কখনো চাইি না।",
          "কন্টাক্ট ফরমের বার্তা: আপনি সাহায্যের জন্য লিখলে আপনার নাম, ইমেইল বা ফোন, বিষয় আর বার্তা।",
          "ডিভাইস ও ব্যবহারের সাধারণ তথ্য: আপনার ব্রাউজার, ডিভাইস আর কোন পেজ বা পণ্য দেখা হচ্ছে, কারও নাম ছাড়াই একসাথে, যাতে দোকান ঠিকঠাক চালে আর বাবা-মাদের কী কাজে আসে বুঝতে পারি।",
        ],
      },
      {
        id: "how-we-use-it",
        title: "তথ্য কীভাবে ব্যবহার করি",
        icon: "🎯",
        paragraphs: [
          "বাংলাদেশের ৬৪ জেলা জুড়ে অর্ডার প্রক্রিয়া করে পাঠাতে, আর আপনি যে নম্বর বা ইমেইল দিয়েছেন সেখানে ডেলিভারির খবর জানাতে।",
          "অর্ডার, অ্যাকাউন্ট আর সাপোর্ট ইমেইল পাঠাতে, পাসওয়ার্ড রিসেট আর যাচাইর বার্তা যখন চাইবেন তখন দিতে।",
          "স্প্রাম, জালিয়াতি আর বট কার্যকলাপ ঠেকাতে, আর আপনার অ্যাকাউন্ট আর ক্যাশআউট নিরাপদ রাখতে।",
          "সাইজ, রিটার্ন আর এক্সচেঞ্জ প্রশ্নের উত্তর দিতে। রিটার্ন আর এক্সচেঞ্জ আমাদের ৩ দিন, ৭২ ঘণ্টার সহজ রিটার্ন নীতি অনুসরণ করে।",
          "দোকানের কার্যকারিতা আরও ভালো করতে, আর কোন পণ্য আর বিজ্ঞাপন বাবা-মাদের কাজে আসে কারও নাম ছাড়াই একসাথে বুঝতে। আমরা তথ্য বিক্রি করি না, আর আপনি না চাইলে কোনো প্রচারমূলক বার্তা পাঠাই না।",
        ],
        links: [
          { label: "আমাদের রিটার্ন ও এক্সচেঞ্জ নীতি দেখুন (৩ দিন, ৭২ ঘণ্টার সহজ রিটার্ন)", href: "/returns" },
          { label: "শিপিং তথ্যে ডেলিভারি সময় আর টাকা দেখুন", href: "/shipping" },
        ],
      },
      {
        id: "who-we-share-with",
        title: "কার সাথে শেয়ার করি",
        icon: "🤝",
        paragraphs: [
          "ডেলিভারি আর কুরিয়ার সাথী শুধু আপনার নাম, ফোন নম্বর আর ডেলিভারির ঠিকানা পায়, যাতে পার্সেল হাতে পৌঁছে দিতে পারে।",
          "Supabase আর Vercel আমাদের ডাটাবেস আর ওয়েবসাইট হোস্ট করে। তারা আপনার অ্যাকাউন্ট আর অর্ডারের তথ্য নিরাপদ সার্ভারে রাখে আর কঠোর গোপনীয়তার চুক্তিতে আমাদের হয়ে প্রক্রিয়া করে।",
          "Mailjet আমাদের হয়ে ট্রান্সেকশনাল আর সাপোর্ট ইমেইল পাঠায়।",
          "Google সাইন ইন আর GA4 বিশ্লেষণ দেয়। আপনি গুগল সাইন ইন করলে গুগল আপনার যাচাইকৃত নাম আর ইমেইল আমাদের কাছে পাঠায়।",
          "Meta Pixel আমাদের বিজ্ঞাপন কতটা কাজ করে মাপে, যাতে বাবা-মাদের প্রাসঙ্গিক বিজ্ঞাপন দেখাতে পারি।",
          "Cloudflare Turnstile আমাদের ফরমগুলোকে স্প্রাম আর বট থেকে রক্ষা করে।",
          "আমরা আপনার প্রামাণিক তথ্য কার কাছেই বিক্রি করি না, কোন সময়ই না। নিচের প্রতিটি সার্ভিস নিজের গোপনীয়তা নীতি প্রকাশ করেছে, আর তাদের তথ্য হস্তান্তর কীভাবে করে জানতে সেগুলো দেখতে পারেন।",
        ],
      },
      {
        id: "cookies",
        title: "কুকি আর ট্র্যাকিং",
        icon: "🍪",
        paragraphs: [
          "প্রয়োজনীয় কুকি আপনাকে সাইন ইন ধরে রাখে, কার্ট মনে রাখে আর ভাষার পছন্দ মনে রাখে। দোকান চালাতে এগুলো দরকার, এগুলো বন্ধ করা যায় না।",
          "GA4-এর বিশ্লেষণ কুকি কারও নাম ছাড়াই বলে দেয় কোন পেজ কাজে আসছে, যাতে আমরা দোকান ভালো করতে পারি। যদি গুগল অ্যানালিটিক্স থেকে বাদ দিতে চান, নিচের অফিসিয়াল অপ্ট-আউট টুল ব্যবহার করতে পারেন।",
          "Meta Pixel-এর মার্কেটিং কুকি বিজ্ঞাপন কতটা কাজ করে মাপতে আর প্রাসঙ্গিক বিজ্ঞাপন দেখাতে সাহায্য করে।",
          "Cloudflare Turnstile-এর নিরাপত্তা কুকি ফরমগুলোকে স্প্রাম আর বট থেকে রক্ষা করতে সাহায্য করে।",
          "আপনি যখন চান ব্রাউজার সেটিংস থেকে কুকি নিয়ন্ত্রণ করতে, বন্ধ করতে বা মুছে ফেলতে পারেন। কুকি মুছলে সংরক্ষিত কার্ট, সাইন ইন আর ভাষার পছন্দ রিসেট হবে, তবে দোকান ঠিকঠাক চলবে।",
        ],
      },
      {
        id: "your-rights",
        title: "আপনার অধিকার আর তথ্য রাখার সময়",
        icon: "⚖️",
        paragraphs: [
          "আপনি আমাদের কাছে রাখা তথ্য দেখতে চাইতে পারেন, কিছু ভুল থাকলে ঠিক করতে বলতে পারেন, বা অ্যাকাউন্ট আর অর্ডারের ইতিহাস মুছে ফেলতে বলতে পারেন।",
          "প্রচারমূলক ইমেইল বন্ধ করতেও বলতে পারেন। তবে অর্ডার আর ডেলিভারির খবর পাঠাতেই হবে, কারণ পার্সেল পাওয়ার জন্য সেগুলো প্রয়োজন।",
          "অ্যাকাউন্টিং, টাকা আর বিবাদ সমাধানের জন্য আমরা প্রয়োজনীয় অর্ডারের রেকর্ড আইন দেওয়া সময়ের জন্য রাখি। সেই সময় শেষ হলে মুছে ফেলি।",
          "অ্যাকাউন্টের ইমেইল থেকে অনুরোধ পাঠান, বা নিচের যে কোনো যোগাযোগের উপায় দিয়ে জানান, আমরা ৭ কর্মদিবসের মধ্যে ব্যবস্থা নিই।",
        ],
        links: [
          { label: "অধিকার ব্যবহার করতে আমাদের সাথে যোগাযোগ করুন", href: "/contact" },
          { label: "My Orders-এ আপনার অর্ডার দেখুন", href: "/dashboard/orders" },
        ],
      },
      {
        id: "contact",
        title: "যোগাযোগ",
        icon: "📧",
        paragraphs: [
          `সাধারণ সাহায্যের জন্য ${LEGAL_CONTACT.email} ইমেইল করুন, আর অর্ডার ও রিটার্ন প্রশ্নের জন্য orders@mukrashop.com ইমেইল করুন।`,
          `WhatsApp-এ +880 1954 447017 নম্বরে মেসেজ দিন, বা ${LEGAL_CONTACT.phone} নম্বরে কল দিন, বাংলাদেশ সময় সকাল ১০টা থেকে রাত ১০টা পর্যন্ত।`,
          "তথ্য সংক্রান্ত কোনো বিষয়ে হলে সাবজেক্টে Privacy লিখুন, যাতে দ্রুত সঠিক ডেস্কে পৌঁছায়।",
        ],
        links: [
          { label: "support@mukrashop.com ইমেইল করুন", href: "mailto:support@mukrashop.com" },
          { label: "orders@mukrashop.com ইমেইল করুন", href: "mailto:orders@mukrashop.com" },
          { label: "+880 1707 302038 নম্বরে কল দিন", href: "tel:+8801707302038" },
          { label: "WhatsApp-এ +880 1954 447017 নম্বরে মেসেজ দিন", href: "https://wa.me/8801954447017" },
          { label: "যোগাযোগ পেজ দেখুন", href: "/contact" },
          { label: "শর্তাবলী দেখুন", href: "/terms" },
          { label: "FAQ দেখুন", href: "/faq" },
        ],
      },
    ],
    footerNote: "ইচ্ছে করেই এই নীতিটি ছোট রেখেছি। কোনো লাইন পড়তে কষ্ট হলে জানান, আমরা নতুন করে লিখে দেব।",
    externalLinks: [
      { label: "Supabase Privacy Policy (ডাটাবেস ও অ্যাথ হোস্টিং)", href: "https://supabase.com/privacy" },
      { label: "Vercel Privacy Policy (স্টোরফ্রন্ট হোস্টিং)", href: "https://vercel.com/legal/privacy-policy" },
      { label: "Google Privacy Policy (সাইন ইন ও GA4)", href: "https://policies.google.com/privacy" },
      { label: "Google Analytics Opt-Out", href: "https://tools.google.com/dlpage/gaoptout" },
      { label: "Meta Privacy Policy (Meta Pixel ও বিজ্ঞাপন মাপ)", href: "https://www.facebook.com/privacy/policy/" },
      { label: "Mailjet Privacy Policy (অর্ডার, অ্যাথ ও সাপোর্ট ইমেইল)", href: "https://www.mailjet.com/legal/privacy-policy/" },
      { label: "Cloudflare Privacy Policy (Turnstile স্প্রাম রক্ষা)", href: "https://www.cloudflare.com/privacypolicy/" },
    ],
  },
};

/* -------------------------------------------------------------------------- */
/*  Shipping policy                                                            */
/* -------------------------------------------------------------------------- */

const shipping: LegalContent = {
  en: {
    title: "Shipping Information",
    subtitle: "Packed with care, delivered fast, across all of Bangladesh. 🚚",
    sections: [
      {
        id: "fast-delivery",
        title: "Fast & Reliable Delivery",
        icon: "🚚",
        paragraphs: [
          "Every parcel is checked by hand, wrapped in recycled tissue and sealed before it leaves us. Fragile items travel with extra padding.",
          "Orders placed before 2pm on a working day are handed to the courier the same day. Weekend orders leave on Sunday morning.",
        ],
      },
      {
        id: "delivery-areas",
        title: "Delivery Areas",
        icon: "🗺️",
        paragraphs: [
          "We deliver to all 64 districts of Bangladesh, including cities, towns and Union-level villages.",
          "Some very remote areas can only be reached by a district-branch pickup. If that applies to your address, our team will call you and arrange it before shipping.",
        ],
      },
      {
        id: "delivery-times",
        title: "Delivery Times",
        icon: "⏱️",
        paragraphs: [
          "Inside Dhaka city: 1 to 2 working days.",
          "Outside Dhaka, anywhere in Bangladesh: 3 to 5 working days.",
          "Very remote or island districts: 5 to 7 working days.",
          "During Eid, Puja and the winter sale peak, delivery may take one or two extra days. We will always tell you if your order is affected.",
        ],
      },
      {
        id: "shipping-costs",
        title: "Shipping Costs",
        icon: "💰",
        paragraphs: [
          "Delivery is free on orders over ৳5000.",
          "Below that, Standard delivery is ৳80 anywhere in Bangladesh. Express delivery is ৳150 and reaches you in 2 to 3 business days. You can also add optional Gift Wrap for ৳50. The price is the same in cities and villages.",
          "Cash on Delivery costs nothing extra. There is no handling fee and no hidden charge added later.",
        ],
      },
      {
        id: "tracking",
        title: "Tracking",
        icon: "📍",
        paragraphs: [
          "As soon as your parcel leaves us you get an SMS and an email with a tracking number and the courier's website.",
          "You can also see live status in your account: Dashboard → Orders → the order you want.",
          "If tracking has not moved for 48 hours, message us with your order number. We will chase the courier for you.",
        ],
      },
      {
        id: "international",
        title: "International Delivery",
        icon: "✈️",
        paragraphs: [
          "We do not ship outside Bangladesh yet, but it is next on our list. Many of our customers order for family back home.",
          "We will share updates when international shipping becomes available.",
        ],
      },
    ],
    footerNote: "Delivery looking slow? Send us your order number and we will check with the courier the same day.",
  },
  bn: {
    title: "শিপিং তথ্য",
    subtitle: "যত্নে প্যাক করা, দ্রুত পৌঁছে দেওয়া, সারা বাংলাদেশে। 🚚",
    sections: [
      {
        id: "fast-delivery",
        title: "দ্রুত ও নির্ভরযোগ্য ডেলিভারি",
        icon: "🚚",
        paragraphs: [
          "প্রতিটি পার্সেল হাতে হাতে দেখে, রিসাইকেল করা টিস্যুতে মুড়ে, সিল করে পাঠানো হয়। ভাঙার ভয় থাকলে বাড়তি প্যাডিং দিই।",
          "কাজের দিনে দুপুর ২টার আগে অর্ডার করলে ওই দিনই কুরিয়ারে দেওয়া হয়। ছুটির দিনের অর্ডার রবিবার সকালে রওনা হয়।",
        ],
      },
      {
        id: "delivery-areas",
        title: "ডেলিভারি এলাকা",
        icon: "🗺️",
        paragraphs: [
          "শহর, মফস্বল আর ইউনিয়ন পর্যায়ের গ্রামসহ বাংলাদেশের ৬৪ জেলাতেই ডেলিভারি করি।",
          "খুব দুর্গম কিছু এলাকায় শুধু জেলা শাখা থেকে গিয়ে নিতে হয়। আপনার ঠিকানা এমন হলে পার্সেল পাঠানোর আগেই আমাদের টিম ফোন করে ব্যবস্থা করে নেবে।",
        ],
      },
      {
        id: "delivery-times",
        title: "ডেলিভারির সময়",
        icon: "⏱️",
        paragraphs: [
          "ঢাকা সিটির ভিতরে: ১ থেকে ২ কর্মদিবস।",
          "ঢাকার বাইরে সারা বাংলাদেশে: ৩ থেকে ৫ কর্মদিবস।",
          "খুব দুর্গম বা দ্বীপ জেলায়: ৫ থেকে ৭ কর্মদিবস।",
          "ঈদ, পূজা বা শীতকালীন সেলের ভিড়ে এক-দুই দিন বেশি লাগতে পারে। আপনার অর্ডারে প্রভাব পড়লে আমরা আগেই জানিয়ে দেব।",
        ],
      },
      {
        id: "shipping-costs",
        title: "শিপিং খরচ",
        icon: "💰",
        paragraphs: [
          "৳৫০০০-এর বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি।",
          "এর কম হলে স্ট্যান্ডার্ড ডেলিভারি সারা বাংলাদেশে ৳৮০। এক্সপ্রেস ডেলিভারি ৳১৫০, যা ২ থেকে ৩ কর্মদিবসে পৌঁছায়। ইচ্ছে করলে আপনি ৳৫০ গিফ্ট উর্পও যোগ করতে পারেন। শহর কিংবা গ্রাম, দাম একই।",
          "ক্যাশ অন ডেলিভারিতে বাড়তি কোনো খরচ নেই। কোনো হ্যান্ডলিং ফি নেই, পরে লুকানো চার্জও যোগ হয় না।",
        ],
      },
      {
        id: "tracking",
        title: "ট্র্যাকিং",
        icon: "📍",
        paragraphs: [
          "পার্সেল রওনা হওয়ার সঙ্গে সঙ্গে SMS আর ইমেইলে ট্র্যাকিং নম্বর আর কুরিয়ারের ওয়েবসাইট পাঠিয়ে দিই।",
          "অ্যাকাউন্ট থেকেও সরাসরি দেখতে পারবেন: ড্যাশবোর্ড → অর্ডার → নির্দিষ্ট অর্ডার।",
          "৪৮ ঘণ্টা ধরে ট্র্যাকিং না নড়লে অর্ডার নম্বর দিয়ে জানান। আমরা কুরিয়ারের সাথে যোগাযোগ করব।",
        ],
      },
      {
        id: "international",
        title: "আন্তর্জাতিক ডেলিভারি",
        icon: "✈️",
        paragraphs: [
          "এখনো বাংলাদেশের বাইরে পাঠাই না, তবে ভবিষ্যতে এটি চালু করার পরিকল্পনা আছে। অনেক গ্রাহক পরিবারের জন্য দেশে অর্ডার করেন।",
          "পেজের নিচে নিউজলেটারে সাবস্ক্রাইব করুন, আন্তর্জাতিক শিপিং চালু হলে সবার আগে জানতে পারবেন।",
        ],
      },
    ],
    footerNote: "ডেলিভারি দেরি হচ্ছে মনে হচ্ছে? অর্ডার নম্বর পাঠান। একই দিনে কুরিয়ারের সাথে কথা বলব।",
  },
};

/* -------------------------------------------------------------------------- */
/*  FAQ                                                                        */
/* -------------------------------------------------------------------------- */

const faq: LegalContent = {
  en: {
    title: "Frequently Asked Questions",
    subtitle: "The twelve questions we get asked most, answered in a sentence or two. 💬",
    sections: [
      {
        id: "place-order",
        title: "How do I place an order?",
        icon: "🛒",
        paragraphs: [
          "Pick what you like, tap “Add to Cart”, then open the bag icon and choose Checkout. Add your name, phone number and address, pick a payment method, and you are done. It takes about a minute.",
          "You can also open Quick View on any product to add it without leaving the shop page.",
        ],
      },
      {
        id: "payment-methods",
        title: "What payment methods do you accept?",
        icon: "💳",
        paragraphs: [
          "Cash on Delivery, bKash, Nagad and Rocket. Card payments through SSLCommerz are coming soon.",
          "For the mobile wallets you send the money to the number shown at checkout, add your order number as the reference, and upload a screenshot so we can confirm quickly.",
        ],
      },
      {
        id: "delivery-time",
        title: "How long will delivery take?",
        icon: "⏱️",
        paragraphs: [
          "Inside Dhaka: 1–2 working days. Everywhere else in Bangladesh: 3–5 working days, and 5–7 days for the most remote districts.",
          "Order before 2pm on a working day and we hand it to the courier the same day.",
        ],
      },
      {
        id: "can-return",
        title: "Can I return something?",
        icon: "🔄",
        paragraphs: [
          "Yes, you have 3 days (72 hours) from delivery. Items should be unworn and unwashed, with their tags still on.",
          "Innerwear, personalised items and “final sale” pieces cannot be returned for hygiene and stock reasons.",
        ],
      },
      {
        id: "track-order",
        title: "How do I track my order?",
        icon: "📍",
        paragraphs: [
          "We text and email you a tracking number the moment the parcel leaves us.",
          "You can also see live status in your account: Dashboard → Orders → the order you want.",
        ],
      },
      {
        id: "outside-dhaka",
        title: "Do you deliver outside Dhaka?",
        icon: "🗺️",
        paragraphs: [
          "Yes, to all 64 districts, including towns and villages at Union level.",
          "A few very remote areas need a district-branch pickup; if that is your address, we call you before shipping to arrange it.",
        ],
      },
      {
        id: "kid-safe",
        title: "Are the clothes safe for kids?",
        icon: "🌿",
        paragraphs: [
          "Everything is made from soft, skin-friendly fabric, mostly organic cotton. We use OEKO-TEX certified dyes and no harsh chemicals.",
          "Buttons are stitched extra tight and seams are flat, so there is nothing scratchy to complain about. For children under three, please keep the usual adult supervision.",
        ],
      },
      {
        id: "right-size",
        title: "How do I know the right size?",
        icon: "📏",
        paragraphs: [
          "Every product page has a size chart with age ranges in years and chest/length measurements in inches.",
          "When in doubt, size up. Kids grow fast, and a slightly loose dress or tee lasts a season longer. Still unsure? Message us with your child's age and height and we will suggest a size.",
        ],
      },
      {
        id: "exchange-size",
        title: "Can I exchange for a different size?",
        icon: "🔁",
        paragraphs: [
          "Yes — within 3 days (72 hours) of delivery, the first exchange on an order is free if the size you want is in stock.",
          "If the new size costs more you pay only the difference; if it costs less we refund the difference the same way you paid.",
        ],
      },
      {
        id: "cod",
        title: "Is Cash on Delivery available?",
        icon: "💵",
        paragraphs: [
          "Yes, anywhere in Bangladesh. You pay the delivery partner in cash when the parcel reaches you. There is no extra fee.",
          "Keeping exact change ready helps the courier hand over your parcel faster.",
        ],
      },
      {
        id: "support",
        title: "How do I contact support?",
        icon: "📞",
        paragraphs: [
          `Email ${LEGAL_CONTACT.email} or call ${LEGAL_CONTACT.phone} between 10am and 10pm, any day.`,
          "You can also send us a direct message on Instagram or WhatsApp. We reply within one working day, usually much sooner.",
        ],
      },
      {
        id: "gift-wrap",
        title: "Do you offer gift wrapping?",
        icon: "🎁",
        paragraphs: [
          "When gift wrap is available, select it at checkout and review the displayed price before placing your order.",
          "Add the message you would like on the note in the order notes box. Birthdays, baby showers and Eid gifts are our favourite ones to pack.",
        ],
      },
    ],
    footerNote: "Not answered here? Email or call us. A real person replies within one working day.",
  },
  bn: {
    title: "সাধারণ জিজ্ঞাসা",
    subtitle: "সবচেয়ে বেশি যে বারোটি প্রশ্ন আসে, এক-দুই বাক্যে উত্তর। 💬",
    sections: [
      {
        id: "place-order",
        title: "কীভাবে অর্ডার করব?",
        icon: "🛒",
        paragraphs: [
          "পছন্দের পণ্য বেছে নিয়ে “Add to Cart” চাপুন, তারপর ব্যাগ আইকনে গিয়ে Checkout বেছে নিন। নাম, ফোন নম্বর আর ঠিকানা দিয়ে পেমেন্ট পদ্ধতি বাছলেই কাজ শেষ। এক মিনিটের ব্যাপার।",
          "শপ পেজ না ছেড়েই অর্ডার করতে চাইলে যেকোনো পণ্যে Quick View খুলে যোগ করতে পারেন।",
        ],
      },
      {
        id: "payment-methods",
        title: "কোন কোন উপায়ে পেমেন্ট করা যায়?",
        icon: "💳",
        paragraphs: [
          "ক্যাশ অন ডেলিভারি, বিকাশ, নগদ আর রকেট। SSLCommerz-এর কার্ড পেমেন্ট শিগগিরই আসছে।",
          "মোবাইল ওয়ালেটে checkout-এ দেখানো নম্বরে টাকা পাঠাবেন, রেফারেন্সে অর্ডার নম্বর দেবেন, আর দ্রুত কনফার্মেশনের জন্য স্ক্রিনশট আপলোড করবেন।",
        ],
      },
      {
        id: "delivery-time",
        title: "ডেলিভারিতে কত সময় লাগে?",
        icon: "⏱️",
        paragraphs: [
          "ঢাকার ভিতরে ১–২ কর্মদিবস লাগে। সারা বাংলাদেশে ৩–৫ কর্মদিবস, আর খুব দুর্গম জেলায় ৫–৭ দিন।",
          "কাজের দিনে দুপুর ২টার আগে অর্ডার করলে সেদিনই কুরিয়ারে দিয়ে দিই।",
        ],
      },
      {
        id: "can-return",
        title: "পণ্য ফেরত দেওয়া যাবে?",
        icon: "🔄",
        paragraphs: [
          "হ্যাঁ, ডেলিভারির দিন থেকে ৩ দিনের (৭২ ঘণ্টার) সময় পাবেন। পণ্য অব্যবহৃত ও না ধোয়া থাকতে হবে, আর ট্যাগ লাগানো থাকতে হবে।",
          "স্বাস্থ্য ও স্টকের কারণে ভেতরের পোশাক, কাস্টমাইজ করা পণ্য এবং “ফাইনাল সেল” পণ্য ফেরত নেওয়া হয় না।",
        ],
      },
      {
        id: "track-order",
        title: "অর্ডার ট্র্যাক করব কীভাবে?",
        icon: "📍",
        paragraphs: [
          "পার্সেল রওনা হওয়ার সঙ্গে সঙ্গে SMS আর ইমেইলে ট্র্যাকিং নম্বর পাবেন।",
          "অ্যাকাউন্টের ড্যাশবোর্ড → অর্ডার থেকেও সরাসরি অবস্থা দেখতে পারবেন।",
        ],
      },
      {
        id: "outside-dhaka",
        title: "ঢাকার বাইরে ডেলিভারি দেন?",
        icon: "🗺️",
        paragraphs: [
          "হ্যাঁ, ইউনিয়ন পর্যায়ের গ্রাম-বাজারসহ ৬৪ জেলাতেই ডেলিভারি করি।",
          "খুব দুর্গম কিছু এলাকায় জেলা শাখা থেকে সংগ্রহ করতে হয়; আপনার ঠিকানা এমন হলে পাঠানোর আগেই ফোন করে ব্যবস্থা নিই।",
        ],
      },
      {
        id: "kid-safe",
        title: "পোশাক কি বাচ্চাদের জন্য নিরাপদ?",
        icon: "🌿",
        paragraphs: [
          "সব পণ্যই নরম, ত্বকের জন্য আরামদায়ক কাপড়ে তৈরি, যার বেশিরভাগই অর্গানিক কটন। রঙে OEKO-TEX সনদপ্রাপ্ত উপাদান ব্যবহার করা হয়, কোনো ক্ষতিকর রাসায়নিক নয়।",
          "বোতামগুলো খুব শক্ত করে সেলাই করা এবং সিমগুলো সমান, তাই গায়ে খোঁচা লাগার মতো কিছু নেই। তবে তিন বছরের কম বয়সী বাচ্চার ক্ষেত্রে বড়দের নজর রাখা জরুরি।",
        ],
      },
      {
        id: "right-size",
        title: "সঠিক সাইজ কীভাবে বুঝব?",
        icon: "📏",
        paragraphs: [
          "প্রতিটি পণ্যের পেজে সাইজ চার্ট আছে। সেখানে বয়স (বছরে) আর বুক/লম্বার মাপ (ইঞ্চিতে) দেওয়া আছে।",
          "সন্দেহ হলে এক সাইজ বড় নিন। বাচ্চারা দ্রুত বড় হয়, তাই একটু ঢিলেঢালা পোশাক এক সিজন বেশি চলে। তবুও নিশ্চিত না হলে বাচ্চার বয়স আর উচ্চতা জানিয়ে মেসেজ দিন। আমরা সাইজ বলে দেব।",
        ],
      },
      {
        id: "exchange-size",
        title: "সাইজ বদলানো যাবে?",
        icon: "🔁",
        paragraphs: [
          "হ্যাঁ, ডেলিভারির ৩ দিনের (৭২ ঘণ্টার) মধ্যে চাওয়া সাইজ স্টকে থাকলে একটি অর্ডারে প্রথম এক্সচেঞ্জ সম্পূর্ণ ফ্রি।",
          "নতুন সাইজের দাম বেশি হলে শুধু পার্থক্য দেবেন, কম হলে যেভাবে পেমেন্ট করেছিলেন সেভাবেই ফেরত পাবেন।",
        ],
      },
      {
        id: "cod",
        title: "ক্যাশ অন ডেলিভারি আছে?",
        icon: "💵",
        paragraphs: [
          "হ্যাঁ, সারা বাংলাদেশে। পার্সেল হাতে পেয়ে ডেলিভারি পার্টনারকে নগদ টাকা দেবেন। কোনো বাড়তি ফি নেই।",
          "খুচরা টাকা প্রস্তুত থাকলে পার্সেলটা আরও দ্রুত হাতে পাবেন।",
        ],
      },
      {
        id: "support",
        title: "সাপোর্টে যোগাযোগ করব কীভাবে?",
        icon: "📞",
        paragraphs: [
          `যেকোনো দিন সকাল ১০টা থেকে রাত ১০টার মধ্যে ${LEGAL_CONTACT.email} ইমেইল করুন বা ${LEGAL_CONTACT.phone} নম্বরে কল দিন।`,
          "ইনস্টাগ্রাম বা হোয়াটসঅ্যাপে সরাসরি মেসেজও দিতে পারেন। এক কর্মদিবসের মধ্যে উত্তর পাবেন, বেশিরভাগ সময় তারও আগে।",
        ],
      },
      {
        id: "gift-wrap",
        title: "গিফট র‍্যাপ করা যায়?",
        icon: "🎁",
        paragraphs: [
          "হ্যাঁ, checkout-এ “Gift wrap” টিক দিন। ছোট একটি চার্জ যোগ হবে (ডেমো স্টোরে ৩.৯৯ ডলার)। ক্রাফট কাগজে ফিতা আর হাতে লেখা নোটসহ প্যাক করা হয়, তবে দামের কোনো লেখা থাকে না।",
          "নোটে কী লিখতে চান, অর্ডার নোটের ঘরে লিখে দিন। জন্মদিন, বেবি শাওয়ার আর ঈদের গিফট প্যাক করতে আমাদের সবচেয়ে ভালো লাগে।",
        ],
      },
    ],
    footerNote: "এখানে উত্তর পাননি? ইমেইল বা কল করুন। এক কর্মদিবসের মধ্যে একজন সত্যিকারের মানুষ উত্তর দেবেন।",
  },
};

export const LEGAL_CONTENT: Readonly<Record<LegalDocKey, LegalContent>> = {
  terms,
  returns,
  privacy,
  shipping,
  faq,
};

export type LegalDocKey = keyof typeof LEGAL_DOCS;

/** Convenience helper for pages: `getLegalDoc("terms")`. */
export function getLegalDoc(key: LegalDocKey): LegalContent {
  return LEGAL_CONTENT[key];
}
