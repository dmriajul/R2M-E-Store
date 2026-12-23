"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Eye, Heart, Plus } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import {
  BADGE_STYLES,
  COLOR_HEX,
  DEFAULT_SWATCH,
  GENDER_EMOJI,
} from "@/lib/site";
import { useCartStore } from "@/store/useCartStore";
import { useWishlistStore } from "@/store/useWishlistStore";
import { ProductArtwork } from "@/components/product/ProductArtwork";
import { QuickViewDialog } from "@/components/product/QuickViewDialog";
import { StarRating } from "@/components/product/StarRating";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Product } from "@/types";

export interface ProductCardProps {
  product: Product;
  /** `grid` = vertical tile, `list` = full-width row. */
  variant?: "grid" | "list";
  /** Above-the-fold card: let next/image preload it (never more than ~4). */
  priority?: boolean;
  className?: string;
}

/** Heart toggle, shared by both card variants and the detail page. */
export function WishlistButton({
  product,
  className,
}: {
  product: Product;
  className?: string;
}) {
  const isWishlisted = useWishlistStore((state) => state.ids.includes(product.id));
  const toggle = useWishlistStore((state) => state.toggle);

  return (
    <button
      type="button"
      onClick={() => toggle(product.id)}
      aria-pressed={isWishlisted}
      aria-label={
        isWishlisted
          ? `Remove ${product.name} from wishlist`
          : `Add ${product.name} to wishlist`
      }
      className={cn(
        /* Hover and press are pure CSS (transform + box-shadow, 300ms) and both
           are suppressed under `prefers-reduced-motion`. Press feedback is the
           only "pop" here — it is driven by the user's own click, never by
           mount or store rehydration. */
        "inline-flex size-9 items-center justify-center rounded-full border border-glass-border bg-background/35 backdrop-blur-md transition-[transform,box-shadow] duration-300 ease-[var(--ease-luxe)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-lg:min-w-11 max-lg:min-h-11",
        "motion-safe:hover:scale-110 motion-safe:active:scale-95 motion-reduce:transition-none",
        isWishlisted ? "text-rose" : "text-white/70 hover:text-rose",
        className,
      )}
    >
      <Heart
        className={cn("size-4", isWishlisted && "fill-rose")}
        aria-hidden
      />
    </button>
  );
}

export function AddToCartButton({
  product,
  size = "sm",
  className,
}: {
  product: Product;
  size?: "sm" | "lg";
  className?: string;
}) {
  const addItem = useCartStore((state) => state.addItem);
  const [added, setAdded] = useState(false);

  const handleAdd = () => {
    addItem(product, 1);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1600);
  };

  return (
    <Button
      type="button"
      onClick={handleAdd}
      disabled={!product.inStock}
      className={cn(
        "w-full rounded-full bg-primary font-semibold tracking-[0.14em] text-primary-foreground uppercase transition-all duration-500 ease-[var(--ease-luxe)]",
        "hover:shadow-[0_0_30px_-8px_rgba(212,175,55,0.95)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-safe:hover:scale-[1.02]",
        /* `min-w-0 shrink` lets the pill follow the card instead of its label,
           and the tighter tracking/padding/icon keep "Add to Cart" inside it in
           a 2-up phone grid. */
        size === "sm"
          ? "h-10 min-w-0 shrink gap-1.5 px-2 text-[11px] tracking-[0.04em] has-[>svg]:px-2 sm:gap-2 sm:px-3 sm:tracking-[0.12em] sm:has-[>svg]:px-3 [&_svg]:size-3.5 sm:[&_svg]:size-4"
          : "h-13 text-sm",
        className,
      )}
    >
      {added ? (
        <>
          <Check className="size-4" /> Added
        </>
      ) : product.inStock ? (
        <>
          <Plus className="size-4" /> Add to Cart
        </>
      ) : (
        "Out of stock"
      )}
    </Button>
  );
}

/** Small colour swatch row; the visible swatch inherits the product palette. */
function ColorDots({
  colors,
  max = 4,
  className,
}: {
  colors: string[];
  max?: number;
  className?: string;
}) {
  const shown = colors.slice(0, max);
  const extra = colors.length - shown.length;

  return (
    <span
      className={cn("flex min-h-4 items-center gap-1.5", className)}
      aria-label={`Colours: ${colors.join(", ")}`}
    >
      {shown.map((color) => (
        <span
          key={color}
          className="size-3.5 shrink-0 rounded-full border border-white/25 shadow-[0_1px_4px_rgba(0,0,0,0.6)]"
          style={{ backgroundColor: COLOR_HEX[color] ?? DEFAULT_SWATCH }}
          title={color}
        />
      ))}
      {extra > 0 && (
        <span className="text-[10px] leading-none text-muted-foreground">+{extra}</span>
      )}
    </span>
  );
}

/**
 * Catalogue tile. Renders as a vertical card or a full-width row.
 *
 * Deliberately **animation-free**: no mount entrance, no `layout`, no JS hover.
 * Cards used to animate themselves on mount, which meant below-the-fold tiles
 * played their entrance off-screen and the grid double-animated inside
 * <Reveal />. Scroll reveals now belong to the shared <Reveal /> wrapper
 * (`whileInView`, `once`, `amount: 0.2`), and hover is pure CSS — transform +
 * box-shadow only, gated behind `motion-safe:` so `prefers-reduced-motion`
 * users get nothing.
 */
export function ProductCard({
  product,
  variant = "grid",
  priority = false,
  className,
}: ProductCardProps) {
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const discount = product.originalPrice
    ? Math.round((1 - product.price / product.originalPrice) * 100)
    : null;
  const isList = variant === "list";

  /* The photo sits inside the card padding, so its corners follow the active
     preset's card radius, stepped down once to stay concentric. */
  const frameRadius = "rounded-[max(0px,calc(var(--radius-card)-0.5rem))]";

  /* Artwork box: shared by product photos and the branded missing-image fallback. */
  const artworkClass = cn(
    "transition-transform duration-700 ease-[var(--ease-luxe)] group-hover:scale-[1.06]",
    isList ? "h-full min-h-32 w-full" : "aspect-4/5 w-full",
    /* Sold-out pieces read as muted but stay visible, linkable and
       wishlist-able — only the "Add to cart" action is disabled. */
    !product.inStock && "opacity-55 saturate-[0.35]",
  );

  return (
    <>
      <article
        className={cn(
          /* Micro-interaction is pure CSS: transform + box-shadow over 300ms,
             with the lift suppressed under `prefers-reduced-motion`. The card
             surface (radius, border, shadow, padding) follows the active
             preset's card tokens via `.theme-card`; phones override only the
             padding, which is too generous for a ~155px wide tile. */
          "group theme-card relative flex overflow-hidden transition-[transform,box-shadow,border-color] duration-300 ease-[var(--ease-luxe)] hover:border-primary/40 hover:shadow-playful-hover focus-within:border-primary/40",
          "motion-safe:hover:-translate-y-1 motion-safe:hover:scale-[1.03] motion-reduce:transition-none",
          "max-sm:p-2.5",
          isList ? "flex-row gap-0" : "flex-col",
          className,
        )}
      >
        {/* ---------- Artwork ---------- */}
        <div className={cn("relative shrink-0", isList && "w-30 sm:w-44")}>
          <Link
            href={`/product/${product.slug}`}
            className={cn(
              /* Clips the hover zoom, so the photo never spills out of its frame. */
              "block overflow-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isList && "h-full",
              frameRadius,
            )}
            tabIndex={-1}
            aria-hidden
          >
            <ProductArtwork
              product={product}
              alt={product.colors[0] ? `${product.name} in ${product.colors[0]}` : product.name}
              size="card"
              className={artworkClass}
              priority={priority}
            />
          </Link>

          {product.badge && (
            <Badge
              className={cn(
                "absolute top-2 left-2 border px-1.5 text-[9px] font-bold tracking-normal uppercase sm:top-3 sm:left-3 sm:px-2 sm:text-[10px] sm:tracking-wider",
                BADGE_STYLES[product.badge],
              )}
            >
              {product.badge}
            </Badge>
          )}

          <WishlistButton
            product={product}
            /* Smaller disc on phones; the `before` ring keeps the tap target at 44px. */
            className="absolute top-2 right-2 size-8 before:absolute before:-inset-[7px] before:rounded-full before:content-[''] max-lg:min-h-0 max-lg:min-w-0 sm:top-3 sm:right-3 sm:size-9 sm:before:-inset-[5px] lg:before:hidden [&_svg]:size-3.5 sm:[&_svg]:size-4"
          />

          {discount !== null && (
            <span className="absolute bottom-2 left-2 rounded-full bg-accent px-2 py-1 text-[10px] leading-none font-bold text-accent-foreground sm:bottom-3 sm:left-3 sm:px-2.5 sm:py-1.5">
              −{discount}%
            </span>
          )}

          {/* Quick-view overlay (grid only — the list row has room for a button) */}
          {!isList && (
            <div
              className={cn(
                "pointer-events-none absolute inset-0 hidden items-center justify-center bg-background/35 opacity-0 backdrop-blur-[2px] transition-opacity duration-400 ease-[var(--ease-luxe)] group-hover:opacity-100 group-focus-within:opacity-100 lg:flex",
                frameRadius,
              )}
            >
              <button
                type="button"
                onClick={() => setQuickViewOpen(true)}
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-glass-border bg-background/60 px-4 py-2 text-[11px] font-semibold tracking-[0.16em] text-foreground uppercase backdrop-blur-md transition-transform duration-300 hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Eye className="size-3.5" />
                Quick view
              </button>
            </div>
          )}
        </div>

        {/* ---------- Details ----------
            The card already supplies the side padding; adding it again here is
            what used to squeeze the price and button out of narrow tiles. This
            is a size container so the meta row can react to the tile's own
            width, which does not track the viewport (4-up at 1024px is narrower
            than 3-up at 900px). */}
        <div
          className={cn(
            "@container flex min-w-0 flex-1 flex-col gap-2 sm:gap-2.5",
            isList ? "pl-3 sm:gap-3 sm:py-1 sm:pl-5" : "pt-3 sm:pt-4",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link
                href={`/product/${product.slug}`}
                className={cn(
                  "theme-card-title line-clamp-2 leading-snug [overflow-wrap:anywhere] text-foreground transition-colors duration-300 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-sm:text-[13px]",
                  /* Always reserve both lines (2 × 1.375) so the rows below line
                     up beside a neighbour with a longer name. */
                  !isList && "min-h-[2.75em]",
                )}
              >
                {product.name}
              </Link>
              {isList && (
                <p className="prose-kids mt-1 line-clamp-2 text-sm text-muted-foreground">
                  {product.tagline}
                </p>
              )}
            </div>
          </div>

          {/* Narrow tiles always give the swatches a line of their own, instead
              of wrapping only the cards with many colours, so every meta block in
              a row has the same height. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className="rounded-full bg-white/8 px-2 py-1 text-[11px] leading-none font-medium whitespace-nowrap text-muted-foreground sm:px-2.5 sm:py-1.5">
              Ages {product.ageRange.replace("Y", "")}
            </span>
            <span className="text-sm leading-none" title={product.gender}>
              <span aria-hidden>{GENDER_EMOJI[product.gender]}</span>
              <span className="sr-only">For {product.gender}</span>
            </span>
            <ColorDots colors={product.colors} className="@max-[15rem]:basis-full" />
          </div>

          <StarRating rating={product.rating} reviewCount={product.reviewCount} size="sm" />

          {/* Price and actions are bottom-anchored as one block, so prices and
              buttons line up across a grid row. `flex-wrap-reverse` sends an
              old price that does not fit *above* the current one: both stay
              fully readable and the current price keeps the shared baseline. */}
          <div className="mt-auto flex flex-col gap-2.5 sm:gap-3">
            <div className="flex flex-wrap-reverse items-baseline gap-x-1.5 sm:gap-x-2">
              <span className="theme-card-price leading-tight whitespace-nowrap text-primary max-sm:text-[15px]">
                {formatPrice(product.price, product.currency)}
              </span>
              {product.originalPrice && (
                <span className="text-[11px] leading-tight whitespace-nowrap text-muted-foreground line-through sm:text-xs">
                  {formatPrice(product.originalPrice, product.currency)}
                </span>
              )}
            </div>

            <div className={cn("flex gap-2", isList && "max-[359px]:flex-wrap sm:max-w-xs")}>
              <AddToCartButton product={product} />
              {isList && (
                <Button
                  asChild
                  variant="outline"
                  className="h-10 shrink-0 rounded-full border-glass-border bg-glass px-2.5 text-[11px] tracking-[0.04em] uppercase sm:px-4 sm:tracking-[0.12em] transition-colors duration-300 hover:border-rose/40 hover:text-rose"
                >
                  <Link href={`/product/${product.slug}`}>View</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </article>

      <QuickViewDialog
        product={product}
        open={quickViewOpen}
        onOpenChange={setQuickViewOpen}
      />
    </>
  );
}
