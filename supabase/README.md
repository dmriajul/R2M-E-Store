# Supabase database security

## Architecture and intended access

The repository's application path is Next.js server code using Prisma and
NextAuth. It does not use Supabase Auth or the Supabase Data API. Migration 006
therefore takes a fail-closed approach: it enables RLS, removes the legacy
PostgREST policies, and revokes `PUBLIC`, `anon`, `authenticated`,
`service_role`, and `authenticator` access to the `public` schema objects.
Prisma must connect with a verified database role that owns the tables or has
the privileges and `BYPASSRLS` status required by the app. The repository does
not establish which role is configured in the deployed `DATABASE_URL`.

| Database role | Intended access after 006 | Enforcement |
|---|---|---|
| `anon` | No `public` schema or application-table access | Schema/table/column/sequence/function grants revoked; RLS enabled; no policies |
| `authenticated` | No `public` schema or application-table access | Same as `anon`; the app uses NextAuth, not Supabase Auth |
| `service_role` | No access granted by this migration | Existing direct grants are revoked; verify no external trusted service depends on them |
| `authenticator` | No direct `public` access; membership alone is not an application authorization design | Schema/object grants revoked; its API roles have no access |
| Application database role | Server-side Prisma operations actually used by the app | Must be separately verified; owner or deliberate `BYPASSRLS` role is required for the current no-policy posture |
| `postgres` | Migration/operator access | Privileged owner role; never use as an application role unless that is the verified, approved deployment configuration |

All Prisma models remain server-side only. Migration 006 intentionally grants
no table-level CRUD rights to API roles. If the application actually uses a
non-owner, non-`BYPASSRLS` Prisma role, do not apply 006 until a dedicated,
least-privilege app-role design is reviewed and tested. Likewise, do not apply
it if any external service depends on `service_role` table access without first
reviewing that dependency.

## Migration history and safety

`001`–`005` are historical policy migrations, not proof of production state.
An empty `public."_prisma_migrations"` table does **not** show whether Supabase
CLI migrations or manually-run SQL were applied. Verify migration history,
policies, grants, table owners, and the actual Prisma role with read-only
catalog queries before planning a change.

`006_database_security_remediation.sql` is a corrective migration. It:

- enables RLS on regular tables in `public`;
- creates `SystemAlert` if absent and rejects an existing table with mismatched
  column types/nullability, Prisma defaults, check-constraint definitions, or
  index definitions;
- recognizes and removes the known legacy policies, but aborts the transaction
  if a policy name is unexpected or an allowlisted name is attached to the
  wrong table;
- removes API-role schema, table, column, sequence, and function privileges;
- rejects unexpected API-role memberships while preserving the expected
  `authenticator` memberships to `anon`, `authenticated`, and `service_role`;
- adjusts schema-scoped table/sequence/function defaults and global function
  defaults for every current role that can create objects in `public`, not only
  `postgres`. Global function defaults affect functions those owners create in
  other schemas too. It aborts on unexpected global table/sequence ACLs that
  could restore API access;
- does not modify customer/order/product/user rows or delivery-phone columns.

The migration is forward-only. Its grants are revoked before `COMMIT`, so the
temporary legacy-policy setup inside the transaction is not externally
visible. Do not replay `001`–`005` after 006: those historical files recreate
the PostgREST surface that 006 intentionally removes.

### Required sequence (staging first)

1. Review `006_database_security_remediation.sql` and run its read-only
   preflight queries against the intended database.
2. Confirm the migration executor owns the affected objects and the actual
   Prisma database role will retain access. Confirm there are no unreviewed
   policies and no trusted workload relies on the revoked API-role grants.
3. Apply 006 only to an isolated disposable database, then to staging after
   approval. Do not use production credentials for local tests.
4. Run the verification queries below and application smoke tests using the
   same database-role configuration intended for deployment.
5. Production execution requires separate owner approval. Do not run this file
   from `prisma db push` or as an automatic deployment step.

### Read-only verification queries

Every regular public table should have RLS enabled:

```sql
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;
```

The application has no PostgREST policies; expected result is zero rows:

```sql
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public';
```

Check effective API-role access (all checks should be false):

```sql
SELECT role_name,
       has_schema_privilege(role_name, 'public', 'USAGE') AS schema_usage,
       has_table_privilege(role_name, 'public."User"', 'SELECT') AS user_select,
       has_table_privilege(role_name, 'public."Order"', 'UPDATE') AS order_update
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS roles(role_name);
```

Also verify the actual Prisma `session_user`/`current_user`, table ownership,
and effective privileges with a sanitized read-only query. Do not print or
share connection strings or secrets.

PostgREST requests should be denied by the schema/privilege layer if the
`public` schema is exposed through the Data API. The exact HTTP response depends
on the project's API configuration and PostgREST version; do not treat an empty
successful result as proof of lockdown. The public catalogue is intentionally
unavailable through PostgREST; the storefront serves it through server-side
Prisma. Database catalogue access is a separate PostgreSQL privilege path and
must be verified using the actual database role, not inferred from PostgREST
responses.

## Tests

The historical suite documents the old 001–005 behavior; it is not the desired
post-006 policy model. The 006 suite validates the final migration and
idempotency, allowlisted policy-name/table conflicts, inherited memberships,
global and schema-specific future-function defaults, and missing/incorrect
SystemAlert defaults:

```powershell
node supabase\tests\rls.test.mjs
node supabase\tests\006_database_api_lockdown.test.mjs
```

Both use PGlite and a throwaway in-memory database. They do not prove the
deployed Supabase roles, migration history, Data API configuration, or
production grants. Run the app's auth, checkout, order, admin, and health
smoke tests in an isolated staging environment using the intended Prisma role.

## Rollback

There is no safe generic rollback. The previous `rollback_rls.sql` granted
`ALL` on `User` to `anon`/`authenticated` and disabled RLS. It has been replaced
with a guard that intentionally raises an error and makes no changes. Keep the
lockdown in place and fix a verified app-role/configuration problem forward.
Do not drop `SystemAlert` data as rollback.

## Ongoing maintenance

- Review table owner and effective grants whenever Prisma connection pooling
  or deployment roles change.
- A new role later granted `CREATE` on `public` is not included in the set of
  object creators captured during the last run. Review its memberships and
  rerun the reviewed migration/default-privilege controls before it creates
  objects. Global function EXECUTE defaults are intentionally changed for
  current `public` object creators across schemas; review any trusted function
  callers that rely on implicit PUBLIC execution.
- Do not add `FORCE ROW LEVEL SECURITY` or API grants without testing the
  actual Prisma role and reviewing each table's authorization requirements.
- Do not expose a `service_role` key in a browser.
