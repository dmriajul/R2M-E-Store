"use client";

import { Gem, RotateCcw, ShieldCheck, Truck, type LucideIcon } from "lucide-react";
import { SectionHeading } from "@/components/sections/SectionHeading";
import { Reveal } from "@/components/sections/Reveal";
import { t } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";

/** Stagger between the four benefit cards: ~70ms, per the animation rules. */
const CARD_STAGGER_S = 0.07;

interface Feature {
  icon: LucideIcon;
  titleKey: string;
  bodyKey: string;
}

/** The Mukra Standard — static brand promises. No data, always rendered. */
const FEATURES: readonly Feature[] = [
  {
    icon: Truck,
    titleKey: "features.freeShipping",
    bodyKey: "features.freeShippingBody",
  },
  {
    icon: RotateCcw,
    titleKey: "features.easyReturns",
    bodyKey: "features.easyReturnsBody",
  },
  {
    icon: ShieldCheck,
    titleKey: "features.secureCheckout",
    bodyKey: "features.secureCheckoutBody",
  },
  {
    icon: Gem,
    titleKey: "features.premiumQuality",
    bodyKey: "features.premiumQualityBody",
  },
] as const;

/**
 * The Mukra Standard: four benefit cards (fast nationwide delivery, easy
 * returns, secure checkout and premium quality). Layout is 1-up on phones,
 * 2-up on tablets and 4-up from `lg`.
 */
export function FeaturesSection() {
  const language = useLanguageStore((state) => state.language);

  return (
    <section id="features" aria-labelledby="features-title" className="relative py-16 lg:py-20">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <SectionHeading
            id="features-title"
            eyebrowKey="sections.featuresEyebrow"
            titleKey="sections.features"
            descriptionKey="sections.featuresDescription"
          />
        </Reveal>

        {/* ---------- Benefit cards ---------- */}
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <Reveal
                key={feature.titleKey}
                delay={index * CARD_STAGGER_S}
                className="h-full"
              >
                <div className="glass-soft group relative h-full overflow-hidden rounded-3xl p-6 transition-all duration-500 ease-[var(--ease-luxe)] hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_28px_60px_-26px_rgba(0,0,0,0.95),0_0_34px_-14px_rgba(212,175,55,0.35)] sm:p-7">
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -top-20 -right-16 size-44 rounded-full bg-primary/8 blur-3xl transition-opacity duration-500 group-hover:opacity-160"
                  />
                  <span className="relative inline-flex size-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary transition-transform duration-500 ease-[var(--ease-luxe)] group-hover:scale-110">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="relative mt-5 text-base font-semibold tracking-tight text-foreground">
                    {t(feature.titleKey, language)}
                  </h3>
                  <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">
                    {t(feature.bodyKey, language)}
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
  );
}
