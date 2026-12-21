-- Retired legacy rollback script.
--
-- The previous version granted ALL privileges on public."User" to anon and
-- authenticated, then disabled RLS. That is not a safe rollback for this
-- server-side Prisma application and could expose customer data.
--
-- Migration 006 is forward-only. Keep the lockdown in place and fix a verified
-- Prisma-role/configuration problem forward. Do not drop SystemAlert history.
--
-- This guard intentionally aborts if an operator runs the legacy file.
DO $$
BEGIN
  RAISE EXCEPTION
    'Unsafe RLS rollback retired: this script makes no changes. Use a reviewed forward migration instead.';
END
$$;
