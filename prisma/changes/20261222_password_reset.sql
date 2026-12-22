-- Additive change for an EXISTING MUKRA database: password reset links.
-- Run it in the Supabase SQL Editor BEFORE deploying the matching app build.
-- It creates one new table. It changes no existing table or row, and it is
-- safe to run more than once.
--
-- The foreign key needs a brief lock on "User". If the lock is not free within
-- 5 seconds the script stops without changing anything; run it again.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public."PasswordResetToken" (
  "id"        TEXT         NOT NULL,
  "userId"    TEXT         NOT NULL,
  "tokenHash" TEXT         NOT NULL,
  "expires"   TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PasswordResetToken_tokenHash_key"
  ON public."PasswordResetToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "PasswordResetToken_userId_idx"
  ON public."PasswordResetToken"("userId");

-- Server-only table: the app connects as the table owner, which bypasses RLS.
-- No policies and no API role grants, so Supabase's public API cannot reach it.
ALTER TABLE public."PasswordResetToken" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."PasswordResetToken"
  FROM PUBLIC, anon, authenticated, service_role, authenticator;
COMMIT;
