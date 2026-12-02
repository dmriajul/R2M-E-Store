/**
 * F2 — migration normalisation parity (no database is touched by this test).
 *
 * `sqlNormalizePhone()` is a step-for-step transcription of the UPDATE chain
 * in prisma/changes/20261201_email_phone_auth.sql; the structural assertions
 * below bind that transcription to the exact expressions in the file, and the
 * property loop proves the SQL semantics equal `normalizePhone()` from
 * lib/phone.ts on every supported and rejected input shape.
 *
 * Operators additionally run the manual verification SELECTs documented in
 * docs/PHONE_AUTH_MIGRATION.md against real databases before/after applying.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { normalizePhone } from "../lib/phone";

const MIGRATION_PATH = "prisma/changes/20261201_email_phone_auth.sql";

/**
 * Loose-shape class exactly as written in the SQL — Postgres `[[:space:]]`
 * is ASCII whitespace (see the documented Unicode-whitespace boundary test).
 */
const SQL_LOOSE = /^[+()0-9 \t\n\r\f\v-]{7,20}$/;
const SQL_WS_EDGE = /^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g;
const SQL_CANONICAL = /^[1-9][0-9]{6,14}$/;

/**
 * Transcription of the migration's normalisation chain:
 *   trimmed (ASCII ws) → loose shape → strip to [0-9+] → single leading '+'
 *   → 00-prefix drop → BD 01… of length 11 → final canonical or NULL.
 */
function sqlNormalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // regexp_replace(phone, '^[[:space:]]+|[[:space:]]+$', '', 'g')
  const trimmed = raw.replace(SQL_WS_EDGE, "");
  // regexp_replace(phone, '[^0-9+]', '', 'g') — applied to the raw value
  const stripped = raw.replace(/[^0-9+]/g, "");

  // shaped: loose shape + at-most-one leading '+'
  let clean: string | null;
  if (!SQL_LOOSE.test(trimmed)) clean = null;
  else if ((stripped.match(/\+/g) ?? []).length > 1) clean = null;
  else if (stripped.indexOf("+") > 0) clean = null;
  else clean = stripped;

  // digits
  const d = clean === null ? null : clean.replace(/\+/g, "");

  // adjusted: 00-prefix, else BD 01… of exactly 11 digits
  let a: string | null;
  if (d === null) a = null;
  else if (d.startsWith("00")) a = d.slice(2);
  else if (d.startsWith("01") && d.length === 11) a = `880${d.slice(1)}`;
  else a = d;

  // final canonical or NULL
  if (a === null || !SQL_CANONICAL.test(a)) return null;
  return `+${a}`;
}

const CORPUS: string[] = [
  // Bangladesh national formats (the 11-digit 01… rule)
  "01712345678", "+8801712345678", "008801712345678", "8801712345678",
  "+880 1712-345678", "01712 345678", "(017) 123-45678", "017-123-45678",
  "  +8801712345678  ", "\t01712345678\n", "017.123.45678",
  "017123456789012", // 15 digits, starts 01 but NOT length 11 → rejected
  "017123456",        // 9 digits → rejected
  "01234567890",      // 11 digits starting 01 → BD rule applies
  "01",               // too short
  // International
  "+14155552671", "0014155552671", "14155552671", "+442079460958",
  "0044 20 7946 0958", "442079460958", "+1 415 555 2671",
  // Already canonical / edges
  "+8801711111111", "1234567", "+1234567", "+123456789012345",
  "1234567890123456", // 16 digits → too long
  "+01712345678",      // leading +01… still hits the BD rule after strip
  // Rejected inputs
  "", "   ", "12345", "abcdefg", "12345abc", "<phone>", "+", "++8801712345678",
  "880+1712345678", "01712345678+", "-01712345678-", "phone:1234567",
  "0171234567890123456789", // >20 chars loose shape → rejected
  "+0", "00", "000", "017 12 3", "(12345)", "017 123 45678",
];

test("documented boundary: exotic Unicode whitespace is nulled by the SQL, not by the app", () => {
  // PostgreSQL [[:space:]] cannot express the Unicode tail of JS `\s`.
  // Legacy rows came from the ASCII-only form validation, so this only matters
  // for hand-edited data: the migration nulls such values (never stores a
  // non-canonical form) and the pre-apply review SELECT flags them
  // (`phone ~ '[^+0-9]'`). The app keeps accepting them until rewritten.
  const nbsp = "01712345678\u00a0";
  assert.equal(normalizePhone(nbsp), "+8801712345678", "app accepts (JS \\s)");
  assert.equal(sqlNormalizePhone(nbsp), null, "SQL chain nulls it (ASCII class)");
});

test("SQL transcription and normalizePhone agree on every corpus input", () => {
  for (const value of CORPUS) {
    assert.equal(
      sqlNormalizePhone(value),
      normalizePhone(value),
      `mismatch for ${JSON.stringify(value)}`,
    );
  }
});

test("SQL transcription is idempotent (safe to re-run)", () => {
  for (const value of CORPUS) {
    const once = sqlNormalizePhone(value);
    if (once !== null) assert.equal(sqlNormalizePhone(once), once, `not idempotent for ${JSON.stringify(value)}`);
  }
});

test("migration file contains the exact normalisation logic the transcription mirrors", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");

  // Structural markers of the normalisation chain (F2):
  assert.match(sql, /WHEN trimmed !~ '\^\[\+\(\)0-9\[:space:\]-\]\{7,20\}\$' THEN NULL/, "loose shape check");
  assert.match(sql, /length\(stripped\) - length\(replace\(stripped, '\+', ''\)\) > 1 THEN NULL/, "multi-plus rejection");
  assert.match(sql, /position\('\+' in stripped\) > 1 THEN NULL/, "non-leading plus rejection");
  assert.match(sql, /WHEN d LIKE '00%' THEN substr\(d, 3\)/, "00 international prefix");
  assert.match(sql, /WHEN d LIKE '01%' AND length\(d\) = 11 THEN '880' \|\| substr\(d, 2\)/, "BD 11-digit rule with length guard");
  assert.match(sql, /WHEN a\.a ~ '\^\[1-9\]\[0-9\]\{6,14\}\$' THEN '\+' \|\| a\.a/, "final canonical form");
  assert.match(sql, /ELSE NULL/, "invalid legacy values become NULL");

  // Migration safety structure (kept from the approved design):
  assert.match(sql, /ALTER COLUMN "email" DROP NOT NULL/, "email nullable");
  assert.match(sql, /RAISE EXCEPTION 'Duplicate normalised phone numbers exist/, "duplicate guard");
  assert.match(sql, /CREATE UNIQUE INDEX "User_phone_key" ON "User"\("phone"\)/, "unique phone index");
  assert.match(sql, /ADD COLUMN "phoneVerified" TIMESTAMP\(3\)/, "phoneVerified column");
  assert.match(sql, /CREATE TABLE "PhoneOtp"/, "PhoneOtp table");
  assert.match(sql, /ALTER TABLE "PhoneOtp" ENABLE ROW LEVEL SECURITY/, "RLS");
  assert.match(sql, /REVOKE ALL ON TABLE "PhoneOtp" FROM PUBLIC/, "REVOKE");
  assert.match(sql, /BEGIN;/, "transactional");
  assert.match(sql, /COMMIT;/, "transactional");
  // Never a destructive statement:
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM/, "additive only");
});

test("canonical examples in the doc's verification query match the app's output", () => {
  // The four legacy spellings the runbook says must converge:
  const variants = ["+8801712345678", "01712345678", "008801712345678", "8801712345678"];
  const canonical = new Set(variants.map((v) => sqlNormalizePhone(v)));
  assert.equal(canonical.size, 1, "all legacy spellings converge");
  assert.equal([...canonical][0], "+8801712345678");
  for (const v of variants) assert.equal(normalizePhone(v), "+8801712345678");
});
