/**
 * Product detail media: image clarity regression + colour → image switching.
 *
 * Issue 1 guard — `OptimizedImage`'s permanent placeholder
 * (`absolute inset-0 bg-gray-900/80`) must paint *behind* the photo. In CSS
 * painting order, positioned elements paint above in-flow content, so a
 * non-`fill` `<img>` needs `position: relative` or the dark placeholder covers
 * every detail-page photo (the regression that muted product images).
 *
 * Issue 2 coverage — the gallery derives its images from the shared selected
 * colour (`imagesForColor`), with the full gallery as the safe fallback when
 * no photo names the colour, and the swatch/main image never drift apart.
 */
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { test } from "node:test";
import React from "react";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { imagesForColor } from "../lib/images";
import { OptimizedImage } from "../components/ui/OptimizedImage";
import { ProductGallery } from "../components/product/ProductGallery";
import { ProductActions } from "../components/product/ProductActions";
import { ProductSelectionProvider } from "../components/product/ProductSelectionContext";
import type { Product } from "../types";

/* -------------------------------------------------------------------------- */
/*  imagesForColor — read-only colour ↔ image mapping                          */
/* -------------------------------------------------------------------------- */

const GALLERY = [
  "https://res.cloudinary.com/demo/image/upload/v1/mukra/products/blue-hoodie-front.jpg",
  "https://res.cloudinary.com/demo/image/upload/v1/mukra/products/red-hoodie-front.jpg",
  "https://res.cloudinary.com/demo/image/upload/v1/mukra/products/neutral-detail.jpg",
];

test("imagesForColor returns only the photos whose URL names the colour", () => {
  const blue = imagesForColor(GALLERY, "Blue", ["Blue", "Red", "Neutral"]);
  assert.deepEqual(blue, [GALLERY[0]]);

  const red = imagesForColor(GALLERY, "Red", ["Blue", "Red", "Neutral"]);
  assert.deepEqual(red, [GALLERY[1]]);
});

test("imagesForColor falls back to the full gallery when no photo names the colour", () => {
  const colors = ["Blue", "Red"];
  const plain = ["/images/products/a.jpg", "/images/products/b.jpg"];
  assert.deepEqual(imagesForColor(plain, "Blue", colors), plain);
  assert.deepEqual(imagesForColor(plain, "Red", colors), plain);
});

test("imagesForColor never filters a single-colour product", () => {
  assert.deepEqual(imagesForColor(GALLERY, "Blue", ["Blue"]), GALLERY);
});

test("imagesForColor matches case-insensitively and by whole tokens only", () => {
  const images = ["/uploads/products/BLUE-Hoodie.jpg", "/uploads/products/thread-kit.jpg"];
  assert.deepEqual(imagesForColor(images, "blue", ["Blue", "Red"]), [images[0]]);
  // "Red" must not match inside "thread".
  assert.deepEqual(imagesForColor(images, "Red", ["Blue", "Red"]), images);
});

test("imagesForColor matches multi-word colours only when every word appears", () => {
  const navyBlue = "/uploads/products/navy-blue-jumper.jpg";
  const navyOnly = "/uploads/products/navy-scarf.jpg";
  const images = [navyBlue, navyOnly];
  assert.deepEqual(
    imagesForColor(images, "Navy Blue", ["Navy Blue", "Red"]),
    [navyBlue],
  );
});

test("imagesForColor ignores query strings and percent-encoding", () => {
  const encoded = "https://cdn.example.com/products/red%20dress.jpg?width=400";
  assert.deepEqual(
    imagesForColor([encoded], "Red", ["Red", "Blue"]),
    [encoded],
  );
});

test("imagesForColor returns an empty list for an empty gallery", () => {
  assert.deepEqual(imagesForColor([], "Blue", ["Blue", "Red"]), []);
});

/* -------------------------------------------------------------------------- */
/*  Issue 1 regression guard — placeholder must paint behind the photo          */
/* -------------------------------------------------------------------------- */

test("non-fill images get position: relative so the dark placeholder cannot cover them", () => {
  const html = renderToStaticMarkup(
    React.createElement(OptimizedImage, {
      src: "/images/products/hoodie.jpg",
      alt: "hoodie",
      preset: "detail",
    }),
  );
  const imgTag = html.match(/<img[^>]*>/)?.[0] ?? "";
  assert.ok(imgTag.length > 0, "renders an <img>");
  assert.match(imgTag, /\brelative\b/, "non-fill <img> is positioned above the placeholder");
  // Placeholder stays in the DOM (loading backdrop), behind the photo.
  assert.match(html, /bg-gray-900\/80/);
});

test("fill images keep their absolute positioning (no stacking change)", () => {
  const html = renderToStaticMarkup(
    React.createElement(OptimizedImage, {
      src: "/images/products/hoodie.jpg",
      alt: "hoodie",
      fill: true,
    }),
  );
  const imgTag = html.match(/<img[^>]*>/)?.[0] ?? "";
  assert.match(imgTag, /absolute/, "fill <img> stays absolutely positioned");
  assert.doesNotMatch(imgTag, /class="[^"]*\brelative\b/, "fill <img> is not re-positioned");
});

/* -------------------------------------------------------------------------- */
/*  Colour selection ↔ gallery sync (jsdom interaction)                        */
/* -------------------------------------------------------------------------- */

const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
Object.defineProperty(globalThis, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
for (const key of ["HTMLElement", "Element", "Node", "MouseEvent", "getComputedStyle"] as const) {
  Object.defineProperty(globalThis, key, {
    value: (dom.window as unknown as Record<string, unknown>)[key],
    configurable: true,
  });
}
Object.defineProperty(globalThis, "requestAnimationFrame", {
  value: (callback: FrameRequestCallback) => setTimeout(callback, 0),
  configurable: true,
});
Object.defineProperty(globalThis, "cancelAnimationFrame", {
  value: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
  configurable: true,
});
(dom.window.Element.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture =
  () => {};
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function productFixture(images: string[], colors: string[]): Product {
  return {
    id: "p-colour",
    slug: "p-colour",
    name: "Colour Switch Hoodie",
    tagline: "Fixture",
    description: "Fixture product for colour/image switching coverage.",
    price: 1000,
    currency: "BDT",
    images,
    category: "Sweatshirts & Hoodies",
    ageRange: "3-5Y",
    gender: "Unisex",
    colors,
    sizes: ["4Y", "5"],
    material: "Cotton",
    tags: [],
    rating: 5,
    reviewCount: 0,
    stock: 20,
    variants: colors.flatMap((color) =>
      ["4Y", "5"].map((size) => ({ color, size, stock: 7 })),
    ),
    inStock: true,
    featured: false,
    status: "active",
    createdAt: new Date().toISOString(),
  };
}

interface Harness {
  root: Root;
  container: HTMLElement;
  html: () => string;
  mainSrc: () => string;
  clickSwatch: (color: string) => Promise<void>;
  unmount: () => Promise<void>;
}

async function renderProduct(product: Product): Promise<Harness> {
  const container = document.getElementById("root") as HTMLElement;
  container.innerHTML = "";
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(
        ProductSelectionProvider,
        { colors: product.colors, key: product.id },
        React.createElement(ProductGallery, { product }),
        React.createElement(ProductActions, { product }),
      ),
    );
  });

  const html = () => container.innerHTML;
  const mainSrc = () => {
    const image = container.querySelector("img");
    assert.ok(image, "gallery renders a main image");
    return image.getAttribute("src") ?? "";
  };
  const clickSwatch = async (color: string) => {
    const swatch = container.querySelector(`button[aria-label="Colour ${color}"]`);
    assert.ok(swatch, `swatch for ${color} exists`);
    await act(async () => {
      swatch.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  };

  return {
    root,
    container,
    html,
    mainSrc,
    clickSwatch,
    unmount: async () => {
      await act(async () => root.unmount());
    },
  };
}

test("selecting a colour switches the main gallery image to that colour's photo", async () => {
  const product = productFixture(
    [
      "/images/products/blue-hoodie-front.jpg",
      "/images/products/red-hoodie-front.jpg",
      "/images/products/neutral-detail.jpg",
    ],
    ["Blue", "Red"],
  );
  const harness = await renderProduct(product);

  assert.match(harness.mainSrc(), /blue-hoodie-front/);
  assert.ok(!harness.html().includes("red-hoodie-front"), "red photo hidden while Blue selected");

  await harness.clickSwatch("Red");
  assert.match(harness.mainSrc(), /red-hoodie-front/);
  assert.ok(!harness.html().includes("blue-hoodie-front"), "blue photo hidden while Red selected");

  await harness.clickSwatch("Blue");
  assert.match(harness.mainSrc(), /blue-hoodie-front/);

  // Repeated switching stays stable and in sync.
  await harness.clickSwatch("Red");
  await harness.clickSwatch("Blue");
  await harness.clickSwatch("Red");
  assert.match(harness.mainSrc(), /red-hoodie-front/);

  await harness.unmount();
});

test("colour switching with no colour-named photos keeps the full gallery as fallback", async () => {
  const product = productFixture(
    ["/images/products/one.jpg", "/images/products/two.jpg"],
    ["Blue", "Red"],
  );
  const harness = await renderProduct(product);

  // Both photos remain in the gallery for every colour.
  assert.ok(harness.html().includes("one.jpg"));
  assert.ok(harness.html().includes("two.jpg"));

  await harness.clickSwatch("Red");
  assert.ok(harness.html().includes("one.jpg"), "fallback keeps photo 1");
  assert.ok(harness.html().includes("two.jpg"), "fallback keeps photo 2");
  assert.match(harness.mainSrc(), /one\.jpg/, "gallery restarts at the cover image");

  await harness.clickSwatch("Blue");
  assert.ok(harness.html().includes("two.jpg"), "fallback gallery intact after switching back");

  await harness.unmount();
});

test("thumbnail selection resets to the colour's first image when the colour changes", async () => {
  const product = productFixture(
    [
      "/images/products/blue-front.jpg",
      "/images/products/blue-back.jpg",
      "/images/products/red-front.jpg",
    ],
    ["Blue", "Red"],
  );
  const harness = await renderProduct(product);

  // Two blue photos → thumbnails render. Pick the second one.
  const thumbs = [...harness.container.querySelectorAll('button[aria-label^="View image"]')];
  assert.equal(thumbs.length, 2, "only the selected colour's photos are offered");
  await act(async () => {
    thumbs[1]!.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.match(harness.mainSrc(), /blue-back/);

  // Switch colour: gallery restarts on that colour's first photo (index 0).
  await harness.clickSwatch("Red");
  assert.match(harness.mainSrc(), /red-front/);
  assert.ok(!harness.html().includes("blue-back"), "previous colour's gallery is gone");

  // Switch back: index 0 again, not the stale blue-back selection.
  await harness.clickSwatch("Blue");
  assert.match(harness.mainSrc(), /blue-front/);

  await harness.unmount();
});
