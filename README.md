# Mukra 👶✨

**Premium Kids Fashion E-commerce** — a dark-luxury storefront for ages 0–14,
built for Bangladesh: taka-aware shipping copy, cash on delivery, bKash / Nagad /
Rocket wallet payments, and a bilingual (English + বাংলা) help centre.

<p>
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-black?style=flat-square">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?style=flat-square">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square">
  <img alt="Tailwind v4" src="https://img.shields.io/badge/Tailwind-v4-38bdf8?style=flat-square">
  <img alt="PWA ready" src="https://img.shields.io/badge/PWA-ready-d4af37?style=flat-square">
</p>

---

## Features

- 🎨 **Dark luxury theme with high-resolution product photography** — gold-on-
  charcoal design system, touch-friendly image galleries and zoomable product
  details with graceful artwork fallbacks.
- 🛍️ **Full e-commerce flow** — shop with URL-driven filters, quick view,
  product detail, cart, multi-step checkout, order confirmation and tracking.
- 💳 **COD + bKash + Nagad + Rocket** — manual wallet payments with screenshot
  upload, admin-side verification, and SSLCommerz parked behind a "Coming soon".
- 🌐 **Bilingual (English + বাংলা)** — five legal/help documents with an instant
  language toggle, plus bilingual payment and delivery copy.
- 📱 **PWA-ready, mobile-first** — web manifest, real PNG + SVG icons, maskable
  icon, install shortcuts, and 44px touch targets throughout.
- 🔐 **Admin panel with full CRUD** — products, orders, customers, coupons and
  categories, with a payment-verification queue and printable invoices.
- 📊 **Analytics dashboard** — KPI cards with sparklines, a CSS-only revenue
  chart, bestsellers, low-stock alerts and traffic breakdowns.
- ⚡ **Next.js 15 + a 95+ Lighthouse target** — route-level code splitting, `next/font`
  self-hosted Inter, AVIF/WebP images, route-level code splitting and immutable
  cache headers for static assets.
- 🗄️ **Supabase + Prisma, database-driven end to end** — the catalogue, orders
  and accounts live in Postgres; there is no demo mode and no sample catalogue.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15.5 (App Router, React 19, Turbopack-compatible) |
| Language | TypeScript in `strict` mode (`noUnusedLocals`, `noUncheckedIndexedAccess`) |
| Styling | Tailwind CSS v4, `tw-animate-css`, CSS custom-property design tokens |
| UI primitives | shadcn/ui (new-york-v4) on the unified `radix-ui` package |
| Animation | Framer Motion (page fades, accordions, drawers, confetti) |
| Forms | React Hook Form + Zod (shared schemas, inline errors) |
| State | Zustand (`useCartStore` with `persist`, wishlist, checkout, admin, dashboard) |
| Auth | Auth.js / NextAuth v5 (credentials, JWT, bcryptjs) |
| Database | PostgreSQL via Supabase + Prisma ORM (13 models, 7 enums) |
| Uploads | Cloudinary v2 SDK, server-side only (products, categories, banners), local-disk fallback |
| Toasts | Sonner (typed icons and colours) |
| Icons | lucide-react |
| Fonts | `next/font/local` — Inter variable, latin subset, `display: swap` |

---

## Quick Start

```bash
git clone https://github.com/<you>/mukra.git
cd mukra

npm install
npm run dev            # http://localhost:3000
```

The app needs a database. Without `DATABASE_URL` the storefront routes render
their maintenance state and auth answers a real error — nothing is faked. Point
`DATABASE_URL` at a Postgres database (Supabase or otherwise), push the schema
and create the first admin, then sign in and add your products:

```bash
cp .env.example .env.local     # set DATABASE_URL to your local/staging Postgres URI
npx prisma generate            # download/generate Prisma Client (requires engine access)
npm run db:push                # create the tables ONLY on a database you own

# Bootstrap the one account the seed creates — a SUPER_ADMIN for you:
ADMIN_NAME="Your Name" \
ADMIN_EMAIL="you@example.com" \
ADMIN_PASSWORD="a-long-random-password" \
npm run db:seed
```

Prisma CLI commands load `.env.local` through `prisma.config.ts`, just like
`next dev`. Restart the dev server after changing the URL. Use a direct database
URI for schema pushes: if your application URL points at a transaction pooler,
set `DIRECT_URL` and enable `directUrl = env("DIRECT_URL")` in
`prisma/schema.prisma` before running `db:push` (or temporarily supply a direct
`DATABASE_URL` to the CLI). Never push an unreviewed schema to production.
A missing/empty URL causes the maintenance page; a malformed URL, unreachable
host, incorrect password, missing tables/columns or exhausted connection pool
is reported in the **server console** with a safe Prisma code/hint (no URI or
password). `/api/ready` probes database tables and reports only a fixed status.
A healthy database and a configured Turnstile site/secret pair are required for
registration and login, including `next dev`. See `.env.example` for local test keys. If Prisma engine downloads are blocked, run generate and
push from a network that can reach `binaries.prisma.sh`.

For the current credential audit, optional test customer setup and account report, see
[Authentication credentials audit](docs/AUTH_CREDENTIALS_AUDIT.md).
Run `npm run auth:accounts` for a masked account summary.

There are no default credentials: the seed reads `ADMIN_NAME`, `ADMIN_EMAIL`
and `ADMIN_PASSWORD` from the environment and refuses to run without them.

```bash
npm run build          # production build
npm run start          # serve the production build
npm run lint           # eslint (zero warnings)
npx tsc --noEmit       # strict type check
npm test               # node:test suite (contracts + resilience)

npm run db:push        # prisma db push      (needs DATABASE_URL)
npm run db:seed        # create the SUPER_ADMIN from ADMIN_* env vars
npm run db:studio      # browse the database
```

**Adding your real products** — sign in as the super admin at `/login`, open
**Admin → Products → Add Product** (or press `A` on the console), and fill in the
name, pricing, variants and images. Products go live the moment **Active** is
ticked; the storefront, sitemap and search pick them up on the next request.
Categories and coupons work the same way from their console pages. See
[docs/PRODUCTION_CATALOGUE.md](docs/PRODUCTION_CATALOGUE.md) for the full
walkthrough (console, seed and direct SQL).

**Identity is always the session's.** Every account-area screen reads the signed-in
person from `auth()` on the server or `useSession()` in the browser — never from a
store, `localStorage` or a mock record. Switching accounts therefore switches the
name, email, role and data everywhere at once, and every account starts from its
own genuine, empty history.

**Clearing a stuck session** — if a browser still looks signed in as someone else
(a stale cookie, or a second account in another tab), open the account menu in the
admin console and choose **Clear session & cache**. That signs you out and wipes
all cookies, `localStorage`, `sessionStorage`, Cache Storage and service workers
before dropping you on `/login?cleared=1`. Signing in and out also flushes the
in-memory account-area caches, so a new sign-in never inherits the previous
identity's data.

---

## Environment Variables

Every value is optional; each integration switches on independently.

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Production | `https://mukra.shop` | Canonical origin for metadata, sitemap, robots, OG images |
| `DATABASE_URL` | for real data | — | Supabase **pooled** Postgres URI (`?pgbouncer=true`) |
| `DIRECT_URL` | for migrations | — | Supabase direct URI used by `prisma db push` |
| `NEXTAUTH_SECRET` | Production | dev-only fallback | JWT signing key — `openssl rand -base64 32` |
| `NEXTAUTH_URL` | Production | `http://localhost:3000` | Public auth callback origin (no trailing slash) |
| `CLOUDINARY_CLOUD_NAME` | for CDN uploads (required on Vercel) | — | Cloudinary cloud name — see [Image uploads](#image-uploads-cloudinary) |
| `CLOUDINARY_API_KEY` | for CDN uploads (required on Vercel) | — | Cloudinary API key (server-only) |
| `CLOUDINARY_API_SECRET` | for CDN uploads (required on Vercel) | — | Cloudinary API secret (server-only — never `NEXT_PUBLIC_`) |
| `PAYMENT_BKASH_NUMBERS` | no | `+8801707302038,+8801954447017` | Wallet numbers shown at checkout |
| `PAYMENT_NAGAD_NUMBERS` | no | same default | Nagad receiving numbers |
| `PAYMENT_ROCKET_NUMBERS` | no | same default | Rocket receiving numbers |
| `NEXT_PUBLIC_ENABLE_SSLCOMMERZ` | no | `false` | Shows the card option ("Coming soon" while false) |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | no | — | Gateway credentials once cards go live |
| `SSLCOMMERZ_SANDBOX` | no | `true` | Sandbox vs live SSLCommerz |
| `MAILJET_API_KEY` | for admin receipt emails | — | Mailjet API key used by the authenticated resend-receipt endpoint |
| `MAILJET_SECRET_KEY` | for admin receipt emails | — | Mailjet secret key |
| `MAILJET_SENDER_EMAIL` | for admin receipt emails | — | Verified sender email address configured in Mailjet |
| `NEXT_PUBLIC_STORE_NAME` | no | `Mukra` | Brand name used in copy |
| `NEXT_PUBLIC_CURRENCY` | no | `USD` | `USD` \| `EUR` \| `GBP` \| `BDT` |
| `NEXT_PUBLIC_FREE_SHIPPING_THRESHOLD` | no | `50` | Order value that unlocks free delivery |
| `STORE_SUPPORT_EMAIL` | no | `hello@mukra.com` | Support address in emails/legal pages |
| `CRON_SECRET` | Production (cron) | — | Bearer token Vercel Cron sends to `/api/cron/purge-trash`; without it the route answers `401` in production and the trash never auto-empties |
| `UPTIMEROBOT_API_KEY` | Admin System Health (optional) | — | Server-side read-only key for live monitor status; never exposed to the browser |
| `UPTIMEROBOT_API_KEY` | Admin System Health (optional) | — | Server-side read-only API key; displays live monitor status in the admin dashboard |

Templates: [`.env.example`](./.env.example) (local) and
[`.env.production.example`](./.env.production.example) (Vercel).

---

## Database mode (the only mode)

There is no demo mode: every product, order, coupon, category and account is a
Postgres row. When the database is unreachable:

| Area | Behaviour |
| --- | --- |
| Catalogue pages | A "We'll be right back" maintenance state — never sample products |
| `/shop` with an empty catalogue | A friendly "The collection is being curated" empty state |
| `GET /api/products` | HTTP 503 JSON — "no products" and "catalogue unavailable" stay distinguishable |
| Auth / orders | Fail closed with a real error; no in-memory success is ever fabricated |
| Admin console | Empty tables with a connection notice; writes report the failure |
| Uploads | Cloudinary when the three keys are set, local `.uploads/` disk otherwise |
| Payments | Wallet numbers + manual verification; SSLCommerz only when enabled |

`GET /api/health` reports exactly which integrations are live:

```json
{ "status": "ok", "mode": "live", "database": "configured", "cloudinary": "local-disk", "sslcommerz": "disabled" }
```

## Roles & permissions (RBAC)

The console has four operator roles. The matrix lives in **`lib/rbac.ts`** as
plain data and is enforced at four points — edge middleware, the per-section
server layouts, the Server Actions and the API routes — so nothing can drift out
of sync, and the sidebar only ever shows what the role can actually open.

| Section | Super admin | Inventory manager | SEO manager | Support manager |
| --- | :-: | :-: | :-: | :-: |
| Dashboard | ✅ | ✅ | ✅ | ✅ |
| Products | ✅ | ✅ | ✅ *(metadata + placement only)* | — |
| Categories | ✅ | ✅ | — | — |
| Orders / Returns / Customers | ✅ | — | — | ✅ |
| Coupons | ✅ | — | — | — |
| Settings (hero/banners) | ✅ | — | ✅ | — |
| Media uploads (`/api/admin/upload`) | ✅ | ✅ *(products, categories)* | ✅ *(banners)* | — |
| Analytics | ✅ | — | — | — |
| Staff & Roles (assign roles) | ✅ | — | — | — |

How it is enforced:

1. **`middleware.ts` → `lib/auth.config.ts`** — runs on the edge for every
   `/admin/*` request. A signed-out visitor goes to `/login?callbackUrl=…`, a
   shopper to `/dashboard`, and a staff member without the section role to
   `/unauthorized?from=…`. This covers POSTs (Server Action calls) too.
2. **Per-section layouts** — `app/admin/<section>/layout.tsx` calls
   `requireAdminSection(section)`, so a page can never render for the wrong role
   even if the middleware were bypassed (`/admin/staff` is super-admin only).
3. **Server Actions** — every action in `app/admin/actions.ts` starts with
   `requirePermission("products:write")` and friends, which resolves the Auth.js
   session and checks it against the same matrix. An action is a public POST
   endpoint, so this is the check that really protects the data.
4. **API routes** — `app/api/admin/**` guards with
   `requireActionRole(rolesForPermission(…))`, answering 401 (no session) or 403
   (wrong role).

The session is real now: `lib/auth.ts` normalises the stored role (the legacy
two-role `ADMIN` value reads as `SUPER_ADMIN`, so an un-migrated database keeps
working), the JWT/session callbacks carry it, and the console renders it —
`app/admin/layout.tsx` resolves the operator and `AdminSessionProvider` hands the
role to the client components (`AdminShell`, `ProductForm`, the dashboard), which
use the same `can("products:write")` helpers to hide what the server would reject
anyway.

| Role | Shown in the profile menu as |
| --- | --- |
| `SUPER_ADMIN` | Full access to every console section |
| `INVENTORY_MANAGER` | Products, categories and stock |
| `SEO_MANAGER` | Product metadata, banners and SEO |
| `SUPPORT_MANAGER` | Orders, returns and customers |

### Database change required

The `Role` enum gained the console roles. `ADMIN` is **kept** so an existing
database keeps working — it simply reads as `SUPER_ADMIN` everywhere:

```diff
 enum Role {
   CUSTOMER
-  ADMIN
+  ADMIN            // legacy alias of SUPER_ADMIN
+  SUPER_ADMIN
+  INVENTORY_MANAGER
+  SEO_MANAGER
+  SUPPORT_MANAGER
 }
```

Adding enum values is additive in Postgres (`ALTER TYPE … ADD VALUE`) and no
table is rewritten. Apply with `npm run db:push`, then `npm run db:seed` to
create your SUPER_ADMIN account (no other rows are seeded).

---

## Admin writes (Server Actions + Prisma)

Every mutation in the console goes through **`app/admin/actions.ts`** — Next.js 15
Server Actions that run on the server, not in the browser:

| Action | What it writes |
| --- | --- |
| `saveProductAction` | Create/update a product, including `featuredOrder`, the display placements (`categories`, `virtualBoutique`, `newArrival`, `bestSeller`, `featured`) and `active` |
| `saveProductSeoAction` | The SEO manager's write path: slug, `metaTitle`, `metaDescription`, badge, publication and display placement — never pricing, media or stock |
| `deleteProductsAction` | Hard-deletes products and their variants |
| `duplicateProductAction` | Copies a product as an unpublished draft (unique `-copy` slug/SKU) |
| `setProductsOutOfStockAction` | Zeroes stock on products *and* every variant |
| `restockProductAction` | Adds units, spread across variants |
| `updateOrderStatusAction` | Pending → Confirmed → Processing → Shipped → Delivered, or Cancelled / Refunded |
| `decidePaymentAction` | Manual wallet verification (bKash / Nagad / Rocket): approve → **Confirmed + Paid**, reject → **Cancelled + Failed**, plus COD cash collection → **Delivered + Paid**. A verified wallet payment now has its own **Confirmed** status (the console used to fold `CONFIRMED` into *Processing*) |
| `addOrderNoteAction` / `refundOrderAction` | Order notes and full refunds |
| `saveCategoryAction` / `deleteCategoryAction` | Category metadata (name, slug, emoji, blurb, parent) |
| `updateUserRoleAction` | **Super admin only.** Moves an account between `SUPER_ADMIN`, `INVENTORY_MANAGER`, `SEO_MANAGER`, `SUPPORT_MANAGER` and `CUSTOMER` — refuses self-changes and protects the last super admin |

Rules the actions follow:

1. **Role-guarded.** Each action re-checks the Auth.js session *and* the caller's
   role (`lib/rbac.ts`) before touching data (`updateUserRoleAction` additionally
   refuses to change the caller's own role, or to demote the last super admin) — middleware guards the pages, but an
   action is a public POST endpoint. A caller without the permission gets
   `{ ok: false, error }`, never data.
2. **Zod-validated.** Arguments arrive as `unknown` and are parsed with the shared
   schemas in `lib/validations.ts` before they reach Prisma.
3. **Never fake a write.** A write either commits to Postgres or returns
   `{ ok: false, error }`, so an operator is never told a change was saved when
   it wasn't. Without a database the data layer throws and the action surfaces
   the error.
4. **Revalidated.** Successful writes call `revalidatePath` for the console, the
   storefront (`/`, `/shop`, `/product/[id]`, `/sitemap.xml`) and the shopper's
   order pages, so both sides reflect the change on the next render.

The console reads live rows too: `app/admin/layout.tsx` loads products, orders and
categories on the server and seeds the Zustand store through
`components/admin/AdminDataHydrator.tsx`, so the tables, the dashboard widgets and
the low-stock alert all show the same records the actions mutate.

### Database change required

The additive Prisma change below has been written to `prisma/schema.prisma`:

```prisma
/// Console-managed category metadata.
model Category {
  id          String   @id @default(cuid())
  name        String   @unique
  slug        String   @unique
  emoji       String   @default("🧸")
  description String   @default("")
  parent      String?
  sortOrder   Int      @default(0)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([parent])
  @@index([sortOrder, name])
}
```

Apply it through the approved database-change process (`npm run db:push`, then
`npm run db:seed` to load the eight storefront categories), and run
`npx prisma generate` where engine downloads are available. Nothing else in the
schema changed: products, orders and coupons already had every column the console
needs.

---

## Image uploads (Cloudinary)

Console images are uploaded **server-side** with the Cloudinary v2 SDK: the
browser posts the file to `POST /api/admin/upload`, the route checks the role,
validates the file and streams it to Cloudinary. The API secret never leaves
the server and the browser never talks to Cloudinary's upload API.

```
ImageUpload / ImageGalleryUpload ──multipart──▶ /api/admin/upload
   (drag & drop, preview, progress)               │ RBAC (role + folder) · type/size/magic bytes
                                                  ▼
                                   lib/data/media.ts ──▶ lib/cloudinary.ts (v2 SDK, upload_stream)
                                                  │            └─ local .uploads/ when unconfigured
                                                  ▼
   { url, publicId, width, height, format, size } ──▶ saved on Product.images / Category.image /
                                                      SiteSettings.heroMediaUrl
```

### Setup

1. Create a free account at <https://cloudinary.com> and open the console.
2. Go to **Settings (gear icon) → API Keys** — or the **Dashboard → Product
   Environment Credentials** card — and copy the **Cloud name**, **API Key**
   and **API Secret**.
3. Add them to `.env.local` (and to Vercel → Project → Settings → Environment
   Variables for production):

   ```bash
   CLOUDINARY_CLOUD_NAME="your-cloud-name"
   CLOUDINARY_API_KEY="123456789012345"
   CLOUDINARY_API_SECRET="your-api-secret"   # server-only — never NEXT_PUBLIC_
   ```
4. Restart / redeploy. `GET /api/health` now reports `"cloudinary": "configured"`.

No upload preset or folder setup is needed — folders are created on the first
upload. Without the keys, uploads go to `.uploads/` (local-disk mode); on Vercel the
filesystem is read-only, so the console answers **503** until the keys are set.

### Folder structure

| Folder | Holds | Uploaded from | Who may upload / delete |
| --- | --- | --- | --- |
| `mukra/products/` | Product galleries (`Product.images`, first = cover) | Products → Add/Edit → Media | Super admin, inventory manager |
| `mukra/categories/` | Category covers (`Category.image`) | Categories → New/Edit | Super admin, inventory manager |
| `mukra/banners/` | Homepage hero image (`SiteSettings.heroMediaUrl`) | Settings → Homepage Hero (type *Image*) | Super admin, SEO manager |
| `mukra/payments/`, `mukra/returns/` | Customer payment screenshots / return photos | Checkout, return requests (`/api/upload`) | Customers; never deletable via the console API |
| `mukra/hero/` | Hero background videos | Settings → Homepage Hero (type *Video*) | Super admin, SEO manager |

Public ids look like `mukra/products/blue-hoodie-m2k9x1a3f0c2` — a readable
stem from the file name plus a unique suffix (never overwritten).

### Upload limits

| Rule | Value |
| --- | --- |
| Types | JPG, PNG, WebP, AVIF — checked by MIME type **and** magic bytes (a renamed PDF is refused) |
| Size | 5 MB per file (browser + server). Vercel caps request bodies at **4.5 MB** |
| Stored size | Capped at 1920px wide on upload (`c_limit`, never upscaled or cropped), `q_auto` |
| Delivery | `f_auto,q_auto,w_{width},c_limit` per `srcset` width → AVIF/WebP per browser |
| Product gallery | 5 images in the console (server accepts up to 10) |
| Rate limit | 30 uploads and 60 deletes per minute per operator (in-memory, per instance) |

`f_auto` is applied in the **delivery URL**, not at upload time: Cloudinary
rejects `f_auto` as an incoming transformation, so the original keeps its
format and the CDN negotiates AVIF/WebP per request.

### API

`POST /api/admin/upload` — `multipart/form-data` with `file` and `folder`
(`products` | `categories` | `banners`). **201**:

```json
{
  "url": "https://res.cloudinary.com/<cloud>/image/upload/f_auto,q_auto,w_1920,c_limit/v1712345678/mukra/products/blue-hoodie-m2k9x1a3f0c2.jpg",
  "publicId": "mukra/products/blue-hoodie-m2k9x1a3f0c2",
  "width": 1600, "height": 2000, "format": "jpg", "size": 482113
}
```

`DELETE /api/admin/upload?publicId=mukra/products/…[&url=…]` (or a JSON body
`{ "publicId", "url" }`) → **200** `{ "publicId", "result": "deleted" | "not-found" }`.
Only ids in the three console folders can be deleted, only by the folder's
owner, and never while a saved product/category/banner, order payment proof or
return photo still uses the image (**409**).

Errors are `{ "error": "…" }`: 400 bad request · 401 signed out · 403 wrong
role/folder or cross-origin · 409 still in use · 413 too large · 415 wrong type
· 429 rate limited · 502/503/504 Cloudinary unavailable.

### Cleanup

Deletion is deferred so a cancelled edit never loses a saved image:

- **Unsaved uploads** — Replace/Remove deletes them immediately; closing the
  form without saving deletes every upload from that session
  (`hooks/useMediaSession.ts`).
- **Saved images** — after a product, category or hero save (or a product /
  category delete), images the record no longer uses are deleted from
  Cloudinary *after the response* (`scheduleImageCleanup` in
  `lib/data/media.ts`), and only when no other record references them. A
  failed cleanup only logs; it never fails the save.

### Displaying images

`components/ui/OptimizedImage.tsx` renders Cloudinary URLs through a custom
`next/image` loader, so every `srcset` candidate is a direct CDN URL with
`f_auto,q_auto,w_{width},c_limit` (existing transformations are replaced, not
stacked), lazy-loaded unless `priority`. Local `/uploads/…` files and unknown
hosts load unoptimised; bundled images and allow-listed hosts use the Next.js
optimiser; empty or legacy values show the fallback. `ProductArtwork`, the hero
and the *Shop by Category* tiles use the same loader, and legacy Cloudinary URLs
already in the database get the optimised srcset automatically.

### Database change required

Product galleries already use `Product.images String[]` (a legacy single image
is simply a one-element array). Categories gain an optional cover:

```diff
 model Category {
   id          String   @id @default(cuid())
   name        String   @unique
   slug        String   @unique
   emoji       String   @default("🧸")
   description String   @default("")
+  image       String?
   parent      String?
```

The column is nullable, so the change is additive (no table rewrite, existing
rows read `null` and keep their bundled storefront photo):

```bash
npx prisma generate   # refresh the client so it knows Category.image
npx prisma db push    # add the column (same as `npm run db:push`; also regenerates)
```

Deploy the code and run the push together: until the column exists, category
reads fail with a connection error and category saves fail, while the storefront
simply keeps the bundled tile photos.

---

## Product display placement

Admins can manage Virtual Boutique, Homepage Featured, New Arrivals and
Best Sellers placement from **Admin → Products → Display & Visibility**. The
existing `category` remains the primary category; additional assignments use
the same fixed category names and are stored in `Product.categories`. Legacy
rows with no additional assignments continue to use their primary category.
Publication continues to use `Product.active`, and featured ordering uses
`featuredOrder` (lower values appear first, with newest-first tie breaking).

These settings persist in Postgres — the console has no in-memory catalogue.
This repository uses `npm run db:push` rather than checked-in
Prisma migration files. The additive schema changes have not been applied to a
database; apply `npm run db:push` only through the approved database-change
process, and do not point it at production without explicit approval.

---

## Database security (Supabase and Prisma)

The application accesses PostgreSQL through server-side Prisma and NextAuth;
repository code does not use Supabase Auth or the Supabase Data API. Migration
006 intentionally locks down the Data API: it enables RLS, removes legacy
policies, and revokes `PUBLIC`, `anon`, `authenticated`, `service_role`, and
`authenticator` access to public schema objects. The public catalogue is
therefore not available through PostgREST (`/rest/v1/...`); the storefront
loads it through server-side Prisma.

Do not assume Prisma connects as the table owner because `prisma db push` was
used. Runtime access depends on the actual database role in `DATABASE_URL`,
its effective schema/table privileges, ownership, and RLS bypass status. Check
that role using sanitized, read-only catalogue queries and verify storefront,
checkout, account, admin, and background workflows before approving a security
migration. Never expose a database URL or secret while checking.

Migrations `001`–`005` are historical PostgREST/JWT policy scripts, not a
recommended sequence to apply after 006. Do not replay them on a database
secured with 006: their grants and policies conflict with the intentional Data
API lockdown. Migration 006 is corrective and must be reviewed and tested in a
disposable database and staging before any separately approved production
execution. Verify its application role and any external `service_role`
consumers first. There is no generic rollback that safely restores access; the
legacy `supabase/rollback_rls.sql` now fails closed.

See [supabase/README.md](./supabase/README.md) for role assumptions,
preflight/post-migration checks, disposable PGlite tests, and operational
limitations. Do not use `prisma db push` as a substitute for reviewed SQL or
run it against production without explicit approval.

The historical 001–005 scripts describe earlier role-specific policies; they
do not establish the current production grants or API exposure:

| Table | SELECT | Writes |
| --- | --- | --- |
| `User` | own profile, or super admin | super admin updates (never `password`); no delete via client |
| `Order` / `OrderItem` | own rows, or support & above / staff | support & above update order status; line items immutable |
| `Address` | own, or staff (shipping) | owner only (CRUD) |
| `WishlistItem` | own | owner only (CRUD) |
| `Review` | anyone | verified buyers create; author edits; staff delete |
| `Coupon` | anyone (active only); super admin sees all | super admin only |
| `Product` / `ProductVariant` / `Category` / `SiteSettings` | anyone | staff only |
| `ReturnRequest` | own, or support & above | owner creates; support & above update |

That policy matrix is historical and does not describe the post-006 posture.
The actual Prisma role and its effective permissions must be verified; do not
assume that it is the table owner or can bypass RLS.

### Migration procedure

Do not run 001–005 as a production setup recipe and do not replay them after
006. Migration 006 intentionally removes Data API access and must only be
executed after manual review, disposable-database tests, staging verification,
and explicit owner approval. It is not run by `prisma db push` or deployment
automation.

### Verify it works

- **Read-only database checks:** see `supabase/README.md` for RLS, policy,
  membership, effective privilege, default-ACL, and Prisma-role verification.
- **PostgREST:** 006 intentionally makes the public catalogue and application
  tables unavailable through `/rest/v1`; do not expect an empty result or test
  storefront availability through the Data API.
- **App smoke test:** validate the Prisma runtime role and sign in, browse the
  shop, check out, and exercise account/admin/System Health flows in isolated
  staging after 006 has been approved and applied there.
- **Automated:** `node supabase/tests/006_database_api_lockdown.test.mjs`
  tests migration 006 against disposable in-memory PGlite databases.

### Rollback

There is no generic rollback that safely restores access. The legacy
`supabase/rollback_rls.sql` intentionally fails closed. Resolve a verified
Prisma-role or integration issue forward rather than restoring broad Data API
grants.

> **Maintenance:** after changing database roles or object-creation privileges,
> review the default-privilege controls and migration 006 assumptions. Do not
> replay historical migrations 001–005 to restore policies or grants.

---

## Deployment

The full runbook lives in **[DEPLOYMENT.md](./DEPLOYMENT.md)** — GitHub → Vercel
→ environment variables → domain → Supabase → Cloudinary → `prisma db push` →
seed → go live, plus a post-deploy smoke test and a troubleshooting table.

Quick version:

```bash
npx vercel --prod
```

`vercel.json` pins the build command, the Singapore region (`sin1`) and the
production security headers.

---

## Project Structure

```
app/
├── (auth)/                    login, register, forgot-password (chrome-free shell)
├── (shop)/                    storefront: home, shop, product, checkout, dashboard,
│   ├── dashboard/             account area — orders, wishlist, addresses, profile
│   ├── product/[id]/          product detail (SSG, per-product metadata + JSON-LD)
│   ├── faq|returns|shipping|terms|privacy/   bilingual legal pages
│   ├── loading.tsx            product-grid skeleton
│   └── error.tsx              storefront error boundary
├── admin/                     operations console — products, orders, customers,
│                              coupons, categories, analytics, settings
│   ├── actions.ts             Server Actions (Zod + role guard + revalidatePath)
│   ├── staff/page.tsx         Staff & Roles (super admin) — role assignment
│   ├── layout.tsx             session + products/orders/categories for the console
│   └── <section>/layout.tsx   RBAC gate per console section
├── api/                       auth, register, orders, products, upload, health,
│                              admin/upload (console images → Cloudinary)
├── uploads/[...path]/         local-disk upload streaming
├── offline/                   offline fallback destination
├── opengraph-image.tsx        dynamic 1200×630 social card (next/og)
├── sitemap.ts · robots.ts     SEO routes
├── layout.tsx                 fonts, metadata, PWA wiring, skip-to-content
├── loading.tsx · error.tsx · not-found.tsx
└── globals.css                design tokens, print styles, focus ring

components/
├── admin/                     console tables, forms, sheets, chart, shell
├── checkout/                  stepper, payment picker, confirmation
├── dashboard/                 account area widgets
├── layout/                    Navbar, Footer, CartSheet, SearchDialog, LegalPage
├── product/                   card, gallery, quick view, reviews, artwork
├── sections/                  hero, featured rail, collections, stats
├── seo/                       <JsonLd /> renderer
├── three/                     hero scene, product viewer, fallbacks
└── ui/                        shadcn primitives + SkipToContent, BackToTop,
                               OptimizedImage, Skeleton

lib/                           cart maths, config, seo (JSON-LD), integrations,
                               image-optimizer, legal-content, payments, prisma,
                               cloudinary (server SDK), images (URL helpers),
                               media (upload rules), admin-upload-client,
                               rate-limit, validations, rbac (roles)
lib/data/                      admin-orders · admin-products · categories · media
                               · admin-errors — Prisma reads/writes for the console
hooks/                         useMediaQuery, useMediaSession (upload cleanup)
store/                         zustand stores (cart, wishlist, checkout, admin, …)
prisma/                        schema.prisma + seed.ts
public/                        manifest.json, icons/, images/
scripts/                       make-pwa-icons.py (regenerates the PWA icons)
```

---

## Payment Numbers

Wallet payments are collected manually and verified in the admin console
(Admin → Orders → *Verify payment*). The same numbers are shown at checkout and
on the confirmation page, and are overridable with the `PAYMENT_*` variables.

| Wallet | Numbers |
| --- | --- |
| **bKash** | `+8801707302038`, `+8801954447017` |
| **Nagad** | `+8801707302038`, `+8801954447017` |
| **Rocket** | `+8801707302038`, `+8801954447017` |
| **Cash on Delivery** | pay the courier — no fee |
| **SSLCommerz (cards)** | coming soon |

Customers send the exact amount, put the order number in the reference, upload a
screenshot, and tick "I've completed the payment". The team verifies within
1–2 hours and the order moves to *Confirmed*.

---

## Performance, SEO & Accessibility

- **Bundle discipline** — the shop, checkout and admin routes are separate
  chunks; `experimental.optimizePackageImports` trims icon and animation imports.
- **Images** — every product image renders through `OptimizedImage` (a
  `next/image` wrapper) with a preset-aware loader, responsive `srcSet`, a
  blurred 24px placeholder, a golden shimmer while loading and a gradient
  fallback tile. Only the first four cards above the fold are `priority`.
- **Caching** — immutable one-year headers for `/_next/static`, 60s CDN TTL with
  `stale-while-revalidate` for HTML, short cache for `/api/products`, `no-store`
  for auth and orders.
- **SEO** — title template, per-page canonicals, OpenGraph + Twitter cards, a
  dynamic sitemap, robots directives, and JSON-LD for `Organization`,
  `Product`, `BreadcrumbList` and `FAQPage`.
- **Accessibility** — a Skip-to-content link, `#main-content` landmark, 2px gold
  focus outlines, ARIA labels on every icon-only control, `aria-describedby`
  error wiring, `aria-live` cart announcements, alt text on product imagery and
  keyboard-accessible image zoom controls.
- **PWA** — `public/manifest.json`, 192/512/maskable PNGs plus an SVG icon,
  `theme-color: #D4AF37`, and Apple web-app metadata. Installable today; a
  service worker is a documented opt-in in DEPLOYMENT.md.

---

## Build history

The project was delivered in eight reviewable steps, each one committed and
verified with `tsc --noEmit`, `eslint`, a production build and a curl sweep:

1. **Foundation** — design system, layout chrome, hero, motion primitives.
2. **Shop & product pages** — URL-driven filters, product detail, quick view.
3. **Cart, checkout & auth** — cart store, three-step checkout, login/register.
4. **Account area** — dashboard, orders, tracking, wishlist, addresses, profile.
5. **Admin console** — products, orders, customers, coupons, categories,
   settings and analytics.
6. **Backend** — Prisma schema + seed, Auth.js, payments, Cloudinary uploads.
7. **Legal pages & images** — five bilingual documents, image optimisation.
8. **Final polish** — SEO, accessibility, PWA, deployment configuration.

### Known limitations

- SSLCommerz is intentionally parked; cards show "Coming soon".
- Admin console writes (`app/admin/actions.ts`) are wired to Postgres through
  Server Actions, so products, orders and categories persist. Without
  `DATABASE_URL` the actions fail with a visible error instead of pretending.
  Console customers, coupons and store settings are still session-only — their
  routes and API endpoints are RBAC-guarded, but those mutations have no Server
  Action yet.
- `/unauthorized` is the destination for a role that can't open a section; a
  shopper who opens `/admin` is sent to `/dashboard` instead.
- Deleting a product that appears in an existing order is refused (order lines
  are the sales history) — turn `Active` off to hide it from the storefront.
- `prisma generate` needs to download engine binaries — blocked in offline
  sandboxes. The schema is hand-verified; run `npx prisma generate` once you have
  network access.
- Prices are formatted in USD to keep the seeded catalogue coherent; switch
  `NEXT_PUBLIC_CURRENCY` and the price data together for taka.
- There is no service worker yet, by design (see DEPLOYMENT.md).

---

<p align="center">Made with 💛 for small humans in Dhaka and beyond.</p>
