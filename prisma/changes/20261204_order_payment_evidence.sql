-- Additive change for an EXISTING MUKRA database (ISSUE-01).
-- REQUIRED: explicitly select the reviewed schema in the SAME SQL session:
--   SET mukra.payment_evidence_schema = 'your_reviewed_schema';
-- No default schema/search_path fallback is allowed. Examples below must also
-- be schema-qualified before use. This script has NOT been executed here.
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

DO $migration$
DECLARE
  target_schema text := current_setting('mukra.payment_evidence_schema', true);
  target_namespace oid;
  target_table oid;
  column_name text;
  column_info record;
  expected_expression text;
  constraint_name text;
  constraint_info record;
  index_info record;
  transaction_attnum smallint;
  transaction_collation oid;
  index_oid oid;
  violation boolean;
BEGIN
  IF target_schema IS NULL OR target_schema = '' THEN
    RAISE EXCEPTION 'Explicit reviewed mukra.payment_evidence_schema is required';
  END IF;
  SELECT oid INTO target_namespace FROM pg_namespace WHERE nspname = target_schema;
  SELECT oid INTO target_table FROM pg_class
    WHERE relnamespace = target_namespace AND relname = 'Order' AND relkind = 'r';
  IF target_table IS NULL THEN
    RAISE EXCEPTION 'Reviewed schema must contain an ordinary Order table';
  END IF;
  -- Serializes catalog checks with the additive DDL. No concurrent index build
  -- belongs in this transaction. No paymentRef index is added by this script.
  EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE', target_schema, 'Order');

  FOREACH column_name IN ARRAY ARRAY['paymentTransactionId', 'paymentSenderNumber'] LOOP
    EXECUTE format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS %I TEXT', target_schema, 'Order', column_name);
    SELECT * INTO column_info FROM pg_attribute
      WHERE attrelid = target_table AND attname = column_name AND NOT attisdropped;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Evidence column could not be resolved';
    END IF;
    IF column_info.atttypid <> 'pg_catalog.text'::regtype OR column_info.attnotnull
       OR column_info.atthasdef OR column_info.attgenerated <> '' OR column_info.attidentity <> ''
       OR column_info.attcollation <> (SELECT typcollation FROM pg_type WHERE oid = 'pg_catalog.text'::regtype) THEN
      RAISE EXCEPTION 'Incompatible evidence column definition: %', column_name;
    END IF;
  END LOOP;

  EXECUTE format($query$
    SELECT EXISTS (SELECT 1 FROM %I.%I WHERE "paymentTransactionId" IS NOT NULL
      AND "paymentTransactionId" !~ '^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$')
  $query$, target_schema, 'Order') INTO violation;
  IF violation THEN
    RAISE EXCEPTION 'Existing transaction IDs violate the normalized 5-32 character format';
  END IF;
  EXECUTE format($query$
    SELECT EXISTS (SELECT 1 FROM %I.%I WHERE "paymentTransactionId" IS NOT NULL
      GROUP BY "paymentTransactionId" HAVING count(*) > 1)
  $query$, target_schema, 'Order') INTO violation;
  IF violation THEN
    RAISE EXCEPTION 'Duplicate non-null transaction IDs exist; resolve manually';
  END IF;
  EXECUTE format($query$
    SELECT EXISTS (SELECT 1 FROM %I.%I WHERE "paymentSenderNumber" IS NOT NULL
      AND btrim("paymentSenderNumber") = '')
  $query$, target_schema, 'Order') INTO violation;
  IF violation THEN
    RAISE EXCEPTION 'Existing sender numbers contain blank entries';
  END IF;

  FOREACH column_name IN ARRAY ARRAY['paymentTransactionId', 'paymentSenderNumber'] LOOP
    SELECT * INTO column_info FROM pg_attribute
      WHERE attrelid = target_table AND attname = column_name AND NOT attisdropped;
    IF column_name = 'paymentTransactionId' THEN
      constraint_name := 'Order_paymentTransactionId_normalized_chk';
      expected_expression := $expr$("paymentTransactionId" IS NULL) OR ("paymentTransactionId" ~ '^[A-Z0-9][A-Z0-9-]{3,30}[A-Z0-9]$'::text)$expr$;
    ELSE
      constraint_name := 'Order_paymentSenderNumber_nonempty_chk';
      expected_expression := $expr$("paymentSenderNumber" IS NULL) OR (btrim("paymentSenderNumber") <> ''::text)$expr$;
    END IF;
    -- pg_get_expr(false) canonical output, conservatively exact. Do not strip
    -- whitespace inside SQL literals or accept arbitrary equivalent expressions.
    expected_expression := '(' || expected_expression || ')';
    IF EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = target_table
      AND c.contype = 'c' AND c.conname <> constraint_name
      AND pg_get_expr(c.conbin, c.conrelid, false) = expected_expression) THEN
      RAISE EXCEPTION 'Equivalent differently named evidence constraint requires manual review';
    END IF;
    SELECT c.*, pg_get_expr(c.conbin, c.conrelid, false) AS expression
      INTO constraint_info FROM pg_constraint c
      WHERE c.conrelid = target_table AND c.conname = constraint_name;
    IF FOUND THEN
      IF constraint_info.connamespace <> target_namespace OR constraint_info.contype <> 'c'
        OR constraint_info.conkey IS DISTINCT FROM ARRAY[column_info.attnum]::smallint[]
        OR NOT constraint_info.convalidated OR NOT constraint_info.conislocal
        OR constraint_info.coninhcount <> 0 OR constraint_info.connoinherit
        OR constraint_info.condeferrable OR constraint_info.condeferred
        OR constraint_info.expression IS DISTINCT FROM expected_expression THEN
        RAISE EXCEPTION 'Incompatible existing evidence constraint: %', constraint_name;
      END IF;
    ELSE
      EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I CHECK (%s)',
        target_schema, 'Order', constraint_name, expected_expression);
    END IF;
  END LOOP;

  SELECT attnum, attcollation INTO transaction_attnum, transaction_collation FROM pg_attribute
    WHERE attrelid = target_table AND attname = 'paymentTransactionId' AND NOT attisdropped;
  IF EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE i.indrelid = target_table AND i.indisunique AND i.indnkeyatts = 1
      AND i.indkey[0] = transaction_attnum AND i.indpred IS NULL AND i.indexprs IS NULL
      AND c.relname <> 'Order_paymentTransactionId_key') THEN
    RAISE EXCEPTION 'Equivalent differently named transaction-ID index requires manual review';
  END IF;
  -- Index names are schema-scoped; a same-name object on another table is drift.
  SELECT oid INTO index_oid FROM pg_class
    WHERE relnamespace = target_namespace AND relname = 'Order_paymentTransactionId_key';
  IF index_oid IS NULL THEN
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I.%I (%I)',
      'Order_paymentTransactionId_key', target_schema, 'Order', 'paymentTransactionId');
    SELECT oid INTO index_oid FROM pg_class
      WHERE relnamespace = target_namespace AND relname = 'Order_paymentTransactionId_key';
  END IF;
  SELECT i.*, c.relkind, am.amname, opc.opcname, opc.opcnamespace,
    COALESCE((to_jsonb(i)->>'indnullsnotdistinct')::boolean, false) AS nulls_not_distinct
    INTO index_info FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      JOIN pg_am am ON am.oid = c.relam
      JOIN pg_opclass opc ON opc.oid = i.indclass[0]
    WHERE i.indexrelid = index_oid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Same-name transaction-ID object is not an index';
  END IF;
  IF index_info.indrelid <> target_table OR index_info.relkind <> 'i' OR index_info.amname <> 'btree'
    OR NOT index_info.indisunique OR NOT index_info.indisvalid OR NOT index_info.indisready
    OR NOT index_info.indislive OR NOT index_info.indimmediate OR index_info.indisprimary
    OR index_info.indisexclusion OR index_info.indnkeyatts <> 1 OR index_info.indnatts <> 1
    OR index_info.indkey[0] <> transaction_attnum OR index_info.indpred IS NOT NULL
    OR index_info.indexprs IS NOT NULL OR index_info.indoption[0] <> 0
    OR index_info.indcollation[0] <> transaction_collation OR index_info.opcname <> 'text_ops'
    OR index_info.opcnamespace <> 'pg_catalog'::regnamespace OR index_info.nulls_not_distinct THEN
    RAISE EXCEPTION 'Incompatible existing transaction-ID index definition';
  END IF;
END
$migration$;

COMMIT;
