"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Languages, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";
import type { LegalContent, LegalLang } from "@/lib/legal-content";

/** Anchor ids for the table of contents and section targets (language-agnostic). */
const ANCHORS = [
  "overview",
  "collect",
  "use",
  "sharing",
  "cookies",
  "rights",
  "contact",
] as const;

/** Copy that only exists in the page chrome (not part of the legal documents). */
const CHROME: Readonly<
  Record<LegalLang, { back: string; print: string; toggle: string; updated: string }>
> = {
  en: {
    back: "Back to Home",
    print: "Print",
    toggle: "Language",
    updated: "Last updated",
  },
  bn: {
    back: "হোমে ফিরে যান",
    print: "প্রিন্ট",
    toggle: "ভাষা",
    updated: "সর্বশেষ হালনাগাদ",
  },
};

interface PrivacyDocumentProps {
  content: LegalContent;
  /** English page label, shown as the small gold eyebrow. */
  title: string;
  /** Localised "last updated" stamps (date only; the label is added here). */
  lastUpdated: Record<LegalLang, string>;
}

/**
 * Renders a single link. Internal paths use Next.js `Link` for client-side
 * navigation; external URLs (http/https) open safely in a new tab. mailto and
 * tel links use a plain anchor.
 */
function DocLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const isExternal = /^https?:\/\//i.test(href);
  if (isExternal) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  }
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

const EXTERNAL_LINK_CLASS =
  "text-primary underline decoration-primary/40 underline-offset-2 decoration-2 transition-colors duration-300 hover:decoration-primary";
const INTERNAL_LINK_CLASS =
  "text-primary underline decoration-primary/40 underline-offset-2 decoration-2 transition-colors duration-300 hover:decoration-primary";

/**
 * Standard, always-visible Privacy Policy document.
 *
 * Unlike the accordion-based LegalPage shell, every section renders fully on
 * page load so customers, search engines and ad reviewers can read or search
 * the whole policy immediately. Desktop shows a sticky table of contents
 * beside the document; mobile shows a compact TOC at the top.
 */
export function PrivacyDocument({ content, title, lastUpdated }: PrivacyDocumentProps) {
  const lang = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);
  const doc = content[lang];
  const copy = CHROME[lang];
  const [active, setActive] = useState<string>(ANCHORS[0]);

  // Track the section currently in view so the TOC highlights it. Ids are
  // language-agnostic, so the observer stays valid across toggles.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) => b.intersectionRatio - a.intersectionRatio,
          );
        if (visible[0]) {
          const id = visible[0].target.getAttribute("id");
          if (id) setActive(id);
        }
      },
      { rootMargin: "-20% 0px -70% 0px", threshold: [0, 0.25, 0.5, 1] },
    );
    for (const anchor of ANCHORS) {
      const el = document.getElementById(anchor);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 print:py-0">
      {/* ---------- Toolbar ---------- */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-glass-border bg-glass px-4 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase transition-all duration-300 ease-[var(--ease-luxe)] hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          {copy.back}
        </Link>

        <div className="flex items-center gap-2">
          {/* ---------- Language toggle ---------- */}
          <div
            role="group"
            aria-label={copy.toggle}
            className="inline-flex items-center gap-1 rounded-full border border-glass-border bg-glass p-1 backdrop-blur-md"
          >
            <Languages aria-hidden className="mx-1 size-3.5 text-muted-foreground" />
            {(
              [
                { value: "en", label: "EN" },
                { value: "bn", label: "বাং" },
              ] as const
            ).map((option) => {
              const activeLang = lang === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setLanguage(option.value)}
                  aria-pressed={activeLang}
                  lang={option.value}
                  className={cn(
                    "min-h-9 min-w-11 rounded-full px-3 text-xs font-bold tracking-wide transition-all duration-300 ease-[var(--ease-luxe)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    activeLang
                      ? "bg-primary text-primary-foreground shadow-[0_0_20px_-8px_rgba(212,175,55,0.9)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold tracking-[0.14em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)] hover:shadow-[0_0_34px_-10px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-safe:hover:scale-[1.02]"
          >
            <Printer aria-hidden className="size-3.5" />
            {copy.print}
          </button>
        </div>
      </div>

      {/* ---------- Heading ---------- */}
      <header className="mt-8">
        <p className="text-[11px] font-semibold tracking-[0.28em] text-primary uppercase print:text-neutral-600">
          {title}
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-gradient-gold sm:text-4xl print:bg-none! print:text-neutral-900!">
          {doc.title}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base print:text-neutral-700">
          {doc.subtitle}
        </p>
      </header>

      {/* ---------- Body: TOC + document ---------- */}
      <div className="mt-10 flex flex-col gap-10 lg:flex-row lg:gap-12">
        {/* Table of contents */}
        <aside className="print:hidden">
          {/* Compact TOC for mobile (top of page) */}
          <nav
            aria-label="Table of contents"
            className="flex flex-wrap gap-2 lg:hidden"
          >
            {doc.sections.map((section, index) => {
              const anchor = ANCHORS[index] ?? section.id;
              const isActive = active === anchor;
              return (
                <Link
                  key={section.id}
                  href={`#${anchor}`}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors duration-300",
                    isActive
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-glass-border bg-glass text-muted-foreground hover:text-foreground",
                  )}
                >
                  {section.title}
                </Link>
              );
            })}
          </nav>

          {/* Sticky TOC for desktop */}
          <nav
            aria-label="Table of contents"
            className="hidden lg:sticky lg:top-24 lg:block lg:w-56 lg:shrink-0"
          >
            <p className="text-[11px] font-semibold tracking-[0.2em] text-muted-foreground uppercase">
              Contents
            </p>
            <ul className="mt-4 flex flex-col gap-1">
              {doc.sections.map((section, index) => {
                const anchor = ANCHORS[index] ?? section.id;
                const isActive = active === anchor;
                return (
                  <li key={section.id}>
                    <Link
                      href={`#${anchor}`}
                      aria-current={isActive ? "true" : undefined}
                      className={cn(
                        "block border-l-2 py-1 pl-3 text-sm transition-colors duration-300",
                        isActive
                          ? "border-primary font-semibold text-primary"
                          : "border-transparent text-muted-foreground hover:border-primary/40 hover:text-foreground",
                      )}
                    >
                      {section.title}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>

        {/* Main document */}
        <div className="min-w-0 flex-1 space-y-10">
          {doc.sections.map((section, index) => {
            const anchor = ANCHORS[index] ?? section.id;
            return (
              <section
                key={section.id}
                id={anchor}
                className="scroll-mt-28 print:break-inside-avoid"
              >
                <h2 className="border-t border-primary/30 pt-5 text-lg font-bold tracking-tight text-foreground sm:text-xl print:border-neutral-300 print:text-neutral-900">
                  {section.title}
                </h2>
                <div className="mt-4 flex flex-col gap-3">
                  {section.paragraphs.map((paragraph, pIndex) => (
                    <p
                      key={`${section.id}-${pIndex}`}
                      className="text-sm leading-relaxed text-muted-foreground sm:text-[15px] print:text-neutral-800"
                    >
                      {paragraph}
                    </p>
                  ))}
                  {section.links && section.links.length > 0 && (
                    <ul className="mt-2 flex flex-col gap-2">
                      {section.links.map((link) => (
                        <li
                          key={`${section.id}-${link.href}`}
                          className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px] print:text-neutral-800"
                        >
                          <span
                            aria-hidden
                            className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60"
                          />
                          <DocLink
                            href={link.href}
                            className={INTERNAL_LINK_CLASS}
                          >
                            {link.label}
                          </DocLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* ---------- Official external privacy links ---------- */}
      {doc.externalLinks && doc.externalLinks.length > 0 && (
        <section className="mt-12 print:break-inside-avoid">
          <h2 className="border-t border-primary/30 pt-5 text-lg font-bold tracking-tight text-foreground sm:text-xl print:border-neutral-300 print:text-neutral-900">
            Official Privacy Links
          </h2>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-[15px] print:text-neutral-800">
            These services help run MUKRA. Each one publishes its own privacy
            policy. External links open in a new tab.
          </p>
          <ul className="mt-4 flex flex-col gap-2">
            {doc.externalLinks.map((link) => (
              <li
                key={link.href}
                className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px] print:text-neutral-800"
              >
                <span
                  aria-hidden
                  className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60"
                />
                <DocLink href={link.href} className={EXTERNAL_LINK_CLASS}>
                  {link.label}
                </DocLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ---------- Footer ---------- */}
      <footer className="mt-12 flex flex-col gap-2 border-t border-glass-border pt-6 print:border-neutral-300">
        <p className="text-xs text-muted-foreground print:text-neutral-700">
          {doc.footerNote}
        </p>
        <p className="text-xs text-muted-foreground/80 print:text-neutral-600">
          <span className="font-semibold">{copy.updated}:</span>{" "}
          {lastUpdated[lang]}
        </p>
      </footer>
    </div>
  );
}
