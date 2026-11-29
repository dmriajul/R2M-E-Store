import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { NewsletterSection } from "@/components/sections/NewsletterSection";
import { PageTransition } from "@/components/providers/PageTransition";
import { BackToTop } from "@/components/ui/BackToTop";
import { ThemeStyles } from "@/components/theme/ThemeStyles";

/**
 * The storefront shell renders the admin-selected theme's CSS variables (via
 * `ThemeStyles`), so it must be rendered fresh on each request. A statically
 * generated layout would serve cached HTML and ignore theme changes made via
 * the Admin Theme console until the next redeploy — `force-dynamic` keeps the
 * applied theme live without a redeploy.
 */
export const dynamic = "force-dynamic";

/**
 * Storefront chrome. Everything shoppers browse — home, shop, product,
 * checkout — lives inside this group and gets the navbar + footer.
 *
 * ThemeStyles injects the admin-selected theme's CSS variables across every
 * customer-facing page here (see components/theme/ThemeStyles.tsx).
 */
export default function ShopGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <ThemeStyles>
      {/*
        The storefront canvas itself must be painted with the active theme's
        `--background`, not the `:root` default. `ThemeStyles` only injects the
        preset's CSS variables onto a `display:contents` wrapper *inside* <body>,
        so <body>'s own `bg-background` keeps resolving to the static `:root`
        value and the page canvas never changed when an admin switched presets
        (THM-001). Wrapping the chrome in a themed, full-bleed `bg-background`
        box — the same pattern the (auth) layout already uses — makes the active
        background apply to the complete storefront for every preset, with no
        flash (the variables are server-rendered inline) and no admin impact
        (admin lives outside this group and uses its own fixed chrome).
      */}
      <div className="flex min-h-dvh flex-col bg-background">
        <Navbar />
        <main id="main-content" className="relative z-10 flex-1">
          <PageTransition>{children}</PageTransition>
        </main>
        {/* The storefront's single newsletter capture — once, above the footer. */}
        <NewsletterSection />
        <Footer />
        <BackToTop />
      </div>
    </ThemeStyles>
  );
}
