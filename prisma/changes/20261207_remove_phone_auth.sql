-- Remove ACCOUNT-LEVEL phone authentication from an EXISTING MUKRA database.
--
-- STATUS: PREPARED FOR REVIEW ONLY. This script has NOT been executed against
-- any database by the agent. Apply only with the deployment's reviewed SQL
-- workflow (never `prisma db push` / `prisma migrate deploy`), on staging
-- first, and only with explicit approval.
--
-- Scope — account phone auth ONLY:
--   1. DROP TABLE "PhoneOtp"                  (IF EXISTS — absent in Production)
--   2. DROP the "User"."phone" unique index   (IF EXISTS)
--   3. DROP COLUMN "User"."phoneVerified"     (IF EXISTS — absent in Production)
--   4. DROP COLUMN "User"."phone"             (IF EXISTS)
--   5. Keep "User"."email" NOT NULL           (guarded — see step 0)
--
-- Explicitly OUT of scope (never touched here):
--   * "Address"."phone" and "Order"."shippingPhone" — delivery contact data.
--     Making them optional is a separate file:
--     prisma/changes/20261207_optional_delivery_phone.sql
--   * "GoogleIdentity" — Google sign-in identities.
--   * Any other table, column, policy or grant.
--
-- Idempotent: every statement is IF EXISTS / a guarded no-op, so re-running
-- is safe. Transactional: any failure (lock timeout, an unexpected dependent
-- object, phone-only accounts) rolls the whole script back. No CASCADE is
-- used — if a view/policy unexpectedly depends on "User"."phone", the DROP
-- fails loudly instead of silently removing that object.
--
-- Supersedes prisma/changes/20261201_email_phone_auth.sql (never fully
-- applied in Production: "User"."phoneVerified" and "PhoneOtp" are missing
-- there, and "User"."email" is still NOT NULL).
--
-- Recommended order: deploy the app build that no longer reads User.phone /
-- User.phoneVerified FIRST (this alone fixes the P2022 "column does not exist"
-- error on Credentials sign-in), THEN apply this script. Applying it before
-- that deploy would break the previous build, which still selects User.phone.
--
-- Column-level GRANTs on "User"."phone" (supabase/migrations/003) are stored
-- on the column and are removed with it; 003 has been updated so a replay no
-- longer references the column.
--
-- Read-only preflight (run BEFORE applying; inspect the results):
--   -- a) Which of the objects exist?
--   SELECT column_name, is_nullable FROM information_schema.columns
--    WHERE table_schema = current_schema() AND table_name = 'User'
--      AND column_name IN ('email', 'phone', 'phoneVerified');
--   SELECT to_regclass('"PhoneOtp"') AS phone_otp_table,
--          to_regclass('"User_phone_key"') AS user_phone_index;
--   -- b) Accounts without an email (MUST be 0 — they could not sign in after
--   --    phone auth is removed; the guard below aborts if any exist):
--   SELECT count(*) AS accounts_without_email FROM "User" WHERE "email" IS NULL;
--   -- c) Objects that depend on "User"."phone" (expect none):
--   SELECT DISTINCT c.relname AS dependent_object
--     FROM pg_depend d
--     JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
--     JOIN pg_rewrite r ON r.oid = d.objid
--     JOIN pg_class c ON c.oid = r.ev_class
--    WHERE d.refobjid = '"User"'::regclass AND a.attname = 'phone';
--
-- Post-apply verification (read-only):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema = current_schema() AND table_name = 'User'
--      AND column_name IN ('phone', 'phoneVerified');       -- expect 0 rows
--   SELECT to_regclass('"PhoneOtp"');                      -- expect NULL
--   SELECT is_nullable FROM information_schema.columns
--    WHERE table_schema = current_schema() AND table_name = 'User'
--      AND column_name = 'email';                           -- expect 'NO'
--
-- Rollback: this removes data (stored User.phone values). Take a backup /
-- snapshot first if those values must be retained, e.g.:
--   CREATE TABLE "User_phone_backup_20261207" AS
--     SELECT "id", "phone" FROM "User" WHERE "phone" IS NOT NULL;

BEGIN;

-- Fail fast instead of queueing behind long transactions on "User".
SET LOCAL lock_timeout = '5s';

-- 0. Guard: email is the only identifier from now on. Production already has
--    "User"."email" NOT NULL; if this database ever ran the 20261201 change
--    (email nullable), restore NOT NULL — but refuse, and roll back, if any
--    phone-only account exists, so no account silently loses its only way in.
DO $$
DECLARE
  email_nullable text;
  missing_email bigint;
BEGIN
  SELECT is_nullable INTO email_nullable
    FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'User' AND column_name = 'email';

  IF email_nullable IS NULL THEN
    RAISE EXCEPTION 'Column "User"."email" not found in schema % — check search_path', current_schema();
  END IF;

  IF email_nullable = 'YES' THEN
    SELECT count(*) INTO missing_email FROM "User" WHERE "email" IS NULL;
    IF missing_email > 0 THEN
      RAISE EXCEPTION '% account(s) have no email (phone-only). Resolve them manually before removing phone auth.', missing_email;
    END IF;
    ALTER TABLE "User" ALTER COLUMN "email" SET NOT NULL;
  END IF;
END
$$;

-- 1. Phone-OTP challenges (table never created in Production — no-op there).
DROP TABLE IF EXISTS "PhoneOtp";

-- 2. The unique index on "User"."phone". Prisma creates it as an index; the
--    constraint form is covered too in case it was added by hand.
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_phone_key";
DROP INDEX IF EXISTS "User_phone_key";

-- 3. Phone verification timestamp (absent in Production — no-op there).
ALTER TABLE "User" DROP COLUMN IF EXISTS "phoneVerified";

-- 4. The account-level phone number itself.
ALTER TABLE "User" DROP COLUMN IF EXISTS "phone";

COMMIT;
