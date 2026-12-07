-- ===========================================================================
-- SUPERSEDED — DO NOT APPLY. Kept unchanged below for history only.
-- Account-level phone authentication was removed; see
-- prisma/changes/20261207_remove_phone_auth.sql. Applying this file would
-- re-create phone auth objects AND drop "User"."email" NOT NULL, which the
-- current app (email + password + Google only) does not support. The files
-- it references (lib/phone.ts, tests/migration-phone-normalization.test.ts)
-- no longer exist.
-- ===========================================================================
--
-- Additive change for an EXISTING MUKRA database. Apply with the deployment's
-- reviewed SQL workflow (never `prisma db push`), BEFORE deploying the app
-- build that ships the matching Prisma client. Requires your approval — this
-- file has NOT been executed anywhere by the agent.
--
-- Enables email-OR-phone registration/login:
--   1. `User.email` becomes nullable so a phone-only account can exist.
--   2. Existing `User.phone` values are normalised, then made unique so one
--      number can never back two accounts (race-safe via the unique index).
--   3. `User.phoneVerified` records a successful OTP check (NULL = unverified;
--      registration never sets it).
--   4. `PhoneOtp` stores phone-OTP challenges (SHA-256 digests only).
--
-- Order matters: normalise phones BEFORE creating the unique index, or the
-- index creation fails on duplicate raw formats of the same number.

BEGIN;

-- 1. Phone-only accounts: email optional. Existing rows keep their email.
ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL;

-- 2. Normalise legacy phone numbers to the EXACT canonical form written by
--    `lib/phone.ts` `normalizePhone()` — this chain mirrors it step for step
--    (locked by tests/migration-phone-normalization.test.ts):
--      a. loose shape ^[+()\s0-9-]{7,20}$ on the trimmed value (rejects
--         letters/symbols the app would never accept),
--      b. strip everything except digits and '+',
--      c. at most one '+', and only in leading position,
--      d. leading "00" international prefix → drop it,
--         else Bangladesh national "01…" of EXACTLY 11 digits → "880…" +
--         rest (the trunk 0 is dropped; any other length is NOT a BD number),
--      e. "+<digits>" must match ^\+[1-9][0-9]{6,14}$ — anything else is set
--         to NULL, never stored in a non-canonical form the app could not
--         look up. (Legacy whitespace is ASCII-only, matching the old form
--         validation; exotic Unicode spaces, if any, are nulled — see the
--         review SELECT below and resolve manually if it returns rows.)
--
--    Review BEFORE applying (the UPDATE is idempotent):
--      SELECT "id", "phone" FROM "User" WHERE "phone" IS NOT NULL
--        AND ("phone" ~ '[^+0-9]' OR "phone" LIKE '00%' OR "phone" LIKE '0%');
--    After applying, this MUST return zero rows (non-canonical leftovers):
--      SELECT "id", "phone" FROM "User"
--        WHERE "phone" IS NOT NULL AND "phone" !~ '^\+[1-9][0-9]{6,14}$';
WITH normalised AS (
  SELECT
    "id",
    regexp_replace("phone", '^[[:space:]]+|[[:space:]]+$', '', 'g') AS trimmed,
    regexp_replace("phone", '[^0-9+]', '', 'g') AS stripped
  FROM "User"
  WHERE "phone" IS NOT NULL
),
shaped AS (
  SELECT
    "id",
    CASE
      WHEN trimmed !~ '^[+()0-9[:space:]-]{7,20}$' THEN NULL
      WHEN length(stripped) - length(replace(stripped, '+', '')) > 1 THEN NULL
      WHEN position('+' in stripped) > 1 THEN NULL
      ELSE stripped
    END AS clean
  FROM normalised
),
digits AS (
  SELECT
    "id",
    CASE WHEN clean IS NULL THEN NULL ELSE replace(clean, '+', '') END AS d
  FROM shaped
),
adjusted AS (
  SELECT
    "id",
    CASE
      WHEN d IS NULL THEN NULL
      WHEN d LIKE '00%' THEN substr(d, 3)
      WHEN d LIKE '01%' AND length(d) = 11 THEN '880' || substr(d, 2)
      ELSE d
    END AS a
  FROM digits
)
UPDATE "User" AS u
SET "phone" = CASE
  WHEN a.a ~ '^[1-9][0-9]{6,14}$' THEN '+' || a.a
  ELSE NULL
END
FROM adjusted a
WHERE u."id" = a."id";

-- 2b. Fail loudly instead of silently keeping duplicates if legacy data has
--     two rows holding the same number in different formats. Resolve manually
--     (keep the oldest account), then re-run.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "User" WHERE "phone" IS NOT NULL
    GROUP BY "phone" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate normalised phone numbers exist — resolve them before applying this migration';
  END IF;
END $$;

-- 2c. One account per normalised phone (NULL stays allowed, and Postgres
--     unique indexes ignore NULLs, so email-only accounts are unaffected).
--     Not partial: like `User.email`, a soft-deleted row keeps its number
--     reserved until it is purged.
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- 3. OTP verification state. NULL = never verified via OTP.
ALTER TABLE "User" ADD COLUMN "phoneVerified" TIMESTAMP(3);

-- 4. Phone-OTP challenges — digests and throttles only, never the code.
CREATE TABLE "PhoneOtp" (
  "id" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resendCount" INTEGER NOT NULL DEFAULT 0,
  "resendWindowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PhoneOtp_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PhoneOtp_phone_key" ON "PhoneOtp"("phone");
CREATE INDEX "PhoneOtp_expiresAt_idx" ON "PhoneOtp"("expiresAt");

-- No public policies: OTP rows must only be reachable by the trusted server
-- DB role. Do NOT disable existing RLS; ensure the app's DB role can access
-- the new table (same rule as VerificationToken/GoogleIdentity).
ALTER TABLE "PhoneOtp" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PhoneOtp" FROM PUBLIC;

COMMIT;
