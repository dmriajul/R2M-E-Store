#!/usr/bin/env node
/* eslint-disable no-console -- a test runner reports results on stdout */
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, "..", "migrations");
const historicalMigrations = [
  "001_enable_rls.sql",
  "002_rls_helper_functions.sql",
  "003_rls_policies_accounts.sql",
  "004_rls_policies_orders.sql",
  "005_rls_policies_catalog.sql",
];
const migration006 = await readFile(
  path.join(migrationsDir, "006_database_security_remediation.sql"),
  "utf8",
);

async function createDatabase() {
  const db = new PGlite();
  await db.exec(await readFile(path.join(here, "schema.sql"), "utf8"));
  for (const migration of historicalMigrations) {
    await db.exec(await readFile(path.join(migrationsDir, migration), "utf8"));
  }
  return db;
}

async function verifyLockdown(db) {
  const tables = await db.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE c.relrowsecurity)::int AS rls_enabled
     FROM pg_class c
     JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind='r'`,
  );
  assert.equal(tables.rows[0].rls_enabled, tables.rows[0].total);
  assert.ok(tables.rows[0].total >= 13);

  const policies = await db.query(
    `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname='public'`,
  );
  assert.equal(policies.rows[0].n, 0);

  const tableGrants = await db.query(
    `SELECT count(*)::int AS n FROM information_schema.table_privileges
     WHERE table_schema='public'
       AND grantee IN ('PUBLIC','anon','authenticated','service_role','authenticator')`,
  );
  assert.equal(tableGrants.rows[0].n, 0, "API roles retain table grants");
  const columnGrants = await db.query(
    `SELECT count(*)::int AS n FROM information_schema.column_privileges
     WHERE table_schema='public'
       AND grantee IN ('PUBLIC','anon','authenticated','service_role','authenticator')`,
  );
  assert.equal(columnGrants.rows[0].n, 0, "API roles retain column grants");

  for (const role of ["anon", "authenticated", "service_role"]) {
    const privileges = await db.query(
      `SELECT has_schema_privilege($1, 'public', 'USAGE') AS schema_usage,
              has_table_privilege($1, 'public."User"', 'SELECT') AS user_select,
              has_table_privilege($1, 'public."Order"', 'UPDATE') AS order_update,
              has_sequence_privilege($1, 'public.lockdown_probe', 'USAGE') AS sequence_usage,
              has_function_privilege($1, 'public.app_is_staff()', 'EXECUTE') AS helper_execute`,
      [role],
    );
    assert.equal(privileges.rows[0].schema_usage, false, `${role} has schema USAGE`);
    assert.equal(privileges.rows[0].user_select, false, `${role} can read User`);
    assert.equal(privileges.rows[0].order_update, false, `${role} can update orders`);
    assert.equal(privileges.rows[0].sequence_usage, false, `${role} has sequence USAGE`);
    assert.equal(privileges.rows[0].helper_execute, false, `${role} can execute helpers`);
  }

  const helperOwners = await db.query(
    `SELECT count(*)::int AS n
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     JOIN pg_roles r ON r.oid=p.proowner
     WHERE n.nspname='public' AND p.proname LIKE 'app\\_%' AND r.rolname <> 'postgres'`,
  );
  assert.equal(helperOwners.rows[0].n, 0, "SECURITY DEFINER helper owner is not postgres");

  const ownerRead = await db.query(`SELECT count(*)::int AS n FROM public."Product"`);
  assert.equal(ownerRead.rows[0].n, 0);
}

{
  const db = await createDatabase();
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO PUBLIC, anon, authenticated, service_role;
    GRANT SELECT ON TABLE public."User" TO PUBLIC;
    GRANT SELECT ("password") ON TABLE public."User" TO anon;
    GRANT UPDATE ("role") ON TABLE public."User" TO authenticated;
    CREATE SEQUENCE public.lockdown_probe;
    GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.lockdown_probe
      TO PUBLIC, anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION public.app_is_staff()
      TO PUBLIC, anon, authenticated, service_role;
  `);
  await db.exec(migration006);
  await verifyLockdown(db);
  await db.exec(migration006);
  await verifyLockdown(db);
  await db.close();
  console.log("006 lockdown and idempotency checks passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE POLICY "unreviewed_local_policy" ON public."SiteSettings"
      FOR SELECT TO anon USING (true)
  `);
  await assert.rejects(db.exec(migration006), /Unexpected policy/);
  await db.exec("ROLLBACK");

  const alert = await db.query(
    `SELECT to_regclass('public."SystemAlert"') IS NULL AS absent`,
  );
  assert.equal(alert.rows[0].absent, true, "failed migration must roll back DDL");
  const unexpected = await db.query(
    `SELECT count(*)::int AS n FROM pg_policies
     WHERE schemaname='public' AND policyname='unreviewed_local_policy'`,
  );
  assert.equal(unexpected.rows[0].n, 1, "unexpected policy must remain untouched");
  await db.close();
  console.log("006 unexpected-policy fail-closed check passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE POLICY "user_select_own_or_super_admin" ON public."SiteSettings"
      FOR SELECT TO anon USING (true)
  `);
  await assert.rejects(db.exec(migration006), /Unexpected policy/);
  await db.exec("ROLLBACK");

  const policy = await db.query(
    `SELECT count(*)::int AS n FROM pg_policies
     WHERE schemaname='public' AND tablename='SiteSettings'
       AND policyname='user_select_own_or_super_admin'`,
  );
  assert.equal(policy.rows[0].n, 1, "allowlisted policy name on wrong table must remain untouched");
  await db.close();
  console.log("006 mismatched-policy-table fail-closed check passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE SCHEMA other_schema;
    CREATE TABLE other_schema.settings (id integer);
    CREATE POLICY "user_select_own_or_super_admin" ON other_schema.settings
      FOR SELECT TO anon USING (true)
  `);
  await assert.rejects(db.exec(migration006), /Unexpected policy/);
  await db.exec("ROLLBACK");
  const policy = await db.query(
    `SELECT count(*)::int AS n FROM pg_policies
     WHERE schemaname='other_schema'
       AND policyname='user_select_own_or_super_admin'`,
  );
  assert.equal(policy.rows[0].n, 1, "allowlisted policy name in wrong schema must remain untouched");
  await db.close();
  console.log("006 mismatched-policy-schema fail-closed check passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE ROLE inherited_api_privilege NOLOGIN;
    GRANT USAGE ON SCHEMA public TO inherited_api_privilege;
    GRANT inherited_api_privilege TO anon;
  `);
  await assert.rejects(db.exec(migration006), /Unexpected membership involving a Supabase API role/);
  await db.exec("ROLLBACK");

  const alert = await db.query(
    `SELECT to_regclass('public."SystemAlert"') IS NULL AS absent`,
  );
  assert.equal(alert.rows[0].absent, true, "unexpected membership must abort before migration DDL");
  await db.close();
  console.log("006 inherited-role privilege fail-closed check passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE ROLE authenticator NOLOGIN;
    GRANT anon, authenticated, service_role TO authenticator;
    CREATE SEQUENCE public.lockdown_probe;
  `);
  await db.exec(migration006);
  await verifyLockdown(db);
  await db.close();
  console.log("006 expected authenticator memberships accepted");
}

{
  const db = await createDatabase();
  await db.exec(`
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres
      GRANT SELECT ON TABLES TO anon
  `);
  await assert.rejects(db.exec(migration006), /Unexpected global table\/sequence default ACL/);
  await db.exec("ROLLBACK");

  const alert = await db.query(
    `SELECT to_regclass('public."SystemAlert"') IS NULL AS absent`,
  );
  assert.equal(alert.rows[0].absent, true, "global default ACL guard must abort before DDL");
  await db.close();
  console.log("006 unexpected-global-default-ACL fail-closed check passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE ROLE ddl_owner NOLOGIN;
    CREATE ROLE authenticator NOLOGIN;
    GRANT anon, authenticated, service_role TO authenticator;
    GRANT USAGE, CREATE ON SCHEMA public TO ddl_owner;
    CREATE SCHEMA private_objects;
    GRANT USAGE, CREATE ON SCHEMA private_objects TO ddl_owner;
  `);
  await db.exec(migration006);
  await db.exec(`
    CREATE FUNCTION public.post_migration_postgres_fn()
      RETURNS integer LANGUAGE sql AS 'SELECT 1';
    SET ROLE ddl_owner;
    CREATE FUNCTION public.post_migration_other_owner_fn()
      RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION private_objects.post_migration_other_owner_fn()
      RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE TABLE public.post_migration_default_table (id integer);
    CREATE SEQUENCE public.post_migration_default_sequence;
    RESET ROLE;
  `);

  for (const fn of [
    "public.post_migration_postgres_fn()",
    "public.post_migration_other_owner_fn()",
    "private_objects.post_migration_other_owner_fn()",
  ]) {
    for (const role of ["anon", "authenticated", "service_role", "authenticator"]) {
      const { rows } = await db.query(
        `SELECT has_function_privilege($1, $2, 'EXECUTE') AS can_execute`,
        [role, fn],
      );
      assert.equal(rows[0].can_execute, false, `${role} can execute newly created ${fn}`);
    }
  }
  for (const role of ["anon", "authenticated", "service_role", "authenticator"]) {
    const { rows } = await db.query(
      `SELECT has_table_privilege($1, 'public.post_migration_default_table', 'SELECT')
                OR has_table_privilege($1, 'public.post_migration_default_table', 'INSERT')
                OR has_sequence_privilege($1, 'public.post_migration_default_sequence', 'USAGE')
                AS has_unintended_access`,
      [role],
    );
    assert.equal(rows[0].has_unintended_access, false, `${role} inherited a schema-specific default grant`);
  }
  await db.close();
  console.log("006 global and schema-specific function defaults passed");
}

{
  const db = await createDatabase();
  await db.exec(`
    CREATE TYPE public."AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');
    CREATE TABLE public."SystemAlert" (
      "id" text PRIMARY KEY,
      "fingerprint" text NOT NULL,
      "resolved" boolean NOT NULL DEFAULT false,
      "lastSeenAt" timestamp(3) NOT NULL
    )
  `);
  await assert.rejects(
    db.exec(migration006),
    /does not match expected Prisma columns\/defaults\/constraints/,
  );
  await db.exec("ROLLBACK");

  const columns = await db.query(
    `SELECT count(*)::int AS n FROM information_schema.columns
     WHERE table_schema='public' AND table_name='SystemAlert'`,
  );
  assert.equal(columns.rows[0].n, 4, "partial existing table must remain untouched");
  await db.close();
  console.log("006 partial-SystemAlert fail-closed check passed");
}

for (const [label, alterDefault] of [
  ["missing", `ALTER TABLE public."SystemAlert" ALTER COLUMN "count" DROP DEFAULT`],
  ["incorrect", `ALTER TABLE public."SystemAlert" ALTER COLUMN "resolved" SET DEFAULT true`],
]) {
  const db = await createDatabase();
  await db.exec(migration006);
  await db.exec(alterDefault);
  await assert.rejects(
    db.exec(migration006),
    /does not match expected Prisma columns\/defaults\/constraints/,
  );
  await db.exec("ROLLBACK");
  await db.close();
  console.log(`006 SystemAlert ${label} default fail-closed check passed`);
}
