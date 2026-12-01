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

-- 2. Normalise legacy phone formats to the canonical `+<country><number>`
--    form the app writes from now on (spaces/dashes/parentheses removed,
--    leading 00 → +, Bangladesh local 01… → +8801…). Review the SELECT below
--    before running; the UPDATE is idempotent.
--    SELECT "id", "phone" FROM "User" WHERE "phone" IS NOT NULL
--      AND ("phone" ~ '[^+0-9]' OR "phone" LIKE '00%' OR "phone" LIKE '0%');
UPDATE "User" SET "phone" = NULLIF(
  CASE
    WHEN regexp_replace("phone", '[^0-9+]', '', 'g') LIKE '00%'
      THEN '+' || substr(regexp_replace("phone", '[^0-9+]', '', 'g'), 3)
    WHEN regexp_replace("phone", '[^0-9+]', '', 'g') LIKE '01%'
      THEN '+880' || substr(regexp_replace("phone", '[^0-9+]', '', 'g'), 2)
    ELSE regexp_replace("phone", '[^0-9+]', '', 'g')
  END, '')
WHERE "phone" IS NOT NULL;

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
