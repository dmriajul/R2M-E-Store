-- LEGACY SCRIPT — superseded by supabase/migrations/006_database_security_remediation.sql
-- for the current corrective migration. Do not apply this file to production as a
-- standalone migration; 006 is idempotent and includes the complete access matrix.
--
-- Additive change for an EXISTING MUKRA database — System Health & Alerts.
-- Apply with the deployment's reviewed SQL workflow (never `prisma db push`),
-- BEFORE or together with the app build that ships the matching Prisma client.
-- This is not a fresh-database baseline; this repo has no Prisma migration history.
--
-- STATUS: PREPARED FOR REVIEW ONLY. This script has NOT been executed against
-- any database. Do NOT execute against Production without staging verification
-- and explicit approval.
--
-- Deploy order is fail-safe either way: if the app ships first, alert writes
-- fail with P2021 (table missing), are caught, and fall back to sanitized
-- Vercel Runtime Logs; /admin/alerts shows "alert storage is not initialised".
--
-- Adds:
--   1. Enum  "AlertSeverity" (INFO | WARNING | CRITICAL).
--   2. Table "SystemAlert" — one row per fixed alert code (prisma/schema.prisma).
--   3. Unique index "SystemAlert_fingerprint_key" — database-level dedup; the app
--      writes with an atomic upsert (INSERT … ON CONFLICT … DO UPDATE count+1).
--   4. Index "SystemAlert_resolved_lastSeenAt_idx" — console listing/summary.
--   5. CHECK constraints so the table can only ever hold fixed codes, a bounded
--      fixed message, a server-generated hex/UUID correlation id, counters and
--      timestamps — defence in depth against storing request/customer data.
--   6. Row Level Security ON with NO public policies, and privileges revoked from
--      PUBLIC and the Supabase API roles (`anon`, `authenticated`), so the table
--      is never readable or writable through PostgREST.
--
-- Access model: the app connects through Prisma (`DATABASE_URL`) as the table
-- OWNER (the role that applies this script — see supabase/migrations/001_enable_rls.sql).
-- Owners bypass RLS and need no GRANT. If the app uses a DIFFERENT, non-owner
-- role, set it explicitly in the SAME SQL session before running this script:
--   SET mukra.system_alert_app_role = 'your_app_role';
-- That role then receives SELECT, INSERT, UPDATE only (no DELETE/TRUNCATE) plus
-- one RLS policy scoped to that role alone (a non-owner is otherwise denied by
-- RLS). No policy is ever created for anon / authenticated / PUBLIC.
-- Do NOT add FORCE ROW LEVEL SECURITY (it would block the owner/Prisma).
--
-- Read-only preflight queries (run BEFORE applying):
--   -- a) Must return zero rows (no name collision):
--   SELECT to_regclass('"SystemAlert"') AS existing_table;
--   SELECT typname FROM pg_type WHERE typname = 'AlertSeverity';
--   -- b) Confirm which role will own the table (the app's Prisma role should match):
--   SELECT current_user, current_schema();
--
-- Post-apply verification (read-only):
--   SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'SystemAlert';
--     -- expect: true, false
--   SELECT grantee, privilege_type FROM information_schema.role_table_grants
--    WHERE table_name = 'SystemAlert' ORDER BY grantee, privilege_type;
--     -- expect: no rows for anon / authenticated / PUBLIC
--   SELECT policyname, roles FROM pg_policies WHERE tablename = 'SystemAlert';
--     -- expect: no rows (owner mode) or exactly one row for the configured app role
--
-- Rollback (ONLY after rolling back the application code first; this discards
-- recorded alert history, which holds no customer data):
--   BEGIN;
--   DROP TABLE IF EXISTS "SystemAlert";   -- also drops its indexes and policy
--   DROP TYPE IF EXISTS "AlertSeverity";
--   COMMIT;

BEGIN;

CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

CREATE TABLE "SystemAlert" (
  "id"                TEXT            NOT NULL,
  "fingerprint"       TEXT            NOT NULL,
  "module"            TEXT            NOT NULL,
  "code"              TEXT            NOT NULL,
  "severity"          "AlertSeverity" NOT NULL,
  "message"           TEXT            NOT NULL,
  "count"             INTEGER         NOT NULL DEFAULT 1,
  "firstSeenAt"       TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt"        TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastCorrelationId" TEXT,
  "resolved"          BOOLEAN         NOT NULL DEFAULT false,
  "resolvedAt"        TIMESTAMP(3),
  "resolvedById"      TEXT,
  "createdAt"         TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3)    NOT NULL,

  CONSTRAINT "SystemAlert_pkey" PRIMARY KEY ("id"),
  -- Fixed registry shapes only (lib/alert.ts): lowercase module, UPPER_SNAKE code.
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
  -- Server-generated ids only: 32 hex chars or a canonical UUID.
  CONSTRAINT "SystemAlert_correlation_format_chk"
    CHECK ("lastCorrelationId" IS NULL OR "lastCorrelationId" ~ '^([0-9a-fA-F]{32}|[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$'),
  CONSTRAINT "SystemAlert_resolver_length_chk"
    CHECK ("resolvedById" IS NULL OR char_length("resolvedById") BETWEEN 1 AND 128),
  -- Resolution state is always internally consistent (open rows carry no resolver).
  CONSTRAINT "SystemAlert_resolution_consistent_chk"
    CHECK (
      ("resolved" = true  AND "resolvedAt" IS NOT NULL)
      OR
      ("resolved" = false AND "resolvedAt" IS NULL AND "resolvedById" IS NULL)
    )
);

CREATE UNIQUE INDEX "SystemAlert_fingerprint_key" ON "SystemAlert"("fingerprint");
CREATE INDEX "SystemAlert_resolved_lastSeenAt_idx" ON "SystemAlert"("resolved", "lastSeenAt");

-- No public policies: alerts must only be accessed by the trusted server DB
-- role. Do NOT disable RLS and do NOT add FORCE ROW LEVEL SECURITY.
ALTER TABLE "SystemAlert" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "SystemAlert" FROM PUBLIC;

DO $grants$
DECLARE
  api_role text;
  app_role text := nullif(btrim(current_setting('mukra.system_alert_app_role', true)), '');
BEGIN
  -- Supabase grants new public tables to its API roles through default
  -- privileges; revoke them explicitly so PostgREST can never reach the table.
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'SystemAlert', api_role);
    END IF;
  END LOOP;

  IF app_role IS NOT NULL THEN
    IF app_role IN ('anon', 'authenticated', 'public') THEN
      RAISE EXCEPTION 'mukra.system_alert_app_role must be the server application role, not %', app_role;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
      RAISE EXCEPTION 'mukra.system_alert_app_role % does not exist', app_role;
    END IF;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'SystemAlert', app_role);
    EXECUTE format(
      'CREATE POLICY %I ON %I AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
      'SystemAlert_app_role_access', 'SystemAlert', app_role
    );
  END IF;
END
$grants$;

COMMIT;
