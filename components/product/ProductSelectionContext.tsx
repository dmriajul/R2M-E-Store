"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Shared colour selection for the product detail page.
 *
 * The buy box (`ProductActions`) and the media column (`ProductGallery`) are
 * sibling subtrees inside the page grid, so the selected colour lives here —
 * both read it, the buy box writes it, and the gallery derives the images it
 * shows from it. That keeps the swatch and the displayed photo in sync by
 * construction instead of letting two components hold independent copies.
 *
 * The provider remounts per product (`key={product.id}` on the page), so a
 * colour picked on one product can never leak into the next one.
 */
interface ProductSelectionValue {
  /** Currently selected colour name (empty only if the product has none). */
  color: string;
  setColor: (color: string) => void;
}

const ProductSelectionContext = createContext<ProductSelectionValue | null>(null);

export function ProductSelectionProvider({
  colors,
  children,
}: {
  /** The product's colour list — selection starts on the first entry. */
  colors: readonly string[];
  children?: ReactNode;
}) {
  const [color, setColor] = useState(colors[0] ?? "");
  const value = useMemo(() => ({ color, setColor }), [color]);
  return (
    <ProductSelectionContext.Provider value={value}>
      {children}
    </ProductSelectionContext.Provider>
  );
}

/** Selected colour of the nearest `ProductSelectionProvider`. */
export function useProductSelection(): ProductSelectionValue {
  const selection = useContext(ProductSelectionContext);
  if (!selection) {
    throw new Error(
      "useProductSelection must be used within a <ProductSelectionProvider>",
    );
  }
  return selection;
}
