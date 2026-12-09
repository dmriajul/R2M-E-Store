/**
 * Footer text contrast & theme-driven hover guard.
 *
 * Regression net for the live review finding: footer links / copyright were
 * hard-wired to `text-muted-foreground` (bypassing the Theme Settings footer
 * `--footer-text` token) and hovered to `text-foreground` instead of the
 * theme's link-hover colour.
 *
 * The footer now:
 *   • sets one text colour on <footer>, derived from `--footer-text` blended
 *     30% toward `--foreground`, which links/tagline/copyright inherit;
 *   • hovers/focuses links to the theme's `--primary`;
 *   • keeps the `--ring` focus ring and adds a focus underline.
 *
 * Contrast is computed per built-in preset from the real preset tokens, using
 * the same sRGB `color-mix` maths the browser applies, and must meet WCAG 2.2
 * AA (4.5:1) for normal-size text.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { Footer } from "../components/layout/Footer";
import { DEFAULT_THEME_PRESETS, type ThemeColors } from "../lib/theme-settings";

const AA_NORMAL_TEXT = 4.5;
/** Footer body text blend: this share of --footer-text, rest --foreground. */
const FOOTER_TEXT_SHARE = 0.7;

/* ---------------------------------------------------------------- colour maths */

function rgb(hex: string): [number, number, number] {
  const v = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/** `color-mix(in srgb, a <share>, b)` — per-channel interpolation in sRGB. */
function mixSrgb(a: string, share: number, b: string): string {
  const A = rgb(a);
  const B = rgb(b);
  return (
    "#" +
    A.map((c, i) =>
      Math.round(c * share + B[i]! * (1 - share))
        .toString(16)
        .padStart(2, "0"),
    ).join("")
  );
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Resolve a preset's `footer.bg` expression to a HEX colour. Every built-in
 * preset uses `color-mix(in srgb, var(--token) N%, var(--token) | #hex)`.
 */
function resolveFooterBg(expr: string, colors: ThemeColors): string {
  const m = expr.match(
    /color-mix\(in srgb, var\(--(\w+)\) (\d+(?:\.\d+)?)%, (?:var\(--(\w+)\)|(#[0-9a-fA-F]{3,6}))\)/,
  );
  assert.ok(m, `unrecognised footer.bg expression: ${expr}`);
  const token = (name: string) => {
    const value = (colors as unknown as Record<string, string>)[name];
    assert.ok(value, `footer.bg references unknown colour token --${name}`);
    return value;
  };
  const expand = (h: string) =>
    h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
  const second = m[3] ? token(m[3]) : expand(m[4]!);
  return mixSrgb(token(m[1]!), Number(m[2]) / 100, second);
}

/** `--footer-text` is a CSS value; built-ins all point at a colour token. */
function resolveFooterText(expr: string, colors: ThemeColors): string {
  const m = expr.match(/^var\(--([\w-]+)\)$/);
  assert.ok(m, `unrecognised footer.textColor expression: ${expr}`);
  const map: Record<string, string> = {
    "muted-foreground": colors.mutedForeground,
    foreground: colors.foreground,
    primary: colors.primary,
  };
  const value = map[m[1]!];
  assert.ok(value, `footer.textColor references unmapped token --${m[1]}`);
  return value;
}

/* ---------------------------------------------------------------- rendering */

function renderFooter() {
  const html = renderToStaticMarkup(createElement(Footer));
  const { document } = new JSDOM(html).window;
  const footer = document.querySelector("footer");
  assert.ok(footer, "Footer renders a <footer> element");
  return { document, footer };
}

function classTokens(el: Element): Set<string> {
  return new Set((el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean));
}

/* ---------------------------------------------------------------- tests */

test("footer text colour is derived from the --footer-text theme token", () => {
  const { footer } = renderFooter();
  const classes = classTokens(footer);
  assert.ok(classes.has("theme-footer"), "keeps the themed footer surface");
  assert.ok(
    classes.has(
      "text-[color:color-mix(in_srgb,var(--footer-text)_70%,var(--foreground))]",
    ),
    "sets footer text from --footer-text blended toward --foreground",
  );
});

test("footer links, tagline and copyright inherit the footer text colour", () => {
  const { document, footer } = renderFooter();
  const offenders = [...footer.querySelectorAll("a, p, div")].filter(
    (el) =>
      // Social icon buttons are icon-only controls with their own existing
      // muted→primary treatment; everything textual must inherit.
      !el.matches("a[aria-label][target='_blank']") &&
      classTokens(el).has("text-muted-foreground"),
  );
  assert.deepEqual(
    offenders.map((el) => el.outerHTML.slice(0, 80)),
    [],
    "no footer text element hard-codes text-muted-foreground",
  );
  assert.ok(
    document.body.textContent?.includes(
      "© 2026 MUKRA SHOP. All rights reserved by Riajul Khandokar",
    ),
  );
});

test("footer uses one clean top divider without the extra hairline", () => {
  const { footer } = renderFooter();
  assert.ok(classTokens(footer).has("border-t"));
  assert.ok(classTokens(footer.querySelector(".theme-container")!).has("pt-px"));
  assert.equal(footer.querySelector(".theme-footer-hairline"), null);
});

test("footer social links use the retained Facebook, Instagram and LinkedIn profiles", () => {
  const { footer } = renderFooter();
  const socialList = footer.querySelector("ul.mt-6");
  assert.ok(socialList);
  assert.ok(classTokens(socialList).has("flex"));
  assert.ok(classTokens(socialList).has("gap-2"));
  const footerGrid = footer.querySelector(".grid-cols-2");
  assert.ok(footerGrid);
  assert.ok(classTokens(footerGrid).has("grid-cols-2"));
  assert.ok(classTokens(footerGrid).has("lg:grid-cols-4"));
  const socials = [...socialList.querySelectorAll("a")];
  assert.deepEqual(
    socials.map((link) => [link.getAttribute("aria-label"), link.getAttribute("href")]),
    [
      ["Facebook", "https://www.facebook.com/MUKRASHOP"],
      ["Instagram", "https://www.instagram.com/mukra_shop/"],
      ["LinkedIn", "https://linkedin.com"],
    ],
  );
  for (const link of socials) {
    assert.equal(link.getAttribute("target"), "_blank");
    assert.equal(link.getAttribute("rel"), "noopener noreferrer");
    assert.ok(classTokens(link).has("size-9"));
    const icon = link.querySelector("svg");
    assert.ok(icon);
    assert.ok(classTokens(icon).has("size-4"));
    assert.equal(link.querySelectorAll("svg").length, 1);
  }
});

test("footer links hover/focus to the theme --primary with a visible focus cue", () => {
  const { footer } = renderFooter();
  const links = [...footer.querySelectorAll("ul.flex-col a")];
  assert.ok(links.length > 0, "footer renders its link columns");
  for (const link of links) {
    const c = classTokens(link);
    const label = link.textContent;
    assert.ok(c.has("hover:text-primary"), `${label}: hover uses --primary`);
    assert.ok(!c.has("hover:text-foreground"), `${label}: no foreground hover`);
    assert.ok(c.has("focus-visible:text-primary"), `${label}: focus colour`);
    assert.ok(c.has("focus-visible:ring-2"), `${label}: keeps focus ring`);
    assert.ok(c.has("focus-visible:ring-ring"), `${label}: ring uses --ring`);
    assert.ok(
      c.has("focus-visible:underline"),
      `${label}: focus is not communicated by colour alone`,
    );
    assert.ok(c.has("transition-colors"), `${label}: smooth colour transition`);
    // No hard-coded colour literals on footer links.
    for (const token of c) {
      assert.ok(
        !/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(token),
        `${label}: no hard-coded colour in "${token}"`,
      );
    }
  }
});

for (const preset of DEFAULT_THEME_PRESETS) {
  test(`footer text & hover meet WCAG AA on ${preset.label}`, () => {
    const { colors, design } = preset;
    const bg = resolveFooterBg(design.footer.bg, colors);
    const footerText = resolveFooterText(design.footer.textColor, colors);
    const normal = mixSrgb(footerText, FOOTER_TEXT_SHARE, colors.foreground);

    const normalRatio = contrast(normal, bg);
    const hoverRatio = contrast(colors.primary, bg);

    assert.ok(
      normalRatio >= AA_NORMAL_TEXT,
      `${preset.id}: footer text ${normal} on ${bg} = ${normalRatio.toFixed(2)}:1`,
    );
    assert.ok(
      hoverRatio >= AA_NORMAL_TEXT,
      `${preset.id}: footer hover ${colors.primary} on ${bg} = ${hoverRatio.toFixed(2)}:1`,
    );
    // The blend must never reduce readability versus the raw token.
    assert.ok(
      normalRatio >= contrast(footerText, bg),
      `${preset.id}: blended footer text is at least as readable as the raw token`,
    );
  });
}
