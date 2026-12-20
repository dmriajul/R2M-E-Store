-- ============================================================================
-- 006_database_security_remediation.sql
-- ============================================================================
-- Purpose:
--   Corrective, additive migration for the current MUKRA database state.
--   001-005 may not have been applied; public migration history is empty.
--   This file is standalone and is safe to re-run.
--
-- Preconditions:
--   * Run as the database owner / migration role (normally postgres).
--   * The application tables in schema.prisma may exist.
--   * No live application writes are required during this migration.
--   * Owner approval is explicitly required before production execution.
--   * PostgreSQL 15+ or the Supabase PostgreSQL version is assumed.
--
-- Scope:
--   * Enables RLS on every regular public table, including new/previously
--     uncovered tables, while leaving the internal migration table owner-only.
--   * Recreates the PostgREST ownership/helper functions and canonical policies.
--   * Removes accidental anon/authenticated table-level grants and grants only
--     the columns/operations intended by supabase/migrations/003-005.
--   * Restricts service_role and owner access only as stated in the access matrix.
--   * Creates SystemAlert idempotently if absent.
--   * Does NOT change Address.phone or Order.shippingPhone.
--   * Does NOT change customer, order, product, user or alert data.
--
-- Execution order:
--   1. Run and resolve all read-only preflight queries in this file.
--   2. Apply 006 on staging.
--   3. Run the post-migration verification queries.
--   4. Deploy no Prisma schema/data change unless that staging run passes.
--   5. Apply this file to production only after explicit owner approval.
--
-- Data-loss assessment:
--   No application data is updated or deleted. Policies/grants/alert objects
--   are metadata changes. RLS may hide data from non-owner API roles until
--   policies are verified.
--
-- Rollback:
--   Use supabase/rollback_rls.sql, then run SystemAlert rollback ONLY if the
--   table was newly created and no alert history is needed.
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
--     AND grantee IN ('anon','authenticated','service_role','postgres')
--   ORDER BY grantee, table_name, privilege_type;
--
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Create Supabase API roles if absent (plain-Postgres/local-test compatibility).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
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

-- 3. Canonical JWT-cuid helpers. The Next.js app uses NextAuth/JWT and Prisma;
--    these helpers only govern any future/supplementary PostgREST access.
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

-- 4. Remove API table privileges from every public table first. service_role
--    is granted separately below because it is a trusted server-side role.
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
    FOREACH r IN ARRAY ARRAY['anon','authenticated']
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t.relname, r);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t.relname);
    END IF;
  END LOOP;
END
$$;

-- 5. Canonical policies. Existing 003-005 policy names are dropped/recreated
--    so this migration is standalone and idempotent.
DO $$
DECLARE
  policies text[] := ARRAY[
    'user_select_own_or_super_admin','user_update_super_admin',
    'address_select_own_or_staff','address_insert_own','address_update_own','address_delete_own',
    'wishlist_select_own','wishlist_insert_own','wishlist_update_own','wishlist_delete_own',
    'order_select_own_or_support','order_update_support','order_update_staff',
    'order_item_select_own_or_staff',
    'return_select_own_or_support','return_insert_own','return_update_support',
    'review_select_public','review_insert_verified_buyer','review_update_own_author','review_delete_staff',
    'coupon_select_active_or_super_admin','coupon_insert_super_admin','coupon_update_super_admin','coupon_delete_super_admin',
    'variant_select_public','variant_insert_staff','variant_update_staff','variant_delete_staff',
    'product_select_public','product_insert_staff','product_update_staff','product_delete_staff',
    'category_select_public','category_insert_staff','category_update_staff','category_delete_staff',
    'site_settings_select_public','site_settings_insert_staff','site_settings_update_staff','site_settings_delete_staff',
    'theme_settings_select_public','theme_settings_insert_staff','theme_settings_update_staff','theme_settings_delete_staff'
  ];
  p text;
  tbl text;
  policy_record record;
BEGIN
  FOR policy_record IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname='public'
  LOOP
    tbl := policy_record.tablename;
    FOREACH p IN ARRAY policies
    LOOP
      IF policy_record.policyname = p THEN
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', p, tbl);
      END IF;
    END LOOP;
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

CREATE UNIQUE INDEX IF NOT EXISTS "SystemAlert_fingerprint_key"
  ON public."SystemAlert"("fingerprint");
CREATE INDEX IF NOT EXISTS "SystemAlert_resolved_lastSeenAt_idx"
  ON public."SystemAlert"("resolved","lastSeenAt");

ALTER TABLE public."SystemAlert" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."SystemAlert" FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public."SystemAlert" TO service_role;

-- 7. Secure future public table creation behavior.
--    Run for the migration owner role. Supabase/Prisma may create under another
--    owner; owners retain access and are deliberately not allowed to alter this.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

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
--
-- SELECT grantee, table_name, privilege_type
-- FROM information_schema.role_table_grants
-- WHERE table_schema='public'
--   AND grantee IN ('anon','authenticated','service_role','postgres')
-- ORDER BY grantee, table_name, privilege_type;
