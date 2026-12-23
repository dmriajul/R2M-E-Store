"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn, t } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";

interface SectionHeadingProps {
  /** `t()` key for the small uppercase line above the title. */
  eyebrowKey: string;
  /** `t()` key for the heading itself. */
  titleKey: string;
  /** Optional `t()` key for the supporting paragraph. */
  descriptionKey?: string;
  /** Right-hand slot on desktop — e.g. a "View all" link. */
  action?: React.ReactNode;
  /** Optional "View all" destination; rendered translated when both given. */
  actionHref?: string;
  /** `t()` key for the "View all" link label. */
  actionLabelKey?: string;
  /** Heading level. Sections sit under the page `<h1>`, so `h2` is the default. */
  as?: "h2" | "h3";
  /** Anchor id, when the section doubles as an in-page scroll target. */
  id?: string;
}

/**
 * Shared heading block for the home page product sections.
 *
 * Client component on purpose — it reads the language store so the copy
 * follows the EN ⇄ BN toggle. It is deliberately *only* the heading: the
 * server components that own the data fetching render around it, so product
 * data never crosses into this component's props.
 */
export function SectionHeading({
  eyebrowKey,
  titleKey,
  descriptionKey,
  action,
  actionHref,
  actionLabelKey,
  as: Heading = "h2",
  id,
}: SectionHeadingProps) {
  const language = useLanguageStore((state) => state.language);
  const hasLink = Boolean(actionHref && actionLabelKey);

  return (
    <header
      className={cn(
        "flex flex-wrap items-end justify-between",
        /* With a "View all" link: stacked and compact on phones, one row with
           the link sitting on the dashed rule from `sm` up. */
        hasLink ? "gap-x-8 gap-y-4 sm:flex-nowrap" : "gap-6",
      )}
    >
      <div>
        <p className="text-xs font-semibold tracking-[0.3em] text-primary uppercase">
          {t(eyebrowKey, language)}
        </p>
        <Heading
          id={id}
          className="theme-heading mt-3 text-4xl tracking-tight sm:text-5xl"
        >
          {t(titleKey, language)}
        </Heading>
        <span
          aria-hidden
          className="mt-5 block w-24 border-t border-dashed border-primary/60"
        />
      </div>

      {(descriptionKey || action || actionHref) && (
        <div
          className={cn(
            "flex flex-col items-start sm:items-end",
            hasLink ? "gap-1 sm:-mb-3.5 sm:text-right" : "gap-4",
          )}
        >
          {descriptionKey && (
            <p className="w-full max-w-sm text-sm leading-relaxed text-muted-foreground sm:w-auto">
              {t(descriptionKey, language)}
            </p>
          )}
          {action}
          {actionHref && actionLabelKey && (
            <Link
              href={actionHref}
              className="inline-flex min-h-11 items-center gap-2 rounded-full text-sm font-semibold text-primary transition-colors duration-300 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t(actionLabelKey, language)}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
