-- ============================================================================
-- 006_database_security_remediation.sql
-- ============================================================================
-- Purpose:
--   Corrective, additive migration for the current MUKRA database state.
--   Production's empty _prisma_migrations table does not establish whether
--   Supabase CLI migrations or manually-run SQL were applied.
--   This file is standalone and is safe to re-run.
--
-- Preconditions:
--   * Run as postgres (the Supabase migration/operator role).
--   * The application tables in schema.prisma may exist.
--   * No live application writes are required during this migration.
--   * Owner approval is explicitly required before production execution.
--   * PostgreSQL 15+ or the Supabase PostgreSQL version is assumed.
--
-- Scope:
--   * Affects regular tables, functions, sequences, grants, defaults, and
--     policies in schema public; creates the SystemAlert enum/table/indexes.
--   * Enables RLS on every regular public table, including new/previously
--     uncovered tables.
--   * Retires the legacy PostgREST policies and denies the public API roles
--     table, column, sequence, schema, and helper-function access.
--   * Preserves server-side Prisma access for the table owner; it does not
--     provision an application role or grant broad access to service_role.
--   * Creates SystemAlert idempotently if absent.
--   * Does NOT change Address.phone or Order.shippingPhone.
--   * Does NOT change customer, order, product, user or alert data.
--
-- Execution order:
--   1. Run and resolve all read-only preflight queries in this file, including
--      current role/table ownership, effective grants, and every public policy.
--   2. Apply 006 on staging.
--   3. Run the post-migration verification queries.
--   4. Deploy no Prisma schema/data change unless that staging run passes.
--   5. Apply this file to production only after explicit owner approval.
--
-- Data-loss assessment:
--   No application rows are updated or deleted. The change removes public
--   Data API access; only a verified table-owner/BYPASSRLS Prisma role retains
--   access. Unexpected policies cause the whole transaction to abort.
--
-- Rollback:
--   Forward-only. Do not use the legacy rollback_rls.sql: it restores public
--   User grants and disables RLS. If this migration succeeds but the app fails,
--   keep the lockdown and fix the verified Prisma role/configuration forward.
--   SystemAlert history must not be dropped as a rollback.
--
-- Read-only preflight:
--   SELECT relname, relrowsecurity, relforcerowsecurity
--   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--   WHERE n.nspname='public' AND c.relkind='r'
--   ORDER BY relname;
--
--   SELECT table_name, column_name, is_nullable
--   FROM information_schema.columns
--   WHERE table_schema='public'
--     AND ((table_name='Address' AND column_name='phone')
--       OR (table_name='Order' AND column_name='shippingPhone'));
--
--   SELECT grantee, table_name, privilege_type
--   FROM information_schema.role_table_grants
--   WHERE table_schema='public'
--     AND grantee IN ('PUBLIC','anon','authenticated','service_role','postgres')
--   ORDER BY grantee, table_name, privilege_type;
--
--   SELECT r.rolname AS role_name, c.relname AS table_name,
--          has_table_privilege(r.rolname, c.oid, 'SELECT') AS can_select,
--          has_table_privilege(r.rolname, c.oid, 'INSERT') AS can_insert,
--          has_table_privilege(r.rolname, c.oid, 'UPDATE') AS can_update,
--          has_table_privilege(r.rolname, c.oid, 'DELETE') AS can_delete
--   FROM pg_roles r CROSS JOIN pg_class c
--   JOIN pg_namespace n ON n.oid=c.relnamespace
--   WHERE n.nspname='public' AND c.relkind='r'
--     AND r.rolname IN ('anon','authenticated','service_role','authenticator');
--
--   SELECT member.rolname AS member, granted.rolname AS granted_role
--   FROM pg_auth_members m
--   JOIN pg_roles member ON member.oid=m.member
--   JOIN pg_roles granted ON granted.oid=m.roleid
--   WHERE member.rolname IN ('anon','authenticated','service_role','authenticator');
--
--   SELECT d.defaclrole::regrole AS owner_role, d.defaclobjtype,
--          d.defaclnamespace::regnamespace AS schema_name,
--          a.grantee, a.privilege_type
--   FROM pg_default_acl d
--   CROSS JOIN LATERAL aclexplode(d.defaclacl) a
--   WHERE a.grantee=0 OR a.grantee IN
--     (SELECT oid FROM pg_roles
--      WHERE rolname IN ('anon','authenticated','service_role','authenticator'));
--
--   SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
--   FROM pg_policies WHERE schemaname='public' ORDER BY tablename, policyname;
--
--   SELECT session_user, current_user, current_database();
--
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- The default-privilege and function-owner changes below are intentionally
-- limited to the expected Supabase migration role.
DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Run migration 006 as postgres; current role is %', current_user;
  END IF;
END
$$;

-- 1. Create Supabase API roles if absent (plain-Postgres/local-test compatibility).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;

-- Preserve only Supabase's expected API role memberships. The authenticator
-- role is expected to be able to SET ROLE to anon/authenticated/service_role;
-- unexpected memberships can carry inherited privileges into the API roles.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_auth_members m
    JOIN pg_roles member_role ON member_role.oid=m.member
    JOIN pg_roles granted_role ON granted_role.oid=m.roleid
    WHERE (member_role.rolname IN ('anon','authenticated','service_role','authenticator')
        OR granted_role.rolname IN ('anon','authenticated','service_role','authenticator'))
      AND NOT (
        member_role.rolname='authenticator'
        AND granted_role.rolname IN ('anon','authenticated','service_role')
      )
  ) THEN
    RAISE EXCEPTION 'Unexpected membership involving a Supabase API role; review it before applying migration 006';
  END IF;
END
$$;

CREATE TEMP TABLE _006_expected_policies (
  schema_name text NOT NULL DEFAULT 'public',
  table_name text NOT NULL,
  policy_name text NOT NULL,
  PRIMARY KEY (schema_name, table_name, policy_name)
) ON COMMIT DROP;

INSERT INTO _006_expected_policies (table_name, policy_name) VALUES
  ('User','user_select_own_or_super_admin'), ('User','user_update_super_admin'),
  ('Address','address_select_own_or_staff'), ('Address','address_insert_own'),
  ('Address','address_update_own'), ('Address','address_delete_own'),
  ('WishlistItem','wishlist_select_own'), ('WishlistItem','wishlist_insert_own'),
  ('WishlistItem','wishlist_update_own'), ('WishlistItem','wishlist_delete_own'),
  ('Order','order_select_own_or_support'), ('Order','order_update_support'),
  ('Order','order_update_staff'), ('OrderItem','order_item_select_own_or_staff'),
  ('ReturnRequest','return_select_own_or_support'), ('ReturnRequest','return_insert_own'),
  ('ReturnRequest','return_update_support'), ('Review','review_select_public'),
  ('Review','review_insert_verified_buyer'), ('Review','review_update_own_author'),
  ('Review','review_delete_staff'), ('Coupon','coupon_select_active_or_super_admin'),
  ('Coupon','coupon_insert_super_admin'), ('Coupon','coupon_update_super_admin'),
  ('Coupon','coupon_delete_super_admin'), ('ProductVariant','variant_select_public'),
  ('ProductVariant','variant_insert_staff'), ('ProductVariant','variant_update_staff'),
  ('ProductVariant','variant_delete_staff'), ('Product','product_select_public'),
  ('Product','product_insert_staff'), ('Product','product_update_staff'),
  ('Product','product_delete_staff'), ('Category','category_select_public'),
  ('Category','category_insert_staff'), ('Category','category_update_staff'),
  ('Category','category_delete_staff'), ('SiteSettings','site_settings_select_public'),
  ('SiteSettings','site_settings_insert_staff'), ('SiteSettings','site_settings_update_staff'),
  ('SiteSettings','site_settings_delete_staff'),
  ('ThemeSettings','theme_settings_select_public'), ('ThemeSettings','theme_settings_insert_staff'),
  ('ThemeSettings','theme_settings_update_staff'), ('ThemeSettings','theme_settings_delete_staff'),
  ('SystemAlert','SystemAlert_app_role_access');

CREATE TEMP TABLE _006_public_object_creators (
  role_oid oid PRIMARY KEY,
  role_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO _006_public_object_creators (role_oid, role_name)
SELECT oid, rolname
FROM pg_roles
WHERE has_schema_privilege(rolname, 'public', 'CREATE');

-- A schema-specific default ACL cannot cancel a global table/sequence grant.
-- Abort on those custom grants; global function EXECUTE defaults are explicitly
-- revoked for every role that can create objects in public below.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    JOIN pg_temp._006_public_object_creators owner_role ON owner_role.role_oid=d.defaclrole
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclnamespace=0
      AND d.defaclobjtype IN ('r','S')
      AND (
        a.grantee=0
        OR a.grantee IN (
          SELECT oid FROM pg_roles
          WHERE rolname IN ('anon','authenticated','service_role','authenticator')
        )
      )
  ) THEN
    RAISE EXCEPTION
      'Unexpected global table/sequence default ACL for PUBLIC/API roles; review it before applying migration 006';
  END IF;
END
$$;

-- 2. Enable RLS on every public application table and the public migration table.
--    Do not use FORCE: table owners (including Prisma's database role) must
--    retain their owner bypass contract.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END
$$;

-- 3. Keep the legacy helper definitions available for forward compatibility;
--    their EXECUTE grants are revoked below because this application does not
--    use PostgREST or Supabase Auth.
CREATE OR REPLACE FUNCTION public.app_current_user_id()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  claims text;
  sub text;
BEGIN
  claims := current_setting('request.jwt.claims', true);
  IF claims IS NOT NULL AND claims <> '' THEN
    BEGIN
      sub := claims::pg_catalog.jsonb ->> 'sub';
    EXCEPTION WHEN OTHERS THEN
      sub := NULL;
    END;
  END IF;
  IF sub IS NULL OR sub = '' THEN
    sub := NULLIF(current_setting('request.jwt.claim.sub', true), '');
  END IF;
  RETURN sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.role::text
  FROM public."User" u
  WHERE u.id = public.app_current_user_id()
    AND u."deletedAt" IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.app_is_staff()
RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT COALESCE(public.app_user_role() IN
  ('ADMIN','SUPER_ADMIN','INVENTORY_MANAGER','SEO_MANAGER','SUPPORT_MANAGER'), false); $$;

CREATE OR REPLACE FUNCTION public.app_is_super_admin()
RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT COALESCE(public.app_user_role() IN ('ADMIN','SUPER_ADMIN'), false); $$;

CREATE OR REPLACE FUNCTION public.app_is_support_or_above()
RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$ SELECT COALESCE(public.app_user_role() IN ('ADMIN','SUPER_ADMIN','SUPPORT_MANAGER'), false); $$;

CREATE OR REPLACE FUNCTION public.app_owns_order(order_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT o."userId" = public.app_current_user_id()
     FROM public."Order" o WHERE o.id = order_id),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.app_owns_order_item(order_item_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT o."userId" = public.app_current_user_id()
     FROM public."OrderItem" oi
     JOIN public."Order" o ON o.id = oi."orderId"
     WHERE oi.id = order_item_id),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.app_has_purchased_product(product_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT true
     FROM public."OrderItem" oi
     JOIN public."Order" o ON o.id = oi."orderId"
     WHERE o."userId" = public.app_current_user_id()
       AND oi."productId" = product_id
       AND o.status::text <> 'CANCELLED'
     LIMIT 1),
    false
  );
$$;

ALTER FUNCTION public.app_current_user_id() OWNER TO postgres;
ALTER FUNCTION public.app_user_role() OWNER TO postgres;
ALTER FUNCTION public.app_is_staff() OWNER TO postgres;
ALTER FUNCTION public.app_is_super_admin() OWNER TO postgres;
ALTER FUNCTION public.app_is_support_or_above() OWNER TO postgres;
ALTER FUNCTION public.app_owns_order(text) OWNER TO postgres;
ALTER FUNCTION public.app_owns_order_item(text) OWNER TO postgres;
ALTER FUNCTION public.app_has_purchased_product(text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.app_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_staff() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_support_or_above() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_owns_order(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_owns_order_item(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_has_purchased_product(text) FROM PUBLIC;

DO $$
DECLARE
  r text;
  fn text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      FOREACH fn IN ARRAY ARRAY[
        'app_current_user_id',
        'app_user_role',
        'app_is_staff',
        'app_is_super_admin',
        'app_is_support_or_above'
      ]
      LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I() TO %I', fn, r);
      END LOOP;
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.app_owns_order(text) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.app_owns_order_item(text) TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.app_has_purchased_product(text) TO %I', r);
    END IF;
  END LOOP;
END
$$;

-- 4. Remove inherited legacy table grants from PUBLIC and Supabase API roles.
DO $$
DECLARE
  t record;
  r text;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r'
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t.relname);
    FOREACH r IN ARRAY ARRAY['anon','authenticated']
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t.relname, r);
    END LOOP;
    FOREACH r IN ARRAY ARRAY['service_role','authenticator']
    LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t.relname, r);
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- 5. Remove only reviewed legacy policies. A known name on the wrong table,
--    or any other unreviewed policy, aborts the transaction without dropping it.
DO $$
DECLARE
  policy_record record;
BEGIN
  FOR policy_record IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies policy_row
    WHERE policy_row.schemaname='public'
       OR EXISTS (
         SELECT 1 FROM pg_temp._006_expected_policies expected
         WHERE expected.policy_name=policy_row.policyname
       )
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_temp._006_expected_policies expected
      WHERE expected.schema_name=policy_record.schemaname
        AND expected.table_name=policy_record.tablename
        AND expected.policy_name=policy_record.policyname
    ) THEN
      RAISE EXCEPTION 'Unexpected policy %.%.%; review it before applying migration 006',
        policy_record.schemaname, policy_record.tablename, policy_record.policyname;
    END IF;
    EXECUTE format('DROP POLICY %I ON %I.%I',
      policy_record.policyname, policy_record.schemaname, policy_record.tablename);
  END LOOP;
END
$$;

CREATE POLICY "user_select_own_or_super_admin" ON public."User"
  FOR SELECT TO anon,authenticated
  USING (id=public.app_current_user_id() OR public.app_is_super_admin());
CREATE POLICY "user_update_super_admin" ON public."User"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());

REVOKE ALL ON public."User" FROM anon,authenticated;
GRANT SELECT (id,name,email,role,avatar,"deletedAt","deletedById","createdAt","updatedAt")
  ON public."User" TO anon,authenticated;
GRANT UPDATE (name,email,role,avatar,"deletedAt","deletedById")
  ON public."User" TO anon,authenticated;

CREATE POLICY "address_select_own_or_staff" ON public."Address"
  FOR SELECT TO anon,authenticated
  USING ("userId"=public.app_current_user_id() OR public.app_is_staff());
CREATE POLICY "address_insert_own" ON public."Address"
  FOR INSERT TO anon,authenticated WITH CHECK ("userId"=public.app_current_user_id());
CREATE POLICY "address_update_own" ON public."Address"
  FOR UPDATE TO anon,authenticated
  USING ("userId"=public.app_current_user_id())
  WITH CHECK ("userId"=public.app_current_user_id());
CREATE POLICY "address_delete_own" ON public."Address"
  FOR DELETE TO anon,authenticated USING ("userId"=public.app_current_user_id());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."Address" TO anon,authenticated;

CREATE POLICY "wishlist_select_own" ON public."WishlistItem"
  FOR SELECT TO anon,authenticated USING ("userId"=public.app_current_user_id());
CREATE POLICY "wishlist_insert_own" ON public."WishlistItem"
  FOR INSERT TO anon,authenticated WITH CHECK ("userId"=public.app_current_user_id());
CREATE POLICY "wishlist_update_own" ON public."WishlistItem"
  FOR UPDATE TO anon,authenticated
  USING ("userId"=public.app_current_user_id())
  WITH CHECK ("userId"=public.app_current_user_id());
CREATE POLICY "wishlist_delete_own" ON public."WishlistItem"
  FOR DELETE TO anon,authenticated USING ("userId"=public.app_current_user_id());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."WishlistItem" TO anon,authenticated;

CREATE POLICY "order_select_own_or_support" ON public."Order"
  FOR SELECT TO anon,authenticated
  USING ("userId"=public.app_current_user_id() OR public.app_is_support_or_above());
CREATE POLICY "order_update_support" ON public."Order"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_support_or_above())
  WITH CHECK (public.app_is_support_or_above());
GRANT SELECT,UPDATE ON public."Order" TO anon,authenticated;

CREATE POLICY "order_item_select_own_or_staff" ON public."OrderItem"
  FOR SELECT TO anon,authenticated
  USING (public.app_owns_order("orderId") OR public.app_is_staff());
GRANT SELECT ON public."OrderItem" TO anon,authenticated;

CREATE POLICY "return_select_own_or_support" ON public."ReturnRequest"
  FOR SELECT TO anon,authenticated
  USING ("userId"=public.app_current_user_id() OR public.app_is_support_or_above());
CREATE POLICY "return_insert_own" ON public."ReturnRequest"
  FOR INSERT TO anon,authenticated
  WITH CHECK (
    "userId"=public.app_current_user_id()
    AND public.app_owns_order("orderId")
    AND public.app_owns_order_item("orderItemId")
  );
CREATE POLICY "return_update_support" ON public."ReturnRequest"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_support_or_above())
  WITH CHECK (public.app_is_support_or_above());
GRANT SELECT,INSERT,UPDATE ON public."ReturnRequest" TO anon,authenticated;

CREATE POLICY "review_select_public" ON public."Review"
  FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY "review_insert_verified_buyer" ON public."Review"
  FOR INSERT TO anon,authenticated
  WITH CHECK (
    "userId"=public.app_current_user_id()
    AND public.app_has_purchased_product("productId")
  );
CREATE POLICY "review_update_own_author" ON public."Review"
  FOR UPDATE TO anon,authenticated
  USING ("userId"=public.app_current_user_id())
  WITH CHECK ("userId"=public.app_current_user_id());
CREATE POLICY "review_delete_staff" ON public."Review"
  FOR DELETE TO anon,authenticated USING (public.app_is_staff());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."Review" TO anon,authenticated;

CREATE POLICY "coupon_select_active_or_super_admin" ON public."Coupon"
  FOR SELECT TO anon,authenticated
  USING (active=true OR public.app_is_super_admin());
CREATE POLICY "coupon_insert_super_admin" ON public."Coupon"
  FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_super_admin());
CREATE POLICY "coupon_update_super_admin" ON public."Coupon"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
CREATE POLICY "coupon_delete_super_admin" ON public."Coupon"
  FOR DELETE TO anon,authenticated USING (public.app_is_super_admin());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."Coupon" TO anon,authenticated;

CREATE POLICY "variant_select_public" ON public."ProductVariant"
  FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY "variant_insert_staff" ON public."ProductVariant"
  FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_staff());
CREATE POLICY "variant_update_staff" ON public."ProductVariant"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_staff()) WITH CHECK (public.app_is_staff());
CREATE POLICY "variant_delete_staff" ON public."ProductVariant"
  FOR DELETE TO anon,authenticated USING (public.app_is_staff());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."ProductVariant" TO anon,authenticated;

CREATE POLICY "product_select_public" ON public."Product"
  FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY "product_insert_staff" ON public."Product"
  FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_staff());
CREATE POLICY "product_update_staff" ON public."Product"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_staff()) WITH CHECK (public.app_is_staff());
CREATE POLICY "product_delete_staff" ON public."Product"
  FOR DELETE TO anon,authenticated USING (public.app_is_staff());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."Product" TO anon,authenticated;

CREATE POLICY "category_select_public" ON public."Category"
  FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY "category_insert_staff" ON public."Category"
  FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_staff());
CREATE POLICY "category_update_staff" ON public."Category"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_staff()) WITH CHECK (public.app_is_staff());
CREATE POLICY "category_delete_staff" ON public."Category"
  FOR DELETE TO anon,authenticated USING (public.app_is_staff());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."Category" TO anon,authenticated;

CREATE POLICY "site_settings_select_public" ON public."SiteSettings"
  FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY "site_settings_insert_staff" ON public."SiteSettings"
  FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_staff());
CREATE POLICY "site_settings_update_staff" ON public."SiteSettings"
  FOR UPDATE TO anon,authenticated
  USING (public.app_is_staff()) WITH CHECK (public.app_is_staff());
CREATE POLICY "site_settings_delete_staff" ON public."SiteSettings"
  FOR DELETE TO anon,authenticated USING (public.app_is_staff());
GRANT SELECT,INSERT,UPDATE,DELETE ON public."SiteSettings" TO anon,authenticated;

DO $$
BEGIN
  IF to_regclass('public."ThemeSettings"') IS NOT NULL THEN
    CREATE POLICY "theme_settings_select_public" ON public."ThemeSettings"
      FOR SELECT TO anon,authenticated USING (true);
    CREATE POLICY "theme_settings_insert_staff" ON public."ThemeSettings"
      FOR INSERT TO anon,authenticated WITH CHECK (public.app_is_staff());
    CREATE POLICY "theme_settings_update_staff" ON public."ThemeSettings"
      FOR UPDATE TO anon,authenticated
      USING (public.app_is_staff()) WITH CHECK (public.app_is_staff());
    CREATE POLICY "theme_settings_delete_staff" ON public."ThemeSettings"
      FOR DELETE TO anon,authenticated USING (public.app_is_staff());
    GRANT SELECT,INSERT,UPDATE,DELETE ON public."ThemeSettings" TO anon,authenticated;
  END IF;
END
$$;

-- 6. SystemAlert: idempotent enum/table creation. No sequence is used because
--    id values are supplied by Prisma as cuid text.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typname='AlertSeverity'
  ) THEN
    EXECUTE 'CREATE TYPE public."AlertSeverity" AS ENUM (''INFO'', ''WARNING'', ''CRITICAL'')';
  ELSE
    IF (
      SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
      FROM pg_type t
      JOIN pg_namespace n ON n.oid=t.typnamespace
      JOIN pg_enum e ON e.enumtypid=t.oid
      WHERE n.nspname='public' AND t.typname='AlertSeverity'
    ) IS DISTINCT FROM ARRAY['INFO','WARNING','CRITICAL']::text[] THEN
      RAISE EXCEPTION 'Existing public."AlertSeverity" values do not match Prisma';
    END IF;
  END IF;
END
$$;

DO $$
BEGIN
  IF to_regclass('public."SystemAlert"') IS NULL THEN
    CREATE TABLE public."SystemAlert" (
      "id"                text          NOT NULL,
      "fingerprint"       text          NOT NULL,
      "module"            text          NOT NULL,
      "code"              text          NOT NULL,
      "severity"          public."AlertSeverity" NOT NULL,
      "message"           text          NOT NULL,
      "count"             integer       NOT NULL DEFAULT 1,
      "firstSeenAt"       timestamp(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "lastSeenAt"        timestamp(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "lastCorrelationId" text,
      "resolved"          boolean       NOT NULL DEFAULT false,
      "resolvedAt"        timestamp(3),
      "resolvedById"      text,
      "createdAt"         timestamp(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"         timestamp(3)  NOT NULL,
      CONSTRAINT "SystemAlert_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "SystemAlert_module_format_chk"
        CHECK ("module" ~ '^[a-z]{2,32}$'),
      CONSTRAINT "SystemAlert_code_format_chk"
        CHECK ("code" ~ '^[A-Z][A-Z0-9_]{2,63}$'),
      CONSTRAINT "SystemAlert_fingerprint_matches_chk"
        CHECK ("fingerprint" = "module" || '.' || "code"),
      CONSTRAINT "SystemAlert_message_length_chk"
        CHECK (char_length("message") BETWEEN 1 AND 300),
      CONSTRAINT "SystemAlert_count_positive_chk"
        CHECK ("count" >= 1),
      CONSTRAINT "SystemAlert_correlation_format_chk"
        CHECK ("lastCorrelationId" IS NULL OR "lastCorrelationId" ~ '^([0-9a-fA-F]{32}|[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$'),
      CONSTRAINT "SystemAlert_resolver_length_chk"
        CHECK ("resolvedById" IS NULL OR char_length("resolvedById") BETWEEN 1 AND 128),
      CONSTRAINT "SystemAlert_resolution_consistent_chk"
        CHECK (
          ("resolved" = true AND "resolvedAt" IS NOT NULL)
          OR
          ("resolved" = false AND "resolvedAt" IS NULL AND "resolvedById" IS NULL)
        )
    );
  END IF;
END
$$;

DO $$
DECLARE
  mismatched_columns integer;
  mismatched_defaults integer;
  actual_columns integer;
  mismatched_constraints integer;
BEGIN
  SELECT count(*) INTO actual_columns
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='SystemAlert';

  SELECT count(*) INTO mismatched_columns
  FROM (VALUES
    ('id','text','NO'), ('fingerprint','text','NO'), ('module','text','NO'),
    ('code','text','NO'), ('severity','AlertSeverity','NO'), ('message','text','NO'),
    ('count','int4','NO'), ('firstSeenAt','timestamp','NO'),
    ('lastSeenAt','timestamp','NO'), ('lastCorrelationId','text','YES'),
    ('resolved','bool','NO'), ('resolvedAt','timestamp','YES'),
    ('resolvedById','text','YES'), ('createdAt','timestamp','NO'),
    ('updatedAt','timestamp','NO')
  ) AS expected(column_name, udt_name, is_nullable)
  LEFT JOIN information_schema.columns actual
    ON actual.table_schema='public'
   AND actual.table_name='SystemAlert'
   AND actual.column_name=expected.column_name
  WHERE actual.column_name IS NULL
     OR actual.udt_name <> expected.udt_name
     OR actual.is_nullable <> expected.is_nullable;

  SELECT count(*) INTO mismatched_defaults
  FROM (VALUES
    ('id',NULL::text), ('fingerprint',NULL), ('module',NULL), ('code',NULL),
    ('severity',NULL), ('message',NULL), ('count','1'),
    ('firstSeenAt','current_timestamp'), ('lastSeenAt','current_timestamp'),
    ('lastCorrelationId',NULL), ('resolved','false'), ('resolvedAt',NULL),
    ('resolvedById',NULL), ('createdAt','current_timestamp'), ('updatedAt',NULL)
  ) AS expected(column_name, default_expression)
  LEFT JOIN information_schema.columns actual
    ON actual.table_schema='public'
   AND actual.table_name='SystemAlert'
   AND actual.column_name=expected.column_name
  WHERE CASE
    WHEN expected.default_expression IS NULL THEN actual.column_default IS NOT NULL
    ELSE regexp_replace(
      lower(COALESCE(actual.column_default,'')),
      '[[:space:]()"]', '', 'g'
    ) <> expected.default_expression
  END;

  SELECT count(*) INTO mismatched_constraints
  FROM (VALUES
    ('SystemAlert_pkey','primarykey(id)'),
    ('SystemAlert_module_format_chk','check((module~''^[a-z]{2,32}$''))'),
    ('SystemAlert_code_format_chk','check((code~''^[a-z][a-z0-9_]{2,63}$''))'),
    ('SystemAlert_fingerprint_matches_chk','check((fingerprint=((module||''.'')||code)))'),
    ('SystemAlert_message_length_chk','check(((char_length(message)>=1)and(char_length(message)<=300)))'),
    ('SystemAlert_count_positive_chk','check((count>=1))'),
    ('SystemAlert_correlation_format_chk','check(((lastcorrelationidisnull)or(lastcorrelationid~''^([0-9a-fa-f]{32}|[0-9a-fa-f]{8}(-[0-9a-fa-f]{4}){3}-[0-9a-fa-f]{12})$'')))'),
    ('SystemAlert_resolver_length_chk','check(((resolvedbyidisnull)or((char_length(resolvedbyid)>=1)and(char_length(resolvedbyid)<=128))))'),
    ('SystemAlert_resolution_consistent_chk','check((((resolved=true)and(resolvedatisnotnull))or((resolved=false)and(resolvedatisnull)and(resolvedbyidisnull))))')
  ) AS expected(constraint_name, definition)
  LEFT JOIN pg_constraint actual
    ON actual.conrelid='public."SystemAlert"'::regclass
   AND actual.conname=expected.constraint_name
  WHERE actual.oid IS NULL
     OR regexp_replace(
          regexp_replace(lower(pg_get_constraintdef(actual.oid)), '::text', '', 'g'),
          '[[:space:]"]', '', 'g'
        ) <> expected.definition;

  IF actual_columns <> 15 OR mismatched_columns <> 0
     OR mismatched_defaults <> 0 OR mismatched_constraints <> 0 THEN
    RAISE EXCEPTION
      'Existing public."SystemAlert" does not match expected Prisma columns/defaults/constraints; review it manually';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS "SystemAlert_fingerprint_key"
  ON public."SystemAlert"("fingerprint");
CREATE INDEX IF NOT EXISTS "SystemAlert_resolved_lastSeenAt_idx"
  ON public."SystemAlert"("resolved","lastSeenAt");

DO $$
DECLARE
  fingerprint_index text;
  resolved_index text;
BEGIN
  fingerprint_index := pg_get_indexdef(to_regclass('public."SystemAlert_fingerprint_key"'));
  resolved_index := pg_get_indexdef(to_regclass('public."SystemAlert_resolved_lastSeenAt_idx"'));
  IF fingerprint_index IS NULL
     OR fingerprint_index NOT ILIKE '%CREATE UNIQUE INDEX%'
     OR fingerprint_index NOT ILIKE '%USING btree%'
     OR fingerprint_index NOT ILIKE '%(fingerprint)%'
     OR resolved_index IS NULL
     OR resolved_index ILIKE '%CREATE UNIQUE INDEX%'
     OR resolved_index NOT ILIKE '%USING btree%'
     OR resolved_index NOT ILIKE '%(resolved, "lastSeenAt")%' THEN
    RAISE EXCEPTION 'Existing SystemAlert indexes do not match the Prisma index definitions';
  END IF;
END
$$;

ALTER TABLE public."SystemAlert" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."SystemAlert" FROM PUBLIC, anon, authenticated;

-- 7. Secure defaults for every current role that can create public objects.
--    Function EXECUTE defaults are global in PostgreSQL, so that part also
--    affects functions those roles create outside public; staging must verify
--    that trusted workloads do not depend on implicit PUBLIC/API execution.
DO $$
DECLARE
  creator record;
  api_role text;
BEGIN
  FOR creator IN
    SELECT role_name FROM pg_temp._006_public_object_creators ORDER BY role_name
  LOOP
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC',
      creator.role_name
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC',
      creator.role_name
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC',
      creator.role_name
    );
    EXECUTE format(
      'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC',
      creator.role_name
    );

    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role','authenticator']
    LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON FUNCTIONS FROM %I',
          creator.role_name, api_role
        );
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
          creator.role_name, api_role
        );
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
          creator.role_name, api_role
        );
        EXECUTE format(
          'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I',
          creator.role_name, api_role
        );
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- 8. Final security posture: no PostgREST policy or API-role grants survive.
--    The application uses server-side Prisma, not anon/authenticated/service_role.
DO $$
DECLARE
  p record;
  allowed boolean;
  r text;
  c record;
  grantee_sql text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies policy_row
    WHERE policy_row.schemaname='public'
       OR EXISTS (
         SELECT 1 FROM pg_temp._006_expected_policies expected
         WHERE expected.policy_name=policy_row.policyname
       )
  LOOP
    SELECT EXISTS (
      SELECT 1
      FROM pg_temp._006_expected_policies expected
      WHERE expected.schema_name=p.schemaname
        AND expected.table_name=p.tablename
        AND expected.policy_name=p.policyname
    ) INTO allowed;

    IF NOT allowed THEN
      RAISE EXCEPTION 'Unexpected policy %.%.%; review it before applying this migration',
        p.schemaname, p.tablename, p.policyname;
    END IF;
    EXECUTE format('DROP POLICY %I ON %I.%I',
      p.policyname, p.schemaname, p.tablename);
  END LOOP;

  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
    END IF;
  END LOOP;

  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
  REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

  FOR c IN
    SELECT table_name, column_name, grantee, privilege_type
    FROM information_schema.column_privileges
    WHERE table_schema='public'
      AND grantee IN ('PUBLIC','anon','authenticated','service_role','authenticator')
  LOOP
    IF c.grantee='PUBLIC' THEN
      grantee_sql := 'PUBLIC';
    ELSE
      grantee_sql := format('%I', c.grantee);
    END IF;
    EXECUTE format('REVOKE %s (%I) ON TABLE public.%I FROM %s',
      c.privilege_type, c.column_name, c.table_name, grantee_sql);
  END LOOP;
END
$$;

-- 9. Verify effective permissions, including inherited memberships, not only
--    direct ACL entries. Any residual API path aborts the whole migration.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      IF has_schema_privilege(r, 'public', 'USAGE')
         OR has_schema_privilege(r, 'public', 'CREATE')
         OR EXISTS (
           SELECT 1
           FROM pg_class c
           JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname='public'
             AND c.relkind IN ('r','p','v','m','f')
             AND (
               has_table_privilege(r,c.oid,'SELECT')
               OR has_table_privilege(r,c.oid,'INSERT')
               OR has_table_privilege(r,c.oid,'UPDATE')
               OR has_table_privilege(r,c.oid,'DELETE')
               OR has_table_privilege(r,c.oid,'TRUNCATE')
               OR has_table_privilege(r,c.oid,'REFERENCES')
               OR has_table_privilege(r,c.oid,'TRIGGER')
             )
         )
         OR EXISTS (
           SELECT 1
           FROM information_schema.columns c
           WHERE c.table_schema='public'
             AND (
               has_column_privilege(r, format('%I.%I',c.table_schema,c.table_name),c.column_name,'SELECT')
               OR has_column_privilege(r, format('%I.%I',c.table_schema,c.table_name),c.column_name,'INSERT')
               OR has_column_privilege(r, format('%I.%I',c.table_schema,c.table_name),c.column_name,'UPDATE')
               OR has_column_privilege(r, format('%I.%I',c.table_schema,c.table_name),c.column_name,'REFERENCES')
             )
         )
         OR EXISTS (
           SELECT 1
           FROM pg_class c
           JOIN pg_namespace n ON n.oid=c.relnamespace
           WHERE n.nspname='public' AND c.relkind='S'
             AND (
               has_sequence_privilege(r,c.oid,'USAGE')
               OR has_sequence_privilege(r,c.oid,'SELECT')
               OR has_sequence_privilege(r,c.oid,'UPDATE')
             )
         )
         OR EXISTS (
           SELECT 1
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid=p.pronamespace
           WHERE n.nspname='public'
             AND p.prokind IN ('f','p')
             AND has_function_privilege(r,p.oid,'EXECUTE')
         ) THEN
        RAISE EXCEPTION 'Effective public-schema privilege remains for API role %', r;
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n',n.nspowner))) acl
    WHERE n.nspname='public' AND acl.grantee=0
  ) OR EXISTS (
    SELECT 1
    FROM information_schema.table_privileges
    WHERE table_schema='public' AND grantee='PUBLIC'
  ) OR EXISTS (
    SELECT 1
    FROM information_schema.column_privileges
    WHERE table_schema='public' AND grantee='PUBLIC'
  ) OR EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault(
      CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,
      c.relowner
    ))) acl
    WHERE n.nspname='public'
      AND c.relkind IN ('r','p','v','m','f','S')
      AND acl.grantee=0
  ) OR EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) acl
    WHERE n.nspname='public' AND acl.grantee=0
  ) THEN
    RAISE EXCEPTION 'PUBLIC privilege remains on an object in schema public';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    JOIN pg_temp._006_public_object_creators creator ON creator.role_oid=d.defaclrole
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    WHERE (
        (d.defaclnamespace=0 AND d.defaclobjtype='f')
        OR d.defaclnamespace='public'::regnamespace
      )
      AND (
        acl.grantee=0
        OR acl.grantee IN (
          SELECT oid FROM pg_roles
          WHERE rolname IN ('anon','authenticated','service_role','authenticator')
        )
      )
  ) THEN
    RAISE EXCEPTION 'API-role default privilege remains for a public object creator';
  END IF;
END
$$;

COMMIT;

-- Post-migration verification (read-only):
-- SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
-- FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
-- WHERE n.nspname='public' AND c.relkind='r'
-- ORDER BY c.relname;
--
-- SELECT tablename, policyname, cmd, roles
-- FROM pg_policies WHERE schemaname='public'
-- ORDER BY tablename, policyname;
-- Expected: zero rows (this app does not use Supabase Data API).
--
-- SELECT grantee, table_name, privilege_type
-- FROM information_schema.role_table_grants
-- WHERE table_schema='public'
--   AND grantee IN ('PUBLIC','anon','authenticated','service_role','authenticator')
-- ORDER BY grantee, table_name, privilege_type;
-- Expected: no rows for the listed API roles. Verify the actual Prisma role
-- separately; it must retain the required direct database privileges.
