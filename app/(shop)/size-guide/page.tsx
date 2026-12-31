import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Ruler, MessageCircle } from "lucide-react";
import { Reveal } from "@/components/sections/Reveal";
import { JsonLd } from "@/components/seo/JsonLd";
import { SITE } from "@/lib/site";
import { SizeGuideExplorer } from "@/components/SizeGuideExplorer";

export const metadata: Metadata = {
  title: { absolute: "Size Guide | MUKRA" },
  description:
    "MUKRA kids size guide. Interactive measurement diagrams and standard size charts for polo, shirt, sleeveless and pants for ages 0 to 14. Switch between inches and cm.",
  keywords: [
    "kids size guide",
    "kids clothing measurements",
    "child chest waist measurements",
    "bangladesh kids sizing",
    "mukra size chart",
  ],
  openGraph: {
    title: "Size Guide | MUKRA",
    description:
      "Interactive measurement diagrams and standard size charts for ages 0 to 14. Switch between inches and cm.",
    type: "website",
    url: `${SITE.url}/size-guide`,
    siteName: SITE.kidsBrand,
  },
};

const PRIMARY_CTA =
  "group inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-full bg-primary px-6 py-3 text-sm font-semibold tracking-[0.16em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_40px_-8px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-safe:hover:scale-[1.02]";
const SECONDARY_CTA =
  "group inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-full border border-glass-border bg-glass px-6 py-3 text-sm font-semibold tracking-[0.16em] text-foreground uppercase backdrop-blur-md transition-all duration-500 ease-[var(--ease-luxe)] hover:border-primary/60 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "How do I find the right size for my child?",
      acceptedAnswer: {
        "@type": "Answer",
        text:
          "Choose the garment tab that matches the item, then measure your child's chest, length, waist or hip as shown in the diagram. Compare the measurements with the size chart below the diagram.",
      },
    },
    {
      "@type": "Question",
      name: "Can I switch the size chart between inches and cm?",
      acceptedAnswer: {
        "@type": "Answer",
        text:
          "Yes. Use the cm or in toggle on each size chart to switch all values between centimetres and inches instantly.",
      },
    },
    {
      "@type": "Question",
      name: "Are age ranges a perfect fit?",
      acceptedAnswer: {
        "@type": "Answer",
        text:
          "Age ranges are a guide, not a guaranteed fit. Children grow at different rates, so measuring your child and comparing with the chart gives the best result.",
      },
    },
  ],
};

export default function SizeGuidePage() {
  return (
    <>
      <JsonLd data={faqSchema} id="size-guide-faq" />
      <main className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        {/* Hero */}
        <section aria-labelledby="size-guide-title" className="text-center">
          <Reveal distance={16}>
            <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
              Size Guide
            </p>
          </Reveal>
          <Reveal delay={0.08} distance={16}>
            <h1
              id="size-guide-title"
              className="theme-heading mt-5 text-4xl font-bold tracking-tight text-foreground sm:text-5xl"
            >
              Find the right fit, every time.
            </h1>
            <span
              aria-hidden
              className="mt-5 block h-px w-24 bg-gradient-to-r from-primary via-primary/50 to-transparent mx-auto"
            />
          </Reveal>
          <Reveal delay={0.16} distance={16}>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Pick a garment tab to see a clear measurement diagram and a standard
              size chart for ages 0 to 14. Switch the chart between centimetres and
              inches with one tap.
            </p>
          </Reveal>
        </section>

        {/* Interactive explorer */}
        <Reveal delay={0.12} distance={16} className="mt-14">
          <SizeGuideExplorer />
        </Reveal>

        {/* Reassurance + help CTA */}
        <Reveal delay={0.12} distance={16} className="mt-14">
          <div className="glass-soft rounded-3xl p-6 sm:p-8">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div className="flex items-start gap-3">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <Ruler className="size-5" aria-hidden />
                </span>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Age ranges are a guide, not a guaranteed fit. Children grow at
                  different rates, so measuring your child and comparing with the
                  chart above gives the most accurate result.
                </p>
              </div>
              <div className="shrink-0 flex flex-wrap sm:flex-nowrap items-center gap-3">
                <a
                  href="https://wa.me/8801954447017"
                  target="_blank"
                  rel="noreferrer noopener"
                  className={PRIMARY_CTA}
                >
                  <MessageCircle className="size-4 shrink-0" aria-hidden />
                  Ask for sizing help
                </a>
                <Link href="/contact" className={SECONDARY_CTA}>
                  Contact us
                  <ArrowRight aria-hidden className="size-4 shrink-0 transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </main>
    </>
  );
}
