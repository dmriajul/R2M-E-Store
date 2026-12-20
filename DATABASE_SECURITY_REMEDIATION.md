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
  production baseline. The repository's 001-005 scripts are therefore not evidenced as applied.
- Existing 001-005 scripts do not add all missing table/column grants and do not cover every
  public table.
- The 001-005 policy model is PostgREST/JWT-oriented. The Next.js app itself is server-side
  Prisma/NextAuth and is not a Supabase Auth browser client.

## Current production root cause

1. `_prisma_migrations` has zero records, so 001-005 should not be assumed applied.
2. RLS is enabled only on `GoogleIdentity` and `ThemeSettings`; the remaining public tables have
   no RLS in the supplied baseline.
3. Only `postgres` table/column grants were returned. `anon`, `authenticated`, and `service_role`
   effective public-table access did not pass the tested privilege checks.
4. `service_role` and `postgres` bypass RLS, but application role/owner identity was not verified
   from the repository alone.
5. `SystemAlert` and `AlertSeverity` are absent.

## Prepared change

- Added `supabase/migrations/006_database_security_remediation.sql`.
- It is standalone, idempotent, creates or corrects RLS/helper/policy/grant objects, and creates
  `SystemAlert` only if absent.
- It changes no application row values and does not alter delivery-phone nullability.

## Phone drift recommendation

Do not change the database now. Current Prisma and application code support nullable delivery
phone fields, but the supplied production findings do not establish whether existing rows contain
NULL or empty values. The existing `20261207_optional_delivery_phone.sql` is therefore a separate
post-preflight change, not an immediate Security Migration 006 requirement.

## Access matrix

| Role | Application tables | Required access | Enforcement |
|---|---|---|---|
| `anon` | Public catalogue and public/limited policies | Public catalogue read; personal tables denied | RLS + explicit grants/policies |
| `authenticated` | Own account/orders/addresses/wishlist/returns/reviews | Row/operation-specific access | RLS + explicit grants/policies |
| `service_role` | All public tables | Trusted server/job access | Bypass RLS; table/grant access remains explicit |
| `authenticator` | No table privileges expected | API role membership only | Membership does not grant table access |
| application database role | All required Prisma models | Full server-side CRUD needed by application flows | Prefer least-privileged app role; owner bypass only if app intentionally owns tables |
| `postgres` | All public tables | Migration/operator access | Bypass RLS; privileged role only for migrations/admin |

The repository does not prove which role owns or is used by Prisma. `DATABASE_URL` may be a
pooled Supabase user/role. Confirm it using read-only role/owner queries before approving
production migration. RLS and PostgREST grants are not used by server-side Prisma on an owner
role, but they remain a required control for every Supabase API role and future clients.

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
- Existing disposable RLS suite passed: 103 tests, 0 failures.
- `006_database_security_remediation.sql` applied twice successfully against PGlite
  throwaway PostgreSQL (idempotency and SQL syntax check).
- `npx prisma generate` could not complete because the Windows query-engine DLL was locked;
  no production credential or database was used.
- TypeScript check found existing test-fixture typing issues unrelated to this migration.
- Full lint found generated Playwright trace artifacts under `test-results/`; it does not provide
  a clean repository-wide lint baseline.
- No `psql`, Docker, or production credential is available in this environment.

For the SQL migration, use only a disposable PostgreSQL/Supabase database. Apply 001 through 006
only in a throwaway environment and run the verification queries. Never use `DATABASE_URL` from
the production environment.

## Production execution — STOP after preparation

No SQL, migration, commit, push, merge, or deployment is authorized by this report.

Approval must include:

1. The exact staging database used.
2. Confirmation that read-only preflight reported no unexpected objects/data.
3. Confirmation of the application database role/owner.
4. Confirmation that checkout/auth/admin/System Health smoke tests passed.
5. Explicit approval to execute `006_database_security_remediation.sql`.
