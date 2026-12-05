-- Additive change for an EXISTING MUKRA database (ISSUE-01).
-- Apply with the deployment's reviewed SQL workflow (never `prisma db push`)
-- BEFORE deploying the app build that ships the matching Prisma client.
-- Do NOT execute against Production without staging verification and approval.
--
-- Adds manual wallet payment evidence fields to "Order" while reusing the
-- existing "Order"."paymentRef" column for the payment screenshot URL:
--   1. "paymentTransactionId" (TEXT, nullable) — normalized uppercase TrxID.
--   2. "paymentSenderNumber"  (TEXT, nullable) — normalized customer wallet number.
--   3. Check constraints rejecting blank or un-normalized non-null values.
--   4. Unique index "Order_paymentTransactionId_key" rejecting duplicate
--      non-null TrxIDs while allowing unlimited NULL values (COD & legacy rows).
--
-- Read-only preflight queries (run BEFORE applying):
--   -- a) Existing order breakdown & screenshot URL presence:
--   SELECT "paymentMethod", "paymentStatus", count(*) AS total_orders,
--          count("paymentRef") AS with_payment_ref
--   FROM "Order"
--   GROUP BY "paymentMethod", "paymentStatus"
--   ORDER BY "paymentMethod", "paymentStatus";
--
--   -- b) Check whether any legacy "paymentRef" holds a non-URL value:
--   SELECT "id", "orderNumber", "paymentMethod", "paymentRef"
--   FROM "Order"
--   WHERE "paymentRef" IS NOT NULL
--     AND "paymentRef" !~ '^(/uploads/|https?://)';
--
--   -- c) If re-running on an environment that already has "paymentTransactionId":
--   SELECT upper(btrim("paymentTransactionId")) AS normalized_trx_id, count(*)
--   FROM "Order"
--   WHERE "paymentTransactionId" IS NOT NULL
--   GROUP BY upper(btrim("paymentTransactionId"))
--   HAVING count(*) > 1;
--
-- Rollback (ONLY after rolling back the application code first; dropping the
-- columns discards any wallet TrxIDs/sender numbers recorded after migration):
--   BEGIN;
--   DROP INDEX IF EXISTS "Order_paymentTransactionId_key";
--   ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_paymentTransactionId_normalized_chk";
--   ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_paymentSenderNumber_nonempty_chk";
--   ALTER TABLE "Order" DROP COLUMN IF EXISTS "paymentTransactionId";
--   ALTER TABLE "Order" DROP COLUMN IF EXISTS "paymentSenderNumber";
--   COMMIT;

BEGIN;

-- 1. Add nullable evidence columns; existing Order rows remain untouched with NULLs.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentTransactionId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentSenderNumber" TEXT;

-- 2. Preflight guard: fail loudly (never silently rewrite or delete order data)
--    if any existing non-null values are blank, un-normalized, or duplicated.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Order"
    WHERE "paymentTransactionId" IS NOT NULL
      AND "paymentTransactionId" !~ '^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$'
  ) THEN
    RAISE EXCEPTION 'Existing Order.paymentTransactionId values violate the 5-32 uppercase alphanumeric/internal-hyphen format — inspect and resolve manually before applying';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Order"
    WHERE "paymentTransactionId" IS NOT NULL
    GROUP BY "paymentTransactionId"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate non-null Order.paymentTransactionId values exist — resolve conflicts manually before creating unique index';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Order"
    WHERE "paymentSenderNumber" IS NOT NULL
      AND btrim("paymentSenderNumber") = ''
  ) THEN
    RAISE EXCEPTION 'Existing Order.paymentSenderNumber values contain blank entries — inspect and resolve manually before applying';
  END IF;
END $$;

-- This reviewed SQL has not been applied; tighten it here before first execution.
-- An already-applied constraint would instead require a separate ALTER migration.
-- 3. Enforce canonical non-empty format on non-null evidence values.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Order_paymentTransactionId_normalized_chk'
  ) THEN
    ALTER TABLE "Order"
      ADD CONSTRAINT "Order_paymentTransactionId_normalized_chk"
      CHECK (
        "paymentTransactionId" IS NULL
        OR "paymentTransactionId" ~ '^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Order_paymentSenderNumber_nonempty_chk'
  ) THEN
    ALTER TABLE "Order"
      ADD CONSTRAINT "Order_paymentSenderNumber_nonempty_chk"
      CHECK (
        "paymentSenderNumber" IS NULL
        OR btrim("paymentSenderNumber") <> ''
      );
  END IF;
END $$;

-- 4. Database-level replay protection on non-null TrxIDs (matches Prisma @unique).
--    PostgreSQL treats NULLs as distinct, so COD orders and legacy NULL rows coexist.
CREATE UNIQUE INDEX IF NOT EXISTS "Order_paymentTransactionId_key"
  ON "Order"("paymentTransactionId");

COMMIT;
