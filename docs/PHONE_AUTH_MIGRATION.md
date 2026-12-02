# Phone Authentication — Migration, SMS & Verification Runbook

> **Status: NOT applied anywhere.** The SQL in
> `prisma/changes/20261201_email_phone_auth.sql` has never been executed.
> Nothing in this document has been applied to any database or environment.
> Everything below requires explicit approval before execution.

This runbook covers the three things an operator must do — in order — before
phone registration/login can work end-to-end:

1. [Database migration](#1-database-migration) (additive, reviewable SQL)
2. [SMS provider configuration](#2-sms-provider-configuration) (fail-closed
   until configured)
3. [End-to-end verification](#3-end-to-end-verification-required-before-claiming-it-works)

---

## 1. Database migration

**File:** `prisma/changes/20261201_email_phone_auth.sql`
**Apply with:** the deployment's reviewed SQL workflow (e.g. the Supabase SQL
editor or `psql` with a reviewed change ticket). **Never** `prisma db push`.
**When:** before deploying the app build that ships the matching Prisma
client (the new `PhoneOtp` model and nullable `User.email` are required by
that build).

### What it does

| Step | Change |
|------|--------|
| 1 | `User.email` → nullable (phone-only accounts store `NULL`, never `""`) |
| 2 | Normalises legacy `User.phone` values to the exact canonical form `lib/phone.ts` produces (`+<digits>`); anything that cannot be canonicalised becomes `NULL` |
| 2b | Fails loudly (`RAISE EXCEPTION`) if two rows normalise to the same number — resolve manually (keep the oldest account), then re-run |
| 2c | Creates `User_phone_key` unique index (Postgres ignores `NULL`s, so phone-only rows coexist; soft-deleted rows keep their number reserved) |
| 3 | Adds `User.phoneVerified` (`NULL` = never verified; only a successful OTP sets it) |
| 4 | Creates `PhoneOtp` (SHA-256 code digests only — never the code), with RLS enabled and `REVOKE … FROM PUBLIC`, same pattern as `VerificationToken`/`GoogleIdentity` |

The step-2 normalisation mirrors `normalizePhone()` one-to-one (loose shape
check → strip separators → single leading `+` → `00` prefix → Bangladesh
`01…` of **exactly** 11 digits → final `^\+[1-9][0-9]{6,14}$` or `NULL`).
That parity is locked by `tests/migration-phone-normalization.test.ts`.

### Prerequisites

- [ ] Written approval for this migration (it is additive but not auto-applied).
- [ ] A **staging** database snapshot applied and verified first — never
      Production as the first target.
- [ ] Current `User.email` / `User.phone` backup (the migration is additive;
      only `phone` values are rewritten, and only into canonical form or `NULL`).
- [ ] No application build that writes non-canonical phones is running
      against the target database.

### Manual SQL verification (run these by hand)

**Before applying — review the values that will be rewritten:**

```sql
-- Legacy-shaped numbers that step 2 will rewrite or NULL:
SELECT "id", "phone" FROM "User"
WHERE "phone" IS NOT NULL
  AND ("phone" ~ '[^+0-9]' OR "phone" LIKE '00%' OR "phone" LIKE '0%');
```

**Before applying — the duplicate guard will abort if this returns rows:**

```sql
SELECT "phone", count(*) FROM "User"
WHERE "phone" IS NOT NULL
GROUP BY "phone" HAVING count(*) > 1;
```

**After applying — must return ZERO rows (nothing non-canonical survived):**

```sql
SELECT "id", "phone" FROM "User"
WHERE "phone" IS NOT NULL AND "phone" !~ '^\+[1-9][0-9]{6,14}$';
```

**After applying — spot-check known formats converged on one value:**

```sql
-- These three legacy spellings must now be identical:
SELECT DISTINCT "phone" FROM "User"
WHERE "phone" IN ('+8801712345678', '01712345678', '008801712345678', '8801712345678');
```

**Structural checks:**

```sql
SELECT indexname FROM pg_indexes
WHERE tablename = 'User' AND indexname = 'User_phone_key';      -- exists
SELECT column_name FROM information_schema.columns
WHERE table_name = 'User' AND column_name = 'phoneVerified';   -- exists
SELECT relrowsecurity FROM pg_class WHERE relname = 'PhoneOtp'; -- t (RLS on)
```

### Rollback

The migration is additive except for the `phone` rewrite. To roll back a
staging application: drop `PhoneOtp`, drop `User_phone_key`, drop
`phoneVerified`, restore `email SET NOT NULL` — and restore `User.phone` from
the pre-migration backup (rewritten values are not reversible in place).

---

## 2. SMS provider configuration

**No SMS provider is wired into MUKRA and this repository ships no vendor
credentials.** `lib/sms.ts` is fail-closed: until an operator configures a
gateway, phone registration returns `503 SMS_UNAVAILABLE` **before any
account is created**, and the resend endpoint answers the same way — an OTP
flow must never look operational without a real provider behind it.

### Environment variables (set in Vercel — requires approval; NOT set by this work)

| Variable | Required | Value |
|----------|----------|-------|
| `SMS_PROVIDER` | yes | `generic` (the only supported adapter) |
| `SMS_WEBHOOK_URL` | yes | `https://…` endpoint you control (plain HTTP rejected except `http://localhost` dev) |
| `SMS_SENDER_ID` | no | sender label passed through to the gateway |

### Webhook contract

```
POST $SMS_WEBHOOK_URL
Content-Type: application/json

{ "to": "+8801…", "message": "Your MUKRA verification code is 123456. …", "senderId": "…" }
```

- Must answer **2xx** within 10 s; anything else is logged as a category
  only (`[sms] Gateway rejected send: HTTP <status>`) and the customer
  recovers through the resend flow.
- The message body contains the OTP — the endpoint must be your trusted
  gateway over HTTPS, never a public or third-party-logging URL.
- No vendor is implied: point it at Twilio/Robi/BulkSMSBD/your own bridge.
- Logs never contain the phone number, message body, or code.

### What is safe to say before this is configured

> Phone registration and login are implemented and tested, but **phone
> verification is not operational**: no real SMS can be sent until
> `SMS_PROVIDER` + `SMS_WEBHOOK_URL` point at a live gateway. Do not claim
> phone verification works until a real provider is configured and an OTP has
> been received and verified end-to-end on a real handset.

---

## 3. End-to-end verification (required before claiming it works)

Only after steps 1 and 2, on staging:

1. Register with a phone number → account created, SMS received.
2. Enter the code at `/auth/verify-phone-pending` → `phoneVerified` set
   (check the row: `SELECT "phoneVerified" FROM "User" WHERE "phone" = '…';`).
3. Sign in with `017…`/`+880…` + password → session issued.
4. Sign in **before** verifying → `403 PHONE_NOT_VERIFIED`, no session.
5. Wrong code ×5 → later attempts rejected; resend honours the 60 s cooldown
   and the 3/hour cap (burning codes does **not** reset the cap).
6. Duplicate registration with the same number → identical `201` generic
   response, no second account, no SMS.

Automated coverage for the same behaviours: `tests/phone-otp.test.ts`,
`tests/registration-parity.test.ts`, `tests/migration-phone-normalization.test.ts`,
and the HTTP contracts (`npm run test:auth:contracts`).

---

## Related configuration (already part of PR #53, listed for completeness)

- Google OAuth needs `AUTH_GOOGLE_ID` + `AUTH_GOOGLE_SECRET` (non-blank) in
  the environment that serves Production, and the Google Cloud redirect URI
  `https://mukra.com/api/auth/callback/google`. Without them the provider is
  simply absent and the UI shows a clear “Google sign-in is temporarily
  unavailable” message instead of navigating into a broken flow.
- Turnstile actions: `login`, `register`, `resend_verification`, `verify_phone`
  (the last one only on `POST /api/auth/phone/send`).
