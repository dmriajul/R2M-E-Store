-- Make the DELIVERY contact phone optional on an EXISTING MUKRA database.
--
-- STATUS: PREPARED FOR REVIEW ONLY. This script has NOT been executed against
-- any database by the agent. Apply only with the deployment's reviewed SQL
-- workflow (never `prisma db push` / `prisma migrate deploy`), on staging
-- first, and only with explicit approval.
--
-- Scope — exactly two constraints, nothing else:
--   1. "Address"."phone"       DROP NOT NULL
--   2. "Order"."shippingPhone" DROP NOT NULL
--
-- No column is dropped, renamed or rewritten, and no existing value changes:
-- delivery phones already on orders and saved addresses stay exactly as they
-- are (order history and admin order details keep showing them).
--
-- Independent of 20261207_remove_phone_auth.sql (account-level phone auth);
-- the two can be applied in either order.
--
-- Deploy order does not matter for correctness: the app writes "" (not NULL)
-- when a shopper leaves the phone blank, so the current NOT NULL constraint
-- keeps working until this runs. This script aligns the database with
-- prisma/schema.prisma (`String?`) and allows NULL for future writers.
--
-- Idempotent: `DROP NOT NULL` on an already-nullable column is a no-op.
-- Metadata-only change (no table rewrite); it briefly takes an ACCESS
-- EXCLUSIVE lock on each table, bounded by the lock_timeout below.
--
-- Read-only preflight:
--   SELECT table_name, column_name, is_nullable FROM information_schema.columns
--    WHERE table_schema = current_schema()
--      AND ((table_name = 'Address' AND column_name = 'phone')
--        OR (table_name = 'Order' AND column_name = 'shippingPhone'));
-- Post-apply: the same query must report is_nullable = 'YES' for both.
--
-- Rollback (only valid while no NULLs have been written):
--   ALTER TABLE "Address" ALTER COLUMN "phone" SET NOT NULL;
--   ALTER TABLE "Order" ALTER COLUMN "shippingPhone" SET NOT NULL;

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE "Address" ALTER COLUMN "phone" DROP NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "shippingPhone" DROP NOT NULL;

COMMIT;
