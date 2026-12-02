/**
 * Phone-number normalisation and identifier classification — the single place
 * that decides whether a sign-in/registration value is an email or a phone,
 * and what the canonical stored form of a phone is.
 *
 * Canonical phone form: E.164-style `+<digits>` (Bangladesh local `01…`
 * numbers normalise to `+8801…`, `00…` international prefixes become `+`).
 * `User.phone` is `@unique` **on this normalised value**, so every write path
 * must go through `normalizePhone()` — never store the raw input.
 *
 * This module is intentionally dependency-free so client forms and server
 * routes share exactly the same rules.
 */

/** Loose shape test before normalisation: digits plus common separators. */
const PHONE_LOOSE_REGEX = /^[+()\-\s0-9]{7,20}$/;

/** Canonical stored form: `+` and 7–15 digits (E.164 maximum). */
const PHONE_CANONICAL_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * Normalises a phone number to canonical `+digits` form, or `null` when the
 * value can never be a phone number.
 *
 * - strips spaces, dashes, dots and parentheses
 * - `00…` international prefix → `+…`
 * - Bangladesh local `01XXXXXXXXX` (11 digits) → `+8801XXXXXXXXX`
 * - keeps an already-canonical `+8801…` unchanged
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !PHONE_LOOSE_REGEX.test(trimmed)) return null;

  let digits = trimmed.replace(/[^0-9+]/g, "");
  // More than one '+' or a '+' that is not leading can never be canonical.
  if (digits.indexOf("+") !== 0 || digits.indexOf("+", 1) !== -1) {
    if (digits.includes("+")) return null;
  }
  digits = digits.replace(/\+/g, "");

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("01") && digits.length === 11) {
    // Bangladesh national format: 01XXXXXXXXX → +8801XXXXXXXXX.
    digits = `880${digits.slice(1)}`;
  }

  const canonical = `+${digits}`;
  return PHONE_CANONICAL_REGEX.test(canonical) ? canonical : null;
}

/** True when the value normalises to a valid canonical phone number. */
export function isValidPhone(raw: unknown): boolean {
  return normalizePhone(raw) !== null;
}

export type IdentifierKind = "email" | "phone";

/**
 * Classifies a raw identifier: anything containing `@` is treated as an email
 * (format-checked separately), everything else must normalise as a phone.
 * Returns `null` when the value is neither.
 *
 * Phone numbers are matched first-class: `+8801…`, `017…` and `008801…` all
 * classify as phone, so login never needs to know which form the customer
 * typed.
 */
export function classifyIdentifier(raw: unknown): { kind: IdentifierKind; value: string } | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) {
    return { kind: "email", value: trimmed.toLowerCase() };
  }
  const phone = normalizePhone(trimmed);
  return phone ? { kind: "phone", value: phone } : null;
}
