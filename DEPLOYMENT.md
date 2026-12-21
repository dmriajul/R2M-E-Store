# Deploying Mukra 🚀

A complete, copy-pasteable runbook: from an empty GitHub repo to a live store on
your own domain. Total time on a good connection: **about 40 minutes**, most of
it waiting for Supabase and Cloudinary accounts.

> **Plan the order.** The store is database-driven: deploy with `DATABASE_URL`
> set (step 6) before announcing anything, or the storefront will show its
> maintenance state and sign-in will refuse until the database exists. Steps
> 6–9 (database, uploads, payments) can be done in any order.

---

## 1. Push to GitHub

```bash
git init                          # if this isn't a repo yet
git add -A
git commit -m "feat: Mukra storefront"
git branch -M main
git remote add origin git@github.com:<you>/mukra.git
git push -u origin main
```

Confirm the branch is green in CI-terms only after step 4 — there is no CI
workflow to configure, Vercel builds on push.

---

## 2. Connect the repo to Vercel

1. Go to <https://vercel.com/new> and pick **Import Git Repository**.
2. Choose the repo you just pushed.
3. Vercel detects the framework automatically:
   - **Framework preset:** Next.js
   - **Build command:** `npm run build` (from `vercel.json`)
   - **Output directory:** `.next`
   - **Node version:** 20.x or 22.x
4. Add at least `DATABASE_URL` (see step 6) — then click **Deploy**.

The first build takes ~2 minutes. When it finishes you get a live URL like
`https://mukra-xyz.vercel.app`. Without a database the storefront shows its
maintenance state; once `DATABASE_URL` is set it serves your real catalogue.

> **Region:** `vercel.json` pins `regions: ["sin1"]` (Singapore) — the closest
> Vercel region to Bangladesh, typically 40–70 ms faster for Dhaka shoppers than
> the default US region.

---

## 3. Add environment variables

Vercel → **Project → Settings → Environment Variables**. Add them in this order
and redeploy after each group so you can see exactly what changed:

| Order | Variable group | Effect |
| --- | --- | --- |
| 1 | `NEXT_PUBLIC_SITE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | Correct canonical URLs + secure sessions |
| 2 | `DATABASE_URL`, `DIRECT_URL` | Real data instead of the mock catalogue |
| 3 | `CLOUDINARY_*` | Uploads move from local disk to the CDN |
| 4 | `PAYMENT_*`, `SSLCOMMERZ_*` | Wallet numbers and the card gateway |
| 5 | `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAILJET_SENDER_EMAIL` | Enables authenticated admin receipt emails |
| 6 | `CRON_SECRET` | Authenticates the daily trash-retention cron (see step 6.7) |
| 7 | `UPTIMEROBOT_API_KEY` | Enables read-only monitor status in Admin → System Health |

`.env.production.example` in the repo has every key with comments — copy it into
the Vercel UI field by field.

Generate the auth secret with:

```bash
openssl rand -base64 32
```

---

## 4. Deploy

Every push to `main` deploys automatically. To deploy a branch manually:

```bash
npx vercel --prod            # or: npx vercel for a preview
```

**Post-deploy smoke test** — five minutes, catches 95% of configuration drift:

```bash
BASE=https://your-domain.com
for p in / /shop /faq /shipping /returns /terms /privacy /login /register /sitemap.xml /robots.txt; do
  printf "%-16s %s\n" "$p" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE$p")"
done
curl -s "$BASE/api/health"                      # mode, database, cloudinary, payments
curl -s "$BASE/manifest.json" | head -5         # PWA manifest
curl -s "$BASE/robots.txt"                      # sitemap line present
```

Expect `200` everywhere and `/admin` and `/dashboard` returning `307` → `/login`
when signed out. `"database":"unconfigured"` means step 6 is still to do.

---

## 5. Connect your domain

1. Vercel → **Project → Settings → Domains → Add**.
2. Enter `mukra.shop` and `www.mukra.shop`.
3. At your registrar (Namecheap / GoDaddy / Cloudflare DNS):

   | Type | Name | Value |
   | --- | --- | --- |
   | `A` | `@` | `76.76.21.21` |
   | `CNAME` | `www` | `cname.vercel-dns.com` |

4. Wait for the certificate (usually under a minute), then set the primary
   domain in Vercel and make sure `www` redirects to it.
5. Update `NEXTAUTH_URL` and `NEXT_PUBLIC_SITE_URL` to `https://mukra.shop`
   and redeploy — otherwise canonicals and auth callbacks still point at the
   `.vercel.app` host.

---

## 6. Set up Supabase (database)

1. Create a project at <https://supabase.com/dashboard> — pick **Singapore**
   (`ap-southeast-1`) to match the Vercel region.
2. **Project Settings → Database → Connection string → URI** and copy both:
   - **Connection pooling** (port `6543`) → `DATABASE_URL`
   - **Direct connection** (port `5432`) → `DIRECT_URL`
3. Append `?pgbouncer=true&connection_limit=1` to the pooled URL.
4. Locally, put both in `.env`, then push the schema and create your admin:

```bash
npx prisma generate
npx prisma db push          # creates all 13 tables + 7 enums

# Creates exactly one SUPER_ADMIN — no demo products or customers are seeded:
ADMIN_NAME="Your Name" \
ADMIN_EMAIL="you@example.com" \
ADMIN_PASSWORD="a-long-random-password" \
npm run db:seed
```

5. Add the same two values in Vercel, redeploy, and check:

```bash
curl -s https://your-domain.com/api/health
# { "mode": "production", "database": "connected", ... }
```

6. **Review database security separately.** Migrations `001`–`005` are
   historical PostgREST/JWT policy scripts; do not apply them as a production
   setup sequence or replay them after migration 006. Migration 006 intentionally
   locks down Supabase Data API access, including the public catalogue.
   Application access then depends on the actual Prisma role configured by
   `DATABASE_URL`, its effective privileges, table ownership, and RLS bypass
   status; do not assume it is the table owner. Follow
   [supabase/README.md](./supabase/README.md), verify the role and external
   `service_role` consumers, and test in disposable and staging databases.
   Production SQL requires separate explicit owner approval.

7. **Authenticate the trash-retention cron (`CRON_SECRET`).** Moving an account
   to *Staff & Roles → Trash* only stamps `User.deletedAt`; the daily cron at
   `/api/cron/purge-trash` is what deletes it for good once the retention window
   has passed. Set `CRON_SECRET` in Vercel (**Project → Settings → Environment
   Variables**, Production) — generate one with:

```bash
openssl rand -base64 32
```

   `vercel.json` holds the schedule (`0 3 * * *`, daily at 03:00) and Vercel Cron
   sends the secret as `Authorization: Bearer $CRON_SECRET`. **Without it the
   route answers `401` on every run.** That is fail-closed and safe — nothing is
   deleted by a stranger — but the trash then never empties on its own, and the
   401 is visible in Vercel → Deployments → Cron Jobs. Confirm by hand:

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" https://mukra.shop/api/cron/purge-trash
```

   A healthy run answers `200` with `{ "ok": true, "purged": …, "skipped": … }`;
   accounts that still hold an order or a review are counted as `skipped` and kept.

8. **Connect UptimeRobot (read-only).** Add `UPTIMEROBOT_API_KEY` to Vercel
   Production Environment Variables and redeploy. Use a read-only API key from
   UptimeRobot → Integrations & API → API. The Admin → System Health card reads
   monitor names, URLs, statuses and uptime ratios server-side; the key is never
   sent to the browser. The integration uses the current v3 API and falls back
   to the legacy v2 `getMonitors` endpoint for existing v2 read-only keys.
   Results are cached for about one minute. No monitor is created, edited or
   deleted by this integration.

Sign in with the email and password you passed to `npm run db:seed`, then add
your real products under **Admin → Products → Add Product** (the full walkthrough
is in [docs/PRODUCTION_CATALOGUE.md](./docs/PRODUCTION_CATALOGUE.md)). The
database starts empty by design — no demo products, orders or customers are
created for you.

---

## 7. Set up Cloudinary (console images)

1. Create a free account at <https://cloudinary.com>.
2. **Settings → API Keys** (or **Dashboard → Product Environment Credentials**)
   → copy the cloud name, API key and API secret into `CLOUDINARY_CLOUD_NAME`,
   `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (server-only — never
   `NEXT_PUBLIC_`).
3. Redeploy. Console uploads (`POST /api/admin/upload`) now go to
   `mukra/products`, `mukra/categories` and `mukra/banners` (JPG/PNG/WebP/AVIF,
   ≤5 MB, stored ≤1920px wide) and are delivered from `res.cloudinary.com` as
   `f_auto,q_auto,w_{width},c_limit` srcsets (AVIF/WebP per browser).
4. Run `npx prisma db push` once — it adds the nullable `Category.image`
   column (see README → *Image uploads (Cloudinary)*).
5. Optional: Cloudinary → **Settings → Optimization** → enable *Auto format* and
   *Auto quality* so assets referenced outside the app get the same treatment.

Without these keys the app stores uploads in `.uploads/` and serves them through
`/uploads/…` — fine for a self-hosted preview, but **Vercel's filesystem is
read-only**, so console uploads answer 503 there until the keys are set. Vercel
also caps request bodies at 4.5 MB, slightly below the 5 MB upload limit.

---

## 8. Run `prisma db push` on every schema change

Locally, after editing `prisma/schema.prisma`:

```bash
npx prisma db push && npm run db:seed
```

For a team, switch to migrations instead:

```bash
npx prisma migrate dev --name add_wishlist_table   # local
npx prisma migrate deploy                          # in CI / Vercel build
```

---

## 9. Seed and go live ✅

Final checklist before announcing:

- [ ] `DATABASE_URL` + `DIRECT_URL` set in Vercel, `/api/health` shows
      `"database":"connected"`
- [ ] `NEXTAUTH_SECRET` set to a fresh 32-byte random string, `NEXTAUTH_URL`
      points at the real domain
- [ ] Admin password stored somewhere safe (it was set via `ADMIN_PASSWORD` when seeding)
- [ ] `CRON_SECRET` set in Vercel and the cron answers `200` — without it
      `/api/cron/purge-trash` returns `401` on every run and the Trash never
      empties on its own:
      `curl -i -H "Authorization: Bearer $CRON_SECRET" https://mukra.shop/api/cron/purge-trash`
- [ ] Cloudinary keys set; one test upload round-trips through the admin console
- [ ] Wallet numbers in `PAYMENT_*` match the accounts you actually check
- [ ] `mukra.shop` + `www` resolve with a valid certificate
- [ ] `https://mukra.shop/sitemap.xml` and `/robots.txt` respond, and the
      sitemap is submitted in Google Search Console
- [ ] Share a product link in WhatsApp — the OG card should show the gold "LL"
      artwork
- [ ] Install the PWA on a phone (Share → *Add to Home Screen*) and confirm the
      gold icon appears

Then post the launch 🎉

---

## Optional extras

### Service worker (offline support)

The PWA ships with a manifest, icons and install metadata — enough to be
installable. Offline caching is intentionally **not** enabled, because a stale
service worker is the fastest way to serve yesterday's prices. When you want it:

```bash
npm i -D @ducanh2912/next-pwa
```

```ts
// next.config.ts
import withPWA from "@ducanh2912/next-pwa";

export default withPWA({
  dest: "public",
  cacheOnFrontEndNav: true,
  workboxOptions: {
    // network-first for /api, stale-while-revalidate for product pages
  },
})(nextConfig);
```

Then point offline navigations at the page that already exists at `/offline`.

### Self-hosting the standalone build

`next.config.ts` sets `output: "standalone"`, so a VPS or Docker image only has to
ship the traced server bundle:

```bash
npm run build
cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
PORT=3000 HOSTNAME=0.0.0.0 node .next/standalone/server.js
```

`npm run start` also works locally, it just warns that the standalone output is
the production entry point. Remember `NEXTAUTH_URL` and `NEXT_PUBLIC_SITE_URL`
must match the public origin, and keep `public/` next to `server.js` so the
manifest, icons and static assets resolve.

### Error monitoring

`app/error.tsx` logs to the console. Add Sentry with
`npx @sentry/wizard@latest -i nextjs` and forward `error.digest` alongside it.

### Analytics

Vercel Analytics (`@vercel/analytics`) or Plausible — both are a two-line
change in `app/layout.tsx`. The console's own analytics page is mocked data and
is clearly labelled as such.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `PrismaClientInitializationError` in logs | `DATABASE_URL` missing/incorrect, or the pooled URL is missing `?pgbouncer=true` |
| "We'll be right back" maintenance page on `/`, `/shop` or `/product/…` | The catalogue database could not be reached. Check `/api/ready` (`database: "unconfigured"` means env vars are missing — add `DATABASE_URL` etc. and redeploy) and Supabase status. The store never falls back to sample products. |
| Sign-in loops back to `/login` | `NEXTAUTH_URL` doesn't match the deployed domain, or `NEXTAUTH_SECRET` changed between deploys |
| Uploads vanish after a while | Cloudinary keys not set — local uploads live on the ephemeral filesystem |
| Canonical URLs point at `localhost` | `NEXT_PUBLIC_SITE_URL` not set in Vercel |
| OG image shows the old generic card | Share caches — re-scrape in the [Facebook debugger](https://developers.facebook.com/tools/debug/) |
| `prisma generate` / `PrismaClient did not initialize yet` | The build now runs `prisma generate` automatically (npm blocks `@prisma/client`'s install script by default, so a plain `npm install` no longer generates the client). Keep `prisma` in `dependencies`, and set `DATABASE_URL` before the build if you use `prisma migrate deploy` |
