/**
 * Phase 1 regression tests for THM-001 (storefront canvas follows the active
 * theme) and THM-004 (Theme Preview background matches the live storefront).
 *
 * These are pure data-layer assertions: the storefront applies the active theme
 * by rendering `bg-background` (which resolves to `var(--background)`), and the
 * Theme Preview applies the same `bg-background`/inline `--background`. Both draw
 * from the same source of truth — `resolveActiveThemeVars` (live, via
 * ThemeStyles) and `themeToCssVars` (preview) — so asserting parity at the CSS
 * variable level proves the rendered canvas will match. No database required.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DEFAULT_THEME_PRESETS,
  THEME_PRESET_IDS,
  getDefaultDesignConfig,
  getDefaultThemePreset,
  resolveActiveThemeVars,
  themeToCssVars,
  type ThemeColors,
  type ThemePresetId,
  type ThemeSettings,
} from "../lib/theme-settings";

/** The static `:root` default that <body> used to fall back to (metallic navy). */
const ROOT_DEFAULT_BACKGROUND = "#050816";

/** Build a normalized ThemeSettings with the given preset active. */
function settingsFor(
  id: ThemePresetId,
  overrides?: Partial<ThemeColors>,
): ThemeSettings {
  const presets: Record<string, { colors: ThemeColors; design: unknown }> = {};
  for (const preset of DEFAULT_THEME_PRESETS) {
    presets[preset.id] = {
      colors: { ...preset.colors },
      design: preset.design,
    };
  }
  if (overrides) {
    presets[id] = {
      colors: { ...getDefaultThemePreset(id), ...overrides },
      design: getDefaultDesignConfig(id),
    };
  }
  return { activeTheme: id, presets };
}

test("every preset maps its colors.background to --background", () => {
  for (const preset of DEFAULT_THEME_PRESETS) {
    const vars = resolveActiveThemeVars(settingsFor(preset.id));
    assert.equal(
      vars["--background"],
      preset.colors.background,
      `preset ${preset.id} should expose its own background`,
    );
  }
});

test("customized background propagates to --background", () => {
  const custom = "#123456";
  const vars = resolveActiveThemeVars(
    settingsFor("snowy-yet-warm", { background: custom }),
  );
  assert.equal(vars["--background"], custom.toUpperCase());
});

test("light presets no longer fall back to the dark :root background", () => {
  const lightIds: ThemePresetId[] = [
    "snowy-yet-warm",
    "rose-red-and-blueberry",
    "striking-citrus",
  ];
  for (const id of lightIds) {
    const vars = resolveActiveThemeVars(settingsFor(id));
    assert.notEqual(
      vars["--background"],
      ROOT_DEFAULT_BACKGROUND,
      `light preset ${id} must not resolve to the dark root default`,
    );
  }
});

test("live (resolveActiveThemeVars) and preview (themeToCssVars) share --background", () => {
  for (const preset of DEFAULT_THEME_PRESETS) {
    const live = resolveActiveThemeVars(settingsFor(preset.id));
    const preview = themeToCssVars(preset.colors, preset.design);
    assert.equal(
      preview["--background"],
      live["--background"],
      `background parity for ${preset.id}`,
    );
  }
});

test("live and preview produce identical palette + key design tokens for every preset", () => {
  const keys = [
    "--background",
    "--surface",
    "--primary",
    "--foreground",
    "--secondary",
    "--accent",
    "--muted-foreground",
    "--border",
    "--button-bg",
    "--button-foreground",
    "--header-bg",
    "--button-radius",
    "--card-radius",
    "--footer-bg",
  ] as const;
  for (const preset of DEFAULT_THEME_PRESETS) {
    const live = resolveActiveThemeVars(settingsFor(preset.id));
    const preview = themeToCssVars(preset.colors, preset.design);
    for (const key of keys) {
      assert.equal(
        preview[key],
        live[key],
        `token ${key} must match between preview and live for ${preset.id}`,
      );
    }
  }
});

test("(shop) layout paints the canvas with the themed bg-background", () => {
  const source = readFileSync(
    new URL("../app/(shop)/layout.tsx", import.meta.url),
    "utf8",
  );
  // The wrapper that owns the storefront canvas must carry bg-background and live
  // inside the ThemeStyles variable scope (guards against a silent revert of the
  // THM-001 fix).
  assert.ok(
    source.includes("bg-background"),
    "(shop)/layout.tsx must apply bg-background to the storefront canvas",
  );
  assert.ok(
    source.includes("<ThemeStyles>") && source.includes("</ThemeStyles>"),
    "(shop)/layout.tsx must keep its content within the ThemeStyles scope",
  );
});

test("all four presets are present and distinct (sanity)", () => {
  assert.equal(THEME_PRESET_IDS.length, 4);
  const ids = new Set(THEME_PRESET_IDS);
  assert.equal(ids.size, 4);
});
