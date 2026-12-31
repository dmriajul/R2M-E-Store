import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Camera,
  Leaf,
  Mail,
  MessageCircle,
  Phone,
  RotateCcw,
  ShieldCheck,
  Truck,
  Wallet,
} from "lucide-react";
import { Reveal } from "@/components/sections/Reveal";
import { JsonLd } from "@/components/seo/JsonLd";
import { SITE } from "@/lib/site";
import { LEGAL_CONTACT } from "@/lib/legal-content";

export const metadata: Metadata = {
  title: { absolute: "About MUKRA | Premium Kids Fashion in Bangladesh" },
  description:
    "Meet the founder of MUKRA — premium, skin-safe kids fashion in Bangladesh. Fast nationwide delivery, 3-day/72-hour easy returns, COD & wallet payments.",
  keywords: [
    "about mukra",
    "mukra founder",
    "kids fashion bangladesh",
    "premium kids clothing",
    "mukra quality",
  ],
  openGraph: {
    title: "About MUKRA | Premium Kids Fashion in Bangladesh",
    description:
      "Meet the founder of MUKRA — premium, skin-safe kids fashion in Bangladesh. Fast nationwide delivery, 3-day/72-hour easy returns, COD & wallet payments.",
    type: "website",
    url: `${SITE.url}/about`,
    siteName: SITE.kidsBrand,
  },
};

/** The MUKRA Standard — four promises, rendered on the About page. */
const TRUST_PILLARS = [
  {
    icon: Truck,
    title: "Fast Nationwide Delivery",
    body: "Reliable delivery across all 64 districts in Bangladesh. Dhaka: 1-2 working days, outside Dhaka: 3-5 days. Standard delivery charges apply at checkout.",
  },
  {
    icon: RotateCcw,
    title: "3-Day / 72-Hour Easy Exchange",
    body: "Not the right size? Exchange within 3 days (72 hours) for another size — the first exchange is free.",
  },
  {
    icon: Wallet,
    title: "COD + bKash / Nagad / Rocket",
    body: "Pay the way you prefer. Cash on delivery anywhere in Bangladesh, or pay online in seconds.",
  },
  {
    icon: ShieldCheck,
    title: "OEKO-TEX Safe Dyes & Quality Check",
    body: "Soft, skin-safe fabric with certified dyes. Every piece is checked by hand before it ships.",
  },
] as const;

/** The MUKRA Quality Standard — three visual commitments. */
const QUALITY_BLOCKS = [
  {
    icon: Camera,
    image: "/images/categories/frocks-dresses.jpg",
    title: "Honest Photos & Clear Sizing",
    body: "No airbrushed product shots. Every piece is photographed the way it actually looks. Clear size charts on every product page, so you know exactly what arrives.",
  },
  {
    icon: Leaf,
    image: "/images/categories/tops-tees.jpg",
    title: "Skin-Safe Breathable Fabrics",
    body: "Soft, breathable fabric against sensitive skin, with OEKO-TEX certified dyes and no harsh chemicals. Flat seams, tight stitching, no scratchy edges.",
  },
  {
    icon: Activity,
    image: "/images/categories/outerwear.jpg",
    title: "Built for Everyday Play in Bangladesh",
    body: "Clothes made for the heat, the rain, the playground and the school run — not just for the photo. Tough stitching and fabrics that survive regular play, wash after wash.",
  },
] as const;

/** Mini-FAQ — the three questions parents ask before ordering. */
const REASSURANCE = [
  {
    q: "How long does delivery take?",
    a: "Dhaka: 1–2 working days. Rest of Bangladesh: 3–5 working days (5–7 for the most remote districts). Order before 2 PM on a working day and we ship the same day.",
    href: "/faq",
    cta: "See full FAQ",
  },
  {
    q: "Can I return or exchange an order?",
    a: "Yes. You have 3 days (72 hours) from delivery to return or exchange. The first exchange is free, as long as the item you want is in stock.",
    href: "/returns",
    cta: "Read the full return policy",
  },
  {
    q: "Are the clothes safe for my child's skin?",
    a: "Yes. Every piece is made from soft, skin-friendly fabric — mostly organic cotton — with OEKO-TEX certified dyes and no harsh chemicals.",
    href: "/faq",
    cta: "See full FAQ",
  },
] as const;

/** Founder story — verbatim, only split into paragraphs. */
const FOUNDER_STORY = [
  "Buying things for kids usually looks easier than it actually is. On a screen, everything looks soft and well made. Then the package arrives, the fabric feels rough, the fit is off, or the color starts fading after a couple of washes. I started Mukra Shop because I got tired of seeing parents deal with that guesswork.",
  "Hi, I am Khandokar Riajul Islam, the founder of Mukra. Over the past few years, I worked behind the scenes as a digital marketer for several e-commerce brands. That experience showed me a lot about how online shopping works, and more importantly, where it falls short for everyday buyers. I saw how frustrating it is when products do not match the promises made in ads. I wanted to build something different, starting with a space where parents can actually trust what they are buying.",
  "At Mukra, we keep a focused collection of everyday kids' products designed for the weather and real routines here in Bangladesh. Instead of trying to sell everything, I focus on the details that matter: how a fabric feels against a child's skin, whether the stitching holds up after regular play, and whether the sizing makes sense.",
  "What you see in our photos is what arrives at your doorstep. We share clear measurements, keep our prices fair, and make sure ordering from us is straightforward from start to finish.",
  "At the end of the day, my goal is simple. I want your child to feel comfortable, and I want you to feel good about what you bought for them.",
] as const;

/** JSON-LD AboutPage structured data — founder + contact, in the initial HTML. */
const aboutSchema = {
  "@context": "https://schema.org",
  "@type": "AboutPage",
  name: "About MUKRA",
  description:
    "Premium, skin-safe kids fashion in Bangladesh. A note from the founder, our quality standard, and 3-day/72-hour easy returns.",
  mainEntity: {
    "@type": "Organization",
    name: SITE.kidsBrand,
    foundingDate: "2024",
    founder: {
      "@type": "Person",
      name: "Khandokar Riajul Islam",
      jobTitle: "Founder",
    },
    telephone: LEGAL_CONTACT.phone,
    email: LEGAL_CONTACT.email,
  },
};

/** Shared gold "primary" CTA styling, matching the storefront buttons. */
const PRIMARY_CTA =
  "group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-8 text-sm font-semibold tracking-[0.16em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_40px_-8px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-safe:hover:scale-[1.02]";
const SECONDARY_CTA =
  "group inline-flex h-12 items-center justify-center gap-2 rounded-full border border-glass-border bg-glass px-8 text-sm font-semibold tracking-[0.16em] text-foreground uppercase backdrop-blur-md transition-all duration-500 ease-[var(--ease-luxe)] hover:border-primary/60 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export default function AboutPage() {
  return (
    <>
      <JsonLd id="about-schema" data={aboutSchema} />

      {/* ============================================================ */}
      {/* SECTION 1 — HERO BANNER                                     */}
      {/* ============================================================ */}
      <section
        aria-labelledby="about-hero-title"
        className="relative w-full overflow-hidden"
      >
        <div className="relative isolate min-h-[62vh] w-full sm:min-h-[72vh] lg:min-h-[80vh]">
          <Image
            src="/images/campaigns/winter-edit.jpg"
            alt="A child in a MUKRA outfit, warmly dressed for the season"
            fill
            sizes="100vw"
            className="object-cover"
            priority
          />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-r from-[#050816] via-[#050816]/75 to-[#050816]/25"
          />
          <div
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#050816]/85 to-transparent"
          />

          <div className="relative mx-auto flex min-h-[62vh] w-full max-w-7xl flex-col justify-center px-4 py-16 sm:min-h-[72vh] sm:px-6 lg:min-h-[80vh] lg:px-8 lg:py-20">
            <div className="max-w-2xl">
              <Reveal distance={16}>
                <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
                  About MUKRA
                </p>
              </Reveal>
              <Reveal delay={0.08} distance={16}>
                <h1
                  id="about-hero-title"
                  className="theme-heading mt-5 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl"
                >
                  Premium kids fashion, made for Bangladeshi parents.
                </h1>
                <span
                  aria-hidden
                  className="mt-5 block h-px w-24 bg-gradient-to-r from-primary via-primary/50 to-transparent"
                />
              </Reveal>
              <Reveal delay={0.16} distance={16}>
                <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
                  Soft, breathable fabrics for ages 0–14 — with a 3-day / 72-hour
                  easy return if anything is not right.
                </p>
              </Reveal>
              <Reveal delay={0.24} distance={16}>
                <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Link href="/shop" className={PRIMARY_CTA}>
                    Shop the Collection
                    <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
                  </Link>
                  <Link href="/faq" className={SECONDARY_CTA}>
                    View Size Guide & FAQ
                  </Link>
                </div>
              </Reveal>
              <Reveal delay={0.32} distance={16}>
                <p className="mt-8 text-xs tracking-[0.18em] text-white/70 uppercase">
                  DELIVERY TO ALL 64 DISTRICTS · 3-day / 72-hour returns ·
                  Cash on delivery
                </p>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* SECTION 2 — TRUST & PROOF STRIP                            */}
      {/* ============================================================ */}
      <section
        aria-labelledby="trust-title"
        className="py-16 lg:py-20"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              The MUKRA Standard
            </p>
            <h2
              id="trust-title"
              className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
            >
              What we promise on every order
            </h2>
            <span
              aria-hidden
              className="mt-5 block w-24 border-t border-dashed border-primary/60"
            />
          </Reveal>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST_PILLARS.map((pillar, index) => {
              const Icon = pillar.icon;
              return (
                <Reveal key={pillar.title} delay={index * 0.07} className="h-full">
                  <div className="glass-soft group relative h-full overflow-hidden rounded-3xl p-6 transition-all duration-500 ease-[var(--ease-luxe)] hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_28px_60px_-26px_rgba(0,0,0,0.95),0_0_34px_-14px_rgba(212,175,55,0.35)] sm:p-7">
                    <span
                      aria-hidden
                      className="pointer-events-none absolute -top-20 -right-16 size-44 rounded-full bg-primary/8 blur-3xl transition-opacity duration-500 group-hover:opacity-160"
                    />
                    <span className="relative inline-flex size-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary transition-transform duration-500 ease-[var(--ease-luxe)] group-hover:scale-110">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <h3 className="relative mt-5 text-base font-semibold tracking-tight text-foreground">
                      {pillar.title}
                    </h3>
                    <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">
                      {pillar.body}
                    </p>
                    <span
                      aria-hidden
                      className="mt-6 block h-px w-10 bg-primary/40 transition-all duration-500 ease-[var(--ease-luxe)] group-hover:w-16 group-hover:bg-primary"
                    />
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* SECTION 3 — FOUNDER STORY                                   */}
      {/* ============================================================ */}
      <section
        aria-labelledby="founder-title"
        className="border-y border-glass-border bg-glass/40 py-16 lg:py-20"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              Our Story
            </p>
            <h2
              id="founder-title"
              className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
            >
              A Note from the Founder
            </h2>
            <span
              aria-hidden
              className="mt-5 block w-24 border-t border-dashed border-primary/60"
            />
          </Reveal>

          <div className="mt-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:gap-12">
            {/* Founder portrait placeholder (VD-3) — swap for a real photo. */}
            <Reveal className="order-1 lg:order-none">
              <div className="relative aspect-[4/5] overflow-hidden rounded-3xl border border-glass-border bg-gradient-to-br from-[#0A3622] via-[#050816] to-[#050816]">
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center text-7xl font-bold tracking-tight text-primary/30"
                >
                  KRI
                </span>
                <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-[#050816]/80 to-transparent px-5 py-4">
                  <span className="text-xs font-semibold tracking-[0.2em] text-primary uppercase">
                    Founder Portrait
                  </span>
                  <span className="text-xs text-muted-foreground">placeholder</span>
                </span>
                <span
                  aria-hidden
                  className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-primary/10 blur-3xl"
                />
              </div>
            </Reveal>

            {/* Story text */}
            <Reveal delay={0.1} className="order-2 lg:order-none">
              <div className="max-w-2xl">
                {/* Pull-quote */}
                <blockquote className="relative mb-8 border-l-2 border-primary/60 pl-5">
                  <span
                    aria-hidden
                    className="absolute -top-3 left-0 text-5xl leading-none text-primary/30"
                  >
                    &ldquo;
                  </span>
                  <p className="theme-heading text-xl font-semibold leading-snug text-foreground sm:text-2xl">
                    What you see in our photos is what arrives at your doorstep.
                  </p>
                </blockquote>

                <div className="flex flex-col gap-4">
                  {FOUNDER_STORY.map((paragraph) => (
                    <p
                      key={paragraph}
                      className="text-[15px] leading-relaxed text-muted-foreground sm:text-base"
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>

                <p className="mt-8 text-sm font-semibold text-foreground">
                  — Khandokar Riajul Islam
                  <span className="block font-normal text-muted-foreground">
                    Founder, MUKRA
                  </span>
                </p>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* SECTION 4 — QUALITY STANDARD                                */}
      {/* ============================================================ */}
      <section
        aria-labelledby="quality-title"
        className="py-16 lg:py-20"
      >
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              What We Stand For
            </p>
            <h2
              id="quality-title"
              className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
            >
              The MUKRA Quality Standard
            </h2>
            <span
              aria-hidden
              className="mt-5 block w-24 border-t border-dashed border-primary/60"
            />
          </Reveal>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {QUALITY_BLOCKS.slice(0, 2).map((block, index) => {
              const Icon = block.icon;
              return (
                <Reveal key={block.title} delay={index * 0.08} className="h-full">
                  <figure className="glass-soft group h-full overflow-hidden rounded-3xl">
                    <div className="relative aspect-[4/3] overflow-hidden">
                      <Image
                        src={block.image}
                        alt=""
                        fill
                        sizes="(min-width: 768px) 50vw, 100vw"
                        className="object-cover transition-transform duration-700 ease-[var(--ease-luxe)] group-hover:scale-105"
                      />
                      <span className="absolute left-4 top-4 inline-flex size-11 items-center justify-center rounded-xl border border-glass-border bg-[#050816]/70 text-primary backdrop-blur-md">
                        <Icon className="size-5" aria-hidden />
                      </span>
                    </div>
                    <figcaption className="p-6 sm:p-7">
                      <h3 className="text-lg font-semibold tracking-tight text-foreground">
                        {block.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {block.body}
                      </p>
                    </figcaption>
                  </figure>
                </Reveal>
              );
            })}
          </div>

          {/* Third block spans full width */}
          <Reveal delay={0.16} className="mt-6 md:mt-0">
            <figure className="glass-soft group overflow-hidden rounded-3xl">
              <div className="grid grid-cols-1 md:grid-cols-[1.1fr_1fr]">
                <div className="relative aspect-[16/10] md:aspect-auto">
                  <Image
                    src={QUALITY_BLOCKS[2].image}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 45vw, 100vw"
                    className="object-cover transition-transform duration-700 ease-[var(--ease-luxe)] group-hover:scale-105"
                  />
                  <span className="absolute left-4 top-4 inline-flex size-11 items-center justify-center rounded-xl border border-glass-border bg-[#050816]/70 text-primary backdrop-blur-md">
                    <Activity className="size-5" aria-hidden />
                  </span>
                </div>
                <figcaption className="p-6 sm:p-8 md:p-10">
                  <h3 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    {QUALITY_BLOCKS[2].title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {QUALITY_BLOCKS[2].body}
                  </p>
                </figcaption>
              </div>
            </figure>
          </Reveal>
        </div>
      </section>

      {/* ============================================================ */}
      {/* SECTION 5 — DIRECT CONTACT & REASSURANCE                   */}
      {/* ============================================================ */}
      <section
        aria-labelledby="contact-title"
        className="py-16 lg:py-20"
      >
        <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              Get in Touch
            </p>
            <h2
              id="contact-title"
              className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
            >
              Need help before you order?
            </h2>
            <span
              aria-hidden
              className="mt-5 block w-24 border-t border-dashed border-primary/60"
            />
          </Reveal>

          <Reveal delay={0.1}>
            <div className="glass-soft mt-10 rounded-3xl p-6 sm:p-8">
              <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                We reply within one working day — usually much sooner. Available
                every day, 10:00 AM – 10:00 PM (Bangladesh time).
              </p>

              <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <li className="flex flex-col gap-1">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                    <Phone className="size-5" aria-hidden />
                  </span>
                  <a
                    href={`tel:${LEGAL_CONTACT.phone.replace(/[^+\d]/g, "")}`}
                    className="mt-3 text-sm font-semibold text-foreground hover:text-primary"
                  >
                    {LEGAL_CONTACT.phone}
                  </a>
                  <span className="text-xs text-muted-foreground">Call us</span>
                </li>
                <li className="flex flex-col gap-1">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                    <Mail className="size-5" aria-hidden />
                  </span>
                  <a
                    href={`mailto:${LEGAL_CONTACT.email}`}
                    className="mt-3 text-sm font-semibold text-foreground hover:text-primary"
                  >
                    {LEGAL_CONTACT.email}
                  </a>
                  <span className="text-xs text-muted-foreground">Email us</span>
                </li>
                <li className="flex flex-col gap-1">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                    <MessageCircle className="size-5" aria-hidden />
                  </span>
                  <a
                    href={`https://wa.me/${LEGAL_CONTACT.phone.replace(/[^+\d]/g, "").replace("+", "")}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="mt-3 text-sm font-semibold text-foreground hover:text-primary"
                  >
                    Message on WhatsApp
                  </a>
                  <span className="text-xs text-muted-foreground">Chat with us</span>
                </li>
              </ul>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/faq"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-glass-border px-6 text-xs font-semibold tracking-[0.14em] text-foreground uppercase transition-all duration-300 hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  View FAQ
                </Link>
                <Link
                  href="/returns"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-glass-border px-6 text-xs font-semibold tracking-[0.14em] text-foreground uppercase transition-all duration-300 hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Read Our Return Policy
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============================================================ */}
      {/* SECTION 6 — QUICK REASSURANCE (MINI-FAQ)                    */}
      {/* ============================================================ */}
      <section
        aria-labelledby="reassurance-title"
        className="border-t border-glass-border py-16 lg:py-20"
      >
        <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              Quick Reassurance
            </p>
            <h2
              id="reassurance-title"
              className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
            >
              Three things parents ask before ordering
            </h2>
            <span
              aria-hidden
              className="mt-5 block w-24 border-t border-dashed border-primary/60"
            />
          </Reveal>

          <div className="mt-8 flex flex-col gap-0">
            {REASSURANCE.map((item, index) => (
              <Reveal key={item.q} delay={index * 0.07}>
                <div className="border-b border-glass-border last:border-0">
                  <div className="flex items-center gap-3 py-5">
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-xl border border-glass-border bg-[#141414] text-sm font-bold text-primary"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <h3 className="flex-1 text-base font-semibold text-foreground sm:text-lg">
                      {item.q}
                    </h3>
                  </div>
                  <div className="flex flex-col gap-3 pb-5 pl-12 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <p className="text-sm leading-relaxed text-muted-foreground sm:max-w-[70%]">
                      {item.a}
                    </p>
                    <Link
                      href={item.href}
                      className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary transition-colors duration-300 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {item.cta}
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={0.16}>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Link href="/shop" className={PRIMARY_CTA}>
                Back to Shop
                <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </Link>
              <Link
                href="/faq"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-glass-border bg-glass px-8 text-sm font-semibold tracking-[0.16em] text-foreground uppercase backdrop-blur-md transition-all duration-500 ease-[var(--ease-luxe)] hover:border-primary/60 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Read the Full FAQ
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
