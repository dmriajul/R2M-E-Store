# MUKRA Database Security Remediation

Status: prepared for manual review; no production database or deployment change has been made.

## Confirmed repository findings

- The current Prisma schema declares `Address.phone` and `Order.shippingPhone` nullable with `String?`.
- Checkout, saved-address, order API and admin reads accept null or blank delivery phones.
- The application writes an empty string for blank checkout phones, so existing NOT NULL
  constraints remain compatible until the separate optional-phone migration is approved.
- `/admin/alerts` and its resolve Server Action require `system:read`, which is restricted to
  `SUPER_ADMIN`.
- System alert writes are fail-safe and the reader handles P2021 as `not_initialised`.
- Supabase migration history is not represented by `_prisma_migrations` records in the known
  production baseline. This does not establish whether Supabase CLI migrations or manually-run
  SQL were applied; repository migration history remains unverified.
- Existing 001-005 scripts do not add all missing table/column grants and do not cover every
  public table.
- The 001-005 policy model is PostgREST/JWT-oriented. The Next.js app itself is server-side
  Prisma/NextAuth and is not a Supabase Auth browser client.

## Read-only production baseline (root cause unverified)

1. `_prisma_migrations` has zero records. This is not evidence that Supabase CLI migrations or
   manually-run SQL were not applied.
2. RLS is enabled only on `GoogleIdentity` and `ThemeSettings`; the remaining public tables have
   no RLS in the supplied baseline.
3. Only `postgres` table/column grants were returned. `anon`, `authenticated`, and `service_role`
   effective public-table access did not pass the tested privilege checks.
4. `service_role` and `postgres` bypass RLS, but application role/owner identity was not verified
   from the repository alone.
5. `SystemAlert` and `AlertSeverity` are absent.

## Potential risks

- Migration 006 intentionally removes `service_role`, `anon`, and
  `authenticated` access and intentionally locks down the Supabase Data API.
  The storefront catalogue will not be available through PostgREST; it is
  served through server-side Prisma. An external workload relying on revoked
  grants must be identified before staging approval.
- The server-side Prisma application will fail if its runtime role is neither
  the table owner nor a suitably granted `BYPASSRLS` role. That runtime role is
  not available from repository source.
- Reapplying historical migrations 001–005 after 006 would restore legacy
  PostgREST policies/grants; do not replay them on a database using 006.

## Not verified

- No current production connection or query was made during this remediation.
  The supplied catalog snapshot, effective grants, migration state, API exposure,
  function ownership, and role memberships were not rechecked against production.
- An empty `_prisma_migrations` table does not prove whether Supabase CLI
  migrations or manually-run SQL were applied.
- The deployed Prisma role, external `service_role` consumers, and actual
  PostgREST-exposed schemas remain unknown; verify with sanitized read-only
  checks and staging before requesting production approval.
- Whether existing production `Address.phone` or `Order.shippingPhone` values
  contain NULL or empty strings remains unknown.

## Prepared change

- Added `supabase/migrations/006_database_security_remediation.sql`.
- It is idempotent and creates `SystemAlert` only if absent; an existing table with mismatched
  columns, Prisma defaults, constraints, or indexes causes a safe abort. It
  removes allowlisted policies only from their expected schema/table and aborts
  on mismatched or unreviewed policies.
- It rejects unexpected memberships involving API roles, allowing only the
  expected `authenticator` membership in `anon`, `authenticated`, and
  `service_role`. It checks effective privileges after revokes, not just direct
  ACL entries.
- It adjusts schema-scoped table/sequence/function defaults and global function
  defaults for every current role with `CREATE` on `public`, not only
  `postgres`. Since PostgreSQL function defaults are global, this affects
  functions created by those roles in other schemas too. Unexpected global
  PUBLIC/API table or sequence defaults abort the transaction.
- The application has no repository evidence of Supabase Data API usage.
  Migration 006 grants no API-role access; Prisma access depends on the actual
  `DATABASE_URL` role, ownership, effective grants, and RLS bypass status.
- `supabase/rollback_rls.sql` now fails closed without changing the database; the previous script
  could grant full `User` access and disable RLS.
- It changes no application row values and does not alter delivery-phone nullability.

## Phone drift recommendation

Do not change the database now. Current Prisma and application code support nullable delivery
phone fields, but the supplied production findings do not establish whether existing rows contain
NULL or empty values. The existing `20261207_optional_delivery_phone.sql` is therefore a separate
post-preflight change, not an immediate Security Migration 006 requirement.

## Access matrix

| Role | Application tables | Required access | Enforcement |
|---|---|---|---|
| `anon` | None | No schema/object access; catalogue is server-served | Grants revoked; RLS enabled; no policies |
| `authenticated` | None | No schema/object access; app identity is NextAuth | Grants revoked; RLS enabled; no policies |
| `service_role` | None granted by 006 | No app use found in repository; verify any external workload before apply | Existing direct grants revoked; do not assume the role is unused |
| `authenticator` | No direct table access | API role-switching only; membership itself is not authorization | Schema/object grants revoked; member roles receive no API access |
| application database role | Prisma-backed models used by server workflows | Operations required by storefront, checkout, account, admin, and background flows | Must be verified as table owner or a deliberate `BYPASSRLS` role; 006 does not provision it |
| `postgres` | Migration/operator access | Privileged maintenance | `BYPASSRLS`; not assumed to be Prisma's configured role |

The repository does not prove which role owns or is used by Prisma, whether PostgREST is enabled,
or whether external jobs depend on `service_role`. Confirm all three using sanitized, read-only
checks before approving a production migration. The existing production grant snapshot is not a
complete security assessment.

## Testing and validation

Run locally:

```powershell
npx prisma validate
npx prisma generate
npm run lint
npm test
```

Completed:

- `npx prisma validate` passed.
- Focused SystemAlert and delivery-phone tests passed: 32 tests, 0 failures.
- Updated historical 001–005 disposable RLS suite passed: 104 tests, 0 failures. Its assertions
  document legacy behavior only; it is not the expected post-006 policy model.
- Updated 006 disposable PGlite suite passed: lockdown and idempotent
  re-application; mismatched policy-name/table rejection; inherited-role
  membership rejection and expected authenticator memberships; future
  function defaults for `postgres` and another public-schema creator in both
  public and a separate schema; unexpected global table/sequence default ACL;
  and partial SystemAlert plus missing/incorrect-default fail-closed tests.
- `git diff --check` passed.
- `npx prisma generate` could not complete because the Windows query-engine DLL was locked;
  no production credential or database was used.
- TypeScript check found existing test-fixture typing issues unrelated to this migration.
- Full lint found generated Playwright trace artifacts under `test-results/`; it does not provide
  a clean repository-wide lint baseline.
- No `psql`, Docker, or production credential is available in this environment.

PGlite validates SQL behavior against its embedded PostgreSQL engine, but it does
not validate Supabase's actual role graph, ownership and grant boundaries,
PostgREST schema exposure/HTTP behavior, deployed PostgreSQL version/extensions,
connection-pool role switching, or the real Prisma runtime role. Those remain
staging-only checks. Historical tests for 001–005 do not represent the desired
post-006 posture. The exact local commands are
`node supabase/tests/rls.test.mjs` and
`node supabase/tests/006_database_api_lockdown.test.mjs`. Never use `DATABASE_URL` from the
production environment.

## Production execution — STOP after preparation

No production SQL, migration, Vercel change, or deployment is authorized by this report.

Approval must include:

1. The exact staging database used.
2. Confirmation that read-only preflight reported no unexpected objects/data.
3. Confirmation of the application database role/owner.
4. Confirmation that checkout/auth/admin/System Health smoke tests passed.
5. Explicit approval to execute `006_database_security_remediation.sql`.
