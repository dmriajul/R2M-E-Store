import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Mail,
  MessageCircle,
  Package,
  Phone,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Reveal } from "@/components/sections/Reveal";
import { ContactForm } from "@/components/sections/ContactForm";
import { JsonLd } from "@/components/seo/JsonLd";
import { LEGAL_CONTACT } from "@/lib/legal-content";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: "Contact | MUKRA" },
  description:
    "Get in touch with the MUKRA team. WhatsApp, phone, and email support for sizing, delivery and orders. We reply within one working day, every day from 10:00 AM to 10:00 PM Bangladesh time.",
  keywords: [
    "contact mukra",
    "mukra support",
    "kids fashion bangladesh contact",
    "mukrashop contact",
  ],
  openGraph: {
    title: "Contact | MUKRA",
    description:
      "Reach the MUKRA team directly. WhatsApp, phone and email support, every day from 10:00 AM to 10:00 PM Bangladesh time.",
    type: "website",
    url: `${SITE.url}/contact`,
    siteName: SITE.kidsBrand,
  },
};

const WA_LINK = "https://wa.me/8801954447017";
const WA_DISPLAY = "+880 1954 447017";
const ORDERS_EMAIL = "orders@mukrashop.com";

const HOURS_TEXT = "Open every day, 10:00 AM to 10:00 PM (Bangladesh time)";

const CONTACT_CARDS = [
  {
    label: "WhatsApp",
    value: WA_DISPLAY,
    subtitle: "Fastest reply, chat with us",
    href: WA_LINK,
    icon: MessageCircle,
  },
  {
    label: "Call Us",
    value: LEGAL_CONTACT.phone,
    subtitle: "Direct phone support",
    href: `tel:${LEGAL_CONTACT.phone.replace(/[^+\d]/g, "")}`,
    icon: Phone,
  },
  {
    label: "General Help",
    value: LEGAL_CONTACT.email,
    subtitle: "Sizing, product & account help",
    href: `mailto:${LEGAL_CONTACT.email}`,
    icon: Mail,
  },
  {
    label: "Order Support",
    value: ORDERS_EMAIL,
    subtitle: "Tracking, returns & exchanges",
    href: `mailto:${ORDERS_EMAIL}`,
    icon: Package,
  },
] as const;

const QUICK_LINKS = [
  { label: "Track My Order", href: "/dashboard/orders", icon: Package },
  { label: "Size Guide", href: "/size-guide", icon: ArrowRight },
  { label: "Returns & Exchanges", href: "/returns", icon: ArrowRight },
  { label: "FAQ", href: "/faq", icon: ArrowRight },
] as const;

const contactSchema = {
  "@context": "https://schema.org",
  "@type": "ContactPage",
  name: "Contact MUKRA",
  description:
    "Contact the MUKRA team for sizing, delivery and order support. WhatsApp, phone and email, every day from 10:00 AM to 10:00 PM Bangladesh time.",
  mainEntity: {
    "@type": "Organization",
    name: SITE.kidsBrand,
    url: "https://mukrashop.com",
    email: LEGAL_CONTACT.email,
    telephone: "+8801707302038",
  },
};

export default function ContactPage() {
  return (
    <>
      <JsonLd data={contactSchema} id="contact-page-schema" />
      <main className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        {/* Hero header */}
        <section aria-labelledby="contact-title" className="text-center">
          <Reveal distance={16}>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              Get in touch
            </p>
          </Reveal>
          <Reveal delay={0.08} distance={16}>
            <h1
              id="contact-title"
              className="theme-heading mt-5 text-4xl font-bold tracking-tight text-foreground sm:text-5xl"
            >
              We are here to help.
            </h1>
            <span
              aria-hidden
              className="mt-5 block h-px w-24 bg-gradient-to-r from-primary via-primary/50 to-transparent mx-auto"
            />
          </Reveal>
          <Reveal delay={0.16} distance={16}>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Questions about sizing, delivery, or an order? Reach our team
              directly. We reply within one working day, and usually much sooner.
            </p>
          </Reveal>
          <Reveal delay={0.2} distance={16}>
            <span className="mt-6 inline-flex items-center gap-2 rounded-full border border-glass-border bg-glass px-4 py-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase backdrop-blur-md">
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-primary shadow-[0_0_10px_2px_rgba(212,175,55,0.6)]"
              />
              {HOURS_TEXT}
            </span>
          </Reveal>
        </section>

        {/* Direct contact grid */}
        <Reveal delay={0.12} distance={16} className="mt-12">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {CONTACT_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <a
                  key={card.label}
                  href={card.href}
                  target={card.href.startsWith("http") ? "_blank" : undefined}
                  rel={
                    card.href.startsWith("http") ? "noreferrer noopener" : undefined
                  }
                  className="glass-soft group flex h-full flex-col gap-3 rounded-3xl p-6 transition-all duration-500 ease-[var(--ease-luxe)] hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_28px_60px_-26px_rgba(0,0,0,0.95),0_0_34px_-14px_rgba(212,175,55,0.35)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="inline-flex size-11 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary transition-transform duration-500 ease-[var(--ease-luxe)] group-hover:scale-110">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="text-sm font-semibold tracking-tight text-foreground break-words">
                    {card.label}
                  </span>
                  <span className="text-base font-bold tracking-tight text-primary break-words">
                    {card.value}
                  </span>
                  <span className="mt-auto text-xs leading-relaxed text-muted-foreground">
                    {card.subtitle}
                  </span>
                </a>
              );
            })}
          </div>
        </Reveal>

        {/* Send us a message */}
        <Reveal delay={0.12} distance={16} className="mt-14">
          <div className="glass-soft rounded-3xl p-6 sm:p-8">
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div className="flex flex-col gap-1.5">
                <h2 className="theme-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  Send us a message
                </h2>
                <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                  Prefer to write it out? Drop your question here and we will
                  reply by email within one working day.
                </p>
              </div>
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                <Send className="size-5" aria-hidden />
              </span>
            </div>
            <div className="mt-6">
              <ContactForm />
            </div>
          </div>
        </Reveal>

        {/* Before you reach out strip */}
        <Reveal delay={0.12} distance={16} className="mt-14">
          <div>
            <h2 className="theme-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Before you reach out
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
              A quick check can often answer your question faster than a message.
            </p>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {QUICK_LINKS.map((link) => {
              const Icon = link.icon;
              return (
                <Link
                  key={link.label}
                  href={link.href}
                  className="glass-soft group flex items-center gap-3 rounded-3xl p-5 transition-all duration-500 ease-[var(--ease-luxe)] hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_28px_60px_-26px_rgba(0,0,0,0.95),0_0_34px_-14px_rgba(212,175,55,0.3)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary transition-transform duration-500 ease-[var(--ease-luxe)] group-hover:scale-110">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="text-sm font-semibold tracking-tight text-foreground">
                    {link.label}
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="ml-auto size-4 shrink-0 text-primary transition-transform duration-300 group-hover:translate-x-1"
                  />
                </Link>
              );
            })}
          </div>
        </Reveal>

        {/* Security & trust note */}
        <Reveal delay={0.12} distance={16} className="mt-12">
          <div className="glass-soft flex items-start gap-4 rounded-3xl p-6 sm:p-7">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <p className="text-sm leading-relaxed text-muted-foreground">
              For your safety, please include your order number when asking about
              an order. <span className="font-semibold text-foreground">Never send your password or payment PIN.</span>
            </p>
          </div>
        </Reveal>

        {/* Reassurance close */}
        <Reveal delay={0.12} distance={16} className="mt-10 text-center">
          <p className="text-sm text-muted-foreground">
            3-day / 72-hour easy returns · Fast nationwide delivery across all
            64 districts · Standard delivery charges apply at checkout
          </p>
        </Reveal>
      </main>
    </>
  );
}
