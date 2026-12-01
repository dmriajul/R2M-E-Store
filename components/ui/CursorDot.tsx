"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Desktop-only gold cursor companion — outer ring + center dot.
 *
 * A pointer-following ring with a center dot that:
 *  - **swells** over anything clickable (the "hover" state),
 *  - **shrinks** while the mouse button is held (the "click" state),
 *  - optionally shows a small **label** for elements that opt in via
 *    `data-cursor-text="View"` (only those elements, nothing else).
 *
 * Performance & safety rules it obeys:
 *
 * - **Never on touch** — only mounts when `(pointer: fine)` matches, so phones
 *   and tablets pay nothing (not even a listener). It is *not* gated on a
 *   viewport width breakpoint, so a fine-pointer device (desktop, laptop, or a
 *   desktop window narrowed below 768px) always gets it; visibility instead
 *   follows pointer capability, not window width. The native system cursor is
 *   never hidden (`cursor: none` is never applied), so it stays as a fallback.
 * - **No React re-renders on move** — the pointer position, the scale and the
 *   click/hover flags live in refs and are written straight to the elements'
 *   `transform` inside one `requestAnimationFrame` loop that parks itself when
 *   the pointer is settled, the tab is hidden, or the pointer leaves the window.
 * - **Respects the user** — disabled entirely under `prefers-reduced-motion`.
 * - **Cheap hit-testing** — a single delegated `pointerover` listener runs
 *   `closest()` against one selector instead of wiring up hundreds of cards, and
 *   reads `data-cursor-text` off the hovered element directly (no React state).
 * - **Purely decorative** — `aria-hidden`, `pointer-events-none`, so it is
 *   invisible to screen readers and never swallows a click or a text selection.
 */
const INTERACTIVE_SELECTOR = [
  "a",
  "button",
  "[role='button']",
  "input",
  "select",
  "textarea",
  "summary",
  "[data-cursor='hover']",
].join(",");

/** Spring-ish easing constants — high damping keeps it from feeling laggy. */
const POSITION_EASE = 0.5;
const SCALE_EASE = 0.22;

/** Hover swell (ring grows over interactive / labelled elements). */
const HOVER_SCALE = 1.7;
/** Press shrink (ring contracts while the button is held). */
const CLICK_SCALE = 0.78;

export function CursorDot() {
  const [enabled, setEnabled] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  const target = useRef({ x: 0, y: 0, scale: 1 });
  const current = useRef({ x: 0, y: 0, scale: 1 });
  const hovering = useRef(false);
  const clicking = useRef(false);
  const visible = useRef(false);
  const frame = useRef<number | null>(null);
  const lastText = useRef<string | null>(null);

  /* ---------- Capability check (client-only, after paint) ---------- */
  useEffect(() => {
    const finePointer = window.matchMedia("(pointer: fine)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const sync = () => setEnabled(finePointer.matches && !reducedMotion.matches);
    sync();

    finePointer.addEventListener("change", sync);
    reducedMotion.addEventListener("change", sync);
    return () => {
      finePointer.removeEventListener("change", sync);
      reducedMotion.removeEventListener("change", sync);
    };
  }, []);

  /* ---------- The loop ---------- */
  useEffect(() => {
    const root = rootRef.current;
    const visual = visualRef.current;
    if (!enabled || !root || !visual) return;

    // Fresh pointer session: capability flips (device/viewport switches,
    // touch-laptop docking, reduced-motion toggles) re-run this effect and
    // remount the cursor. Without resetting, the refs would leak the previous
    // session's state into the new one — the cursor could re-appear at the old
    // hover/click scale, or with a stale `visible` flag never re-appear at all.
    visible.current = false;
    hovering.current = false;
    clicking.current = false;
    current.current = { x: 0, y: 0, scale: 1 };
    target.current = { x: 0, y: 0, scale: 1 };
    lastText.current = null;

    root.style.opacity = "0";

    const draw = () => {
      const r = rootRef.current;
      const v = visualRef.current;
      if (!r || !v) {
        frame.current = null;
        return;
      }

      const t = target.current;
      const c = current.current;

      c.x += (t.x - c.x) * POSITION_EASE;
      c.y += (t.y - c.y) * POSITION_EASE;
      c.scale += (t.scale - c.scale) * SCALE_EASE;

      // Position the (zero-size) origin; the ring/dot live inside and are
      // centered + scaled relative to it.
      r.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`;
      v.style.transform = `translate(-50%, -50%) scale(${c.scale.toFixed(
        3,
      )})`;

      // Keep animating only while the cursor still has ground to cover.
      const settled =
        Math.abs(t.x - c.x) < 0.1 &&
        Math.abs(t.y - c.y) < 0.1 &&
        Math.abs(t.scale - c.scale) < 0.002;

      if (settled) {
        frame.current = null;
        return;
      }
      frame.current = requestAnimationFrame(draw);
    };

    const kick = () => {
      if (frame.current === null) frame.current = requestAnimationFrame(draw);
    };

    const computeTargetScale = () => {
      const hover = hovering.current ? HOVER_SCALE : 1;
      const press = clicking.current ? CLICK_SCALE : 1;
      return hover * press;
    };

    const setHover = (next: boolean) => {
      if (hovering.current === next) return;
      hovering.current = next;
      target.current.scale = computeTargetScale();
      kick();
    };

    const setClick = (next: boolean) => {
      if (clicking.current === next) return;
      clicking.current = next;
      target.current.scale = computeTargetScale();
      kick();
    };

    const showLabel = (text: string | null) => {
      const el = labelRef.current;
      if (!el) return;
      const value = text ?? "";
      if (value === (lastText.current ?? "")) return;
      lastText.current = value || null;
      if (value) {
        el.textContent = value;
        el.style.opacity = "1";
      } else {
        el.textContent = "";
        el.style.opacity = "0";
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      target.current.x = event.clientX;
      target.current.y = event.clientY;

      if (!visible.current) {
        visible.current = true;
        // Anchor to the pointer on first sight so it never slides in from a
        // stale (0, 0) corner after a device / viewport change.
        current.current.x = event.clientX;
        current.current.y = event.clientY;
        root.style.opacity = "1";
      }
      kick();
    };

    const onPointerOver = (event: PointerEvent) => {
      const el = event.target;
      if (!(el instanceof Element)) {
        setHover(false);
        showLabel(null);
        return;
      }
      const interactive = el.closest(INTERACTIVE_SELECTOR) !== null;
      const labelled = el.closest("[data-cursor-text]");
      const labelText =
        labelled instanceof Element
          ? (labelled.getAttribute("data-cursor-text") ?? "").trim() || null
          : null;

      setHover(interactive || labelText !== null);
      showLabel(labelText);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      setClick(true);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      setClick(false);
    };

    // Pointer cancelled (e.g. a drag gesture aborted) — release the press so it
    // never gets stuck "down".
    const onPointerCancel = () => setClick(false);

    const hide = () => {
      visible.current = false;
      clicking.current = false;
      if (rootRef.current) rootRef.current.style.opacity = "0";
    };

    const onVisibility = () => {
      if (document.hidden) hide();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerover", onPointerOver, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", onVisibility);
    // Leaving the window: hide *and* drop any held "click" so the ring isn't
    // stuck shrunk when the pointer returns (the release may have happened
    // outside the window and never fired `pointerup`).
    document.addEventListener("pointerleave", hide);

    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerover", onPointerOver);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerleave", hide);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      ref={rootRef}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[90] h-0 w-0 opacity-0 will-change-transform"
      style={{ transition: "opacity 200ms ease-out" }}
    >
      {/* Ring + center dot. The whole group is centered + scaled on the origin. */}
      <div
        ref={visualRef}
        className="absolute left-0 top-0 will-change-transform"
        style={{ transform: "translate(-50%, -50%) scale(1)" }}
      >
        <div className="relative h-8 w-8 rounded-full border-2 border-primary bg-transparent" style={{ boxShadow: "0 0 16px -2px var(--gold-glow)" }}>
          <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
        </div>
      </div>

      {/* Optional hover label — only populated for [data-cursor-text] elements. */}
      <span
        ref={labelRef}
        className="pointer-events-none absolute left-5 top-0 -translate-y-1/2 whitespace-nowrap rounded-full bg-glass-strong px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-primary opacity-0 backdrop-blur-sm"
        style={{ transition: "opacity 150ms ease-out" }}
      />
    </div>
  );
}
