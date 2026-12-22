# Customer authentication: email + password + Google

MUKRA customers sign in with **email + password** or **Continue with Google**.
Account-level phone authentication (phone login, phone-only accounts, OTP,
SMS) has been removed. This replaces the former `docs/PHONE_AUTH_MIGRATION.md`.

## Flows

| Flow | Behaviour |
| --- | --- |
| Register | Full name, email (required), password + confirmation, terms, Turnstile. Creates a `CUSTOMER` with a bcrypt hash and emails a verification link → `/auth/verify-email-pending`. Duplicate emails get a response identical to success (no account enumeration). |
| Login | Email + password only (`/api/auth/callback/credentials`). Phone numbers fail email validation before any lookup. Turnstile, IP + account rate limiting/lockout, bcrypt and JWT sessions are unchanged. Customers need a verified email; staff/admin accounts keep their established exemption. |
| Google | `components/auth/SocialButtons.tsx` on both login and register. `lib/data/google-oauth.ts` resolves `GoogleIdentity` (provider + `sub`) first; requires Google's `email_verified`; **never** links to an existing account by email match (shows `GOOGLE_ACCOUNT_EXISTS`: sign in with email and password); a unique-constraint race re-resolves once instead of creating a duplicate. Auth.js CSRF and PKCE/OIDC checks are unchanged. |
| Verify email | Unchanged (`/api/auth/verify-email`). |
| Password reset | `/forgot-password` emails a link to `/reset-password` — see "Password reset" below. |

The session/JWT carries `id`, `name`, `email`, `role`, `emailVerified`,
`image` — no phone fields. Legacy tokens issued before this change have
`phone`/`phoneVerified` stripped on their next refresh.

## Delivery phone (not an account identifier)

`Address.phone` and `Order.shippingPhone` are kept as delivery contact data
and are **optional** (`String?` in Prisma). Checkout, the order API and saved
addresses accept a blank phone (stored as `""`); a provided checkout phone must
be a Bangladesh mobile number. Order history and admin order details keep
showing existing delivery phones.

## Google configuration

- Env (server-only): `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`. The provider is
  registered only when both are set (`lib/google-provider.ts`).
- Authorized redirect URI (Google Cloud Console → OAuth client → Web
  application), Production: `https://mukra.shop/api/auth/callback/google`.
  Add one per additional origin customers sign in on (e.g. a `www.` host or a
  secondary project domain).
- Production canonical domain: **`https://mukra.shop`**. `.env.example`,
  `.env.production.example` and the `lib/site.ts` fallback all document it.
- `AUTH_URL` / `NEXTAUTH_URL` should be the same canonical origin
  (`https://mukra.shop` in Production). When either is set, Auth.js builds the
  Google `redirect_uri` from it; otherwise it uses the request host
  (`trustHost: true`). It must match a redirect URI registered in Google Cloud
  Console exactly, or Google rejects sign-in with `redirect_uri_mismatch`.
- **Manual verification still required (not verified by code review):** the
  deployed Vercel values of `AUTH_URL`, `NEXTAUTH_URL`, `NEXT_PUBLIC_SITE_URL`
  and (if set) `TURNSTILE_ALLOWED_HOSTNAMES`, and the authorized redirect URIs
  on the Google OAuth client. Verification-email links use the same origin
  precedence (`NEXTAUTH_URL` → `AUTH_URL` → `NEXT_PUBLIC_SITE_URL` →
  `VERCEL_URL` → `lib/site.ts`).

## Password reset

- **Request:** `POST /api/auth/forgot-password` (Turnstile, per-IP limit) gives
  every valid request the same answer. The account lookup and the email happen
  after the response, so neither the answer nor its timing shows whether an
  account exists.
- **Link:** `/reset-password#token=…`, valid for 30 minutes and for one use, at
  most three per account per hour. The database stores only a SHA-256 hash.
- **Reset:** `POST /api/auth/reset-password` stores the new bcrypt hash and
  deletes every open reset link of that account.
- It works for every live account, including staff and Google-created ones. It
  does not verify the email address, and it does not end existing sessions.
- **Database:** run `prisma/changes/20261222_password_reset.sql` before
  deploying. Without the table no reset email is sent; the rest of the site is
  unaffected.

## Database changes (review-only SQL, not executed)

| File | Scope |
| --- | --- |
| `prisma/changes/20261207_remove_phone_auth.sql` | Transactional + idempotent. Drops `PhoneOtp` (IF EXISTS), the `User.phone` unique index, `User.phoneVerified` and `User.phone`. Guards `User.email` NOT NULL (aborts if any account has no email). Never touches delivery phones or `GoogleIdentity`. |
| `prisma/changes/20261207_optional_delivery_phone.sql` | `DROP NOT NULL` on `Address.phone` and `Order.shippingPhone` only. |
| `prisma/changes/20261201_email_phone_auth.sql` | **Superseded — do not apply.** Kept for history. |

Recommended order: deploy the app build first (it no longer selects
`User.phone`/`User.phoneVerified`, which fixes the Production P2022 on
Credentials sign-in), then apply the SQL through the reviewed workflow on
staging, then Production. Never `prisma db push`.
