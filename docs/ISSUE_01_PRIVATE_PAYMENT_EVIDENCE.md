# ISSUE-01: private payment evidence (code-only implementation)

> **Current handoff:** the PR #54 M1–M4/L1–L2 section below supersedes older
> implementation/test-status notes. Historical archive references are not proof
> that those files exist or were downloaded; no archive was changed or recreated.

## Delivery and access control

- `GET /api/admin/orders/<orderNumber>/evidence` requires a database-verified
  staff session with `orders:read`. It selects only the requested order's stored
  `paymentRef`; URL/filename query parameters never select evidence. COD and
  non-wallet orders cannot use the endpoint.
- Admin serialization returns that endpoint, not a storage URL. Both admin
  image views bypass Next's public image optimizer (`unoptimized`). Full-size
  links point at the same protected endpoint.
- Both `/uploads/payments/<file>` and `/uploads/mukra/payments/<file>` require
  `orders:read`, including direct requests. They resolve to the existing flat
  `.uploads/payments` bucket; no database rewrite or file migration is needed.
  Traversal and bucket/file symlinks are rejected. Unrelated known public
  upload buckets retain public delivery; they cannot symlink to payment files.
- Private responses (including auth failures) use private/no-store cache
  controls, CDN no-store controls, and no-referrer headers. Next header rules
  override the generic upload caching policy for these paths.
- Customer confirmation shows an evidence-submitted acknowledgement, not a
  stored image. Checkout may display only its local upload-time blob preview.
  Customer order reads no longer return storage references.

## Cloudinary

The SDK is absent in this workspace. The pinned `cloudinary@2.11.0` registry
package source/types were inspected in memory, without installation. It supports
`type: authenticated` uploads and `utils.private_download_url` with `type` and
`expires_at` options.

New payment images use authenticated image delivery, random UUID public IDs,
`overwrite: false`, and the `mukra/payments` folder. The internal uploader returns a
non-deliverable `cloudinary:authenticated:<cloud>/<publicId>.<format>` storage
reference internally. The public payment-upload response now wraps this in an
uploader-bound, expiring signed upload authorization (see corrective handoff
below). It never returns a signed delivery URL or the SDK's `secure_url`.
Other uploads, including return evidence, retain their existing behavior.

The protected endpoint generates a 60-second signed download URL **server-side**
using the configured account, then fetches the bytes with no-store and redirects
prohibited. The URL is never sent to the browser. Only the exact HTTPS
`api.cloudinary.com/v1_1/<configured-cloud>/image/download` destination is allowed;
stored URLs are parsed for identifiers and are never fetched. Responses must be
supported image MIME types and at most 5 MiB; fetches time out after 15 seconds.

`CLOUDINARY_CLOUD_NAME` is authoritative. Credentials must be present, and an
explicit `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` must agree. Missing/inconsistent
configuration fails closed for Cloudinary evidence. Local upload mode is used
only when all Cloudinary settings are absent, not when credentials are partial. Browser forms perform only
structural reference validation; they never choose an environment-dependent
cloud policy. Admin browsers load only the same-origin endpoint.

## Legacy limitations — NOT solved by this code

Existing local references and standard HTTPS Cloudinary image/upload references
remain stored unchanged. Legacy Cloudinary delivery requests the original asset
through the signed download API with its original delivery type. Compatibility
with the account's real settings must be verified in an authorized environment.

**Existing public Cloudinary URLs and previously cached copies remain public.**
An application proxy cannot revoke those URLs. This implementation does NOT
rename, privatize, delete, or invalidate existing assets. Provider-side asset
migration, old-URL invalidation, and any CDN purge need separate operational
approval. Previously cached local/Next-optimized responses also cannot be
recalled merely by adding no-store headers. New private delivery does not erase
screenshots or URLs already saved by a recipient.

Pre-existing cached client state may still contain old storage references; the
admin image helpers always convert recognized references to the protected
endpoint, and customer confirmation never renders them.

No SQL/schema changes are required for this delivery layer. The prior ISSUE-01
payment-evidence SQL is still unapplied and still requires separate approval.
No claim is made that code has changed privacy on a running deployment.

## Verification

`npm run test:payment-evidence` runs dependency-free Node 22 source-contract tests
using native TypeScript stripping and VM modules. They execute the actual route,
parser, policy, file-reader, and upload-handler source. Authentication/database/
Cloudinary SDK/network boundaries are mocked; local storage tests use temporary
files and clean them up. They do not prove live Cloudinary, Next/Vercel header
precedence, browser hydration, or PostgreSQL behavior.

The normal `npm test` also runs this suite after the existing TypeScript suite.
Full lint, type checks, build, and existing checkout/order/return suites require
approved dependency installation in this reconstructed workspace. No dependency
was installed for this implementation.

Before any deployment approval, verify real authenticated uploads are not
accessible through unsigned delivery URLs, exercise staff/non-staff sessions and
both local URL forms over HTTP, check cache/optimizer behavior and legacy signed
downloads, and test the unchanged TrxID/stock/return flows with approved fixtures.

## Original Option A handoff — before F-01 to F-03 corrections

### Exact Option A file scope

These changes are measured against the verified pre-Option-A checkpoint, not
against HEAD (which also contains the prior, preserved ISSUE-01 work).

Added:
- `app/api/admin/orders/[orderNumber]/evidence/route.ts`
- `lib/payment-evidence.ts`
- `lib/payment-evidence-server.ts`
- `tests/private-payment-evidence.test.mjs`
- `docs/ISSUE_01_PRIVATE_PAYMENT_EVIDENCE.md`

Modified:
- `app/api/orders/route.ts`
- `app/api/upload/route.ts`
- `app/uploads/[...path]/route.ts`
- `components/admin/OrderDetailSheet.tsx`
- `components/admin/ScreenshotViewer.tsx`
- `components/checkout/StepConfirmation.tsx`
- `components/checkout/StepPayment.tsx`
- `lib/data/admin-orders.ts`
- `lib/data/orders.ts`
- `lib/validations.ts`
- `next.config.ts`
- `package.json`
- `tests/issue-01-wallet-payment.test.ts`

No pre-checkpoint file was removed. Existing payment numbers/method configuration,
TrxID uniqueness/decision/stock logic, returns/refunds, schema and SQL files were
not changed by Option A. Customer-facing serialization intentionally omits stored
references; internal order creation still retains the reference for persistence.

### Actual checks

- `npm run test:payment-evidence`: **17 passed, 0 failed** on Node v22.22.3.
  Covers both local aliases, 401/403/staff roles, traversal/symlinks, public-media
  regression, order binding/auth-before-DB, private uploads, legacy/new cloud
  streaming, server-only signatures, config mismatches/partial credentials,
  destination/type/size rejection, upload purposes, return ownership/delivery,
  and UI/header source contracts. See the mocked-boundary limitations above.
- `git diff --check`: passed.
- `npm run lint`: blocked (`eslint: not found`).
- `npm test`: blocked (`tsx: not found`); the updated existing wallet/checkout/
  admin regression tests were not executed.
- `npm run build`: blocked (`prisma: not found`, then `next: not found`).
- Full TypeScript checking was not available; no installed compiler exists.
- No dependency installation, provider mutation, real database connection,
  migration, environment change, commit, push, merge, or deployment performed.

### Preservation checkpoints

Both archives are outside the repository with private permissions and include
Git metadata. They must not be published or committed.

Prior preserved archive:
`/home/user/mukra-issue01-preservation-hnsbp9ea/workspace-and-git.tar.gz`

SHA256:
`ee4c5bc0c88677d72da39e0ec4f142f9412516835ab069da40d6c47136864997`

Verified pre-Option-A checkpoint:
`/home/user/mukra-private-evidence-checkpoint-dpk4ntxe/workspace-and-git.tar.gz`

SHA256:
`5d7b43fb75a3dbf304e967be7c90ca4cb18ea1ba88d142e15a4c15d42e8f776e`

The new checkpoint contains 532 regular files, including Git metadata; archive
size 16,818,410 bytes. File hashes, sizes, and modes were verified before editing.
The prior archive was also verified before this checkpoint was created. Both
archives remain untouched.

### Branch and approval boundary

- Branch: `arena/a9f53089-r2m-e-store`
- HEAD: `8e2e038be87ee7e9884931b556bf83cf9254be55` (unchanged)
- Working tree: uncommitted prior ISSUE-01 work plus this Option A implementation.
- This is a code handoff, **not deployment or merge clearance**. Await approval
  for dependency-backed validation and any separate legacy-asset operations.

## Corrective handoff: F-01 to F-03 — 2026-12-04

Implementation only, awaiting independent review. This section supersedes the
original handoff's submission/response contract and test count, not its legacy
privacy warnings. No approval or deployment clearance is asserted.

### F-01: order metadata at the admin serialization boundary

The shared admin layout previously hydrated orders for every console role.
It now calls `loadAdminOrderHydration(user.role)`, which uses the existing
`orders:read` RBAC matrix **before** querying orders. Inventory and SEO managers
receive `orders: []`, not redacted order records. The empty list also clears a
previous role's in-memory order cache through the existing hydrator. Support
Manager and Super Admin retain order hydration. No RBAC grants changed.

Changed: `app/admin/layout.tsx`; added:
`lib/data/admin-order-hydration.ts`.

### F-02: provenance and atomic reference association without a migration

The old checkout trusted a structurally valid storage reference. Payment uploads
now issue `payment-evidence:v1.<payload>.<mac>` only after their authenticated,
validated payment upload has completed. The HMAC-SHA256 authorization binds the
verified uploader ID, explicit `payment` purpose, exact reference, issuance time,
two-hour expiry, and random nonce. The signature is compared with
`timingSafeEqual`. Return/hero uploads do not issue payment authorizations.

The existing `AUTH_SECRET` (or legacy `NEXTAUTH_SECRET`) is reused server-side,
with domain separation; it must contain at least 32 characters. There is no
public/default key, new environment variable, or environment modification.
Missing/unusable signing configuration fails closed before payment storage.
Secret rotation invalidates outstanding upload authorizations; re-upload is then
required. An upload authorization is NOT a signed image-delivery URL and does
not permit the customer to retrieve the image. Its payload is signed, not
encrypted; it contains the uploader's own storage identifier, never a secret.

Browser/form validation checks only the envelope shape. Both the order API and
direct `createOrder` path ultimately require server verification; bare local,
public Cloudinary, private Cloudinary, wrong-purpose, foreign-user, expired and
forged submission references are rejected. Invalid/reused authorizations return
an order API 422 with the screenshot field identified. Checkout's existing
`screenshotUrl` string field now carries this authorization, not a delivery URL.
Old in-progress checkout state with a bare reference must re-upload.

Historical order retrieval still parses existing stored references exactly as
before. No historical record, file, Cloudinary asset or public URL is rewritten.
The final persisted `Order.paymentRef` is the verified storage reference, not the
authorization. Customer order responses still omit it.

Replay protection uses the existing `Order.paymentRef` column: the reference
lookup and order creation run in the **same Serializable PostgreSQL transaction**
as stock deductions. A used reference is rejected regardless of order status or
uploader. Concurrent conflicting claims must serialize or abort; serialization
failures propagate as an unsuccessful order request (currently generic 503),
with no fallback to weaker isolation and no process-local replay cache. A failed
transaction does not consume the authorization or deduct stock permanently.
COD retains its previous transaction isolation behavior.

No schema/index/migration was added. This relies on PostgreSQL Serializable/SSI
and retained order references, not an absent unique constraint on `paymentRef`.
The current application has no order-deletion or paymentRef-replacement path.
If future maintenance deletes/clears these references while authorizations are
still valid, a separate durable claim/tombstone design would be required. A
missing paymentRef index may cause coarse predicate locks and contention;
correctness must not be traded for a lower isolation level. Real Prisma/DB
isolation behavior must be independently validated before deployment.

Changed: `app/api/upload/route.ts`, `app/api/orders/route.ts`,
`lib/payment-evidence.ts`, `lib/validations.ts`, `lib/data/orders.ts`, and
`lib/prisma.ts` (type surface for the existing Prisma transaction option only).
Added: `lib/payment-evidence-authorization.ts`.

### F-03: immutable local payment filenames

Payment uploads previously used millisecond timestamps plus the original name
and an overwriting file write. New local payment files use random UUID names
and exclusive `wx` creation. `EEXIST` retries with a new UUID, bounded to five
attempts; exhaustion fails without modifying the existing file. Return and hero
upload naming/behavior, file validation, MIME sniffing and limits are unchanged.

Changed: `app/api/upload/route.ts`.

### Corrective tests and scope

`npm run test:payment-evidence`: **30 passed, 0 failed**. The 13 added cases cover:
- Serialized order-hydration denial for INVENTORY_MANAGER and SEO_MANAGER,
  and allowed hydration for SUPPORT_MANAGER and SUPER_ADMIN.
- Foreign-uploader, correctly signed wrong-purpose, forged, bare/unknown and
  expired references; valid uploader checkout.
- Reuse across orders (including a concurrent contract test and cancelled order),
  transaction-abort rollback and explicit Serializable options.
- COD transaction/evidence regression and compatibility of updated synthetic fixtures.
- Upload authorization issuance, missing signing key, authenticated-cloud flow,
  and separation of legacy readers from new submission validation.
- Concurrent same-original-name uploads with a deliberately repeated UUID,
  distinct retained file contents, an attached order's original bytes remaining
  unchanged after another collision, and safe collision-retry exhaustion.

The tests execute real source and real HMAC/exclusive temporary file operations,
but mock auth, database, SDK and network boundaries. The concurrency double is
serialized: passing it does NOT prove PostgreSQL SSI or provider behavior. The
admin tests verify the serialized helper payload and layout call contract, not a
running Next/React Flight response.

Existing dependency-backed fixtures were updated for the new submission contract:
`tests/issue-01-wallet-payment.test.ts`, `tests/auth-security-fixes.test.ts`,
`scripts/location-orders.test.ts`, and new `tests/support/payment-evidence.ts`.
Those suites, full type checking, lint and build remain unavailable without the
absent dependencies. None were installed. `git diff --check` passes.

The corrective delta is 12 modified files plus 3 new files (the files listed in
this section, the targeted test file, and this document). Prior schema/SQL,
merchant numbers, payment methods, private delivery readers, refund/return
business logic, and all other pre-checkpoint files remain unchanged.

### Corrective preservation checkpoint

Before editing, both prior archive hashes were verified. A complete additional
checkpoint was created with Git metadata and verified file-by-file (hash, size,
mode; symlink targets where applicable), with private permissions:

`/home/user/mukra-corrective-checkpoint-qh9p39cs/workspace-and-git.tar.gz`

SHA256:
`7636f17e99a82db52c3ea9a01409d2483399fb98e9c234e90165c48ffe16cebc`

561 regular files; archive size 16,926,013 bytes. All archives remain outside the
repository and must not be published. Branch and HEAD remain as recorded above.
No SQL/database/provider operations, commit, push, merge or deployment performed.

## R-01 / R-02 follow-up — 2026-12-04

Implementation handoff only; awaiting independent review. **Remote cleanup is
not resolved:** the exception permitted in the request is used below. No
replacement-commit, release, or deployment approval is asserted.

### R-01: local cleanup ownership and errors

Payment allocation now uses `open(file, "wx")` followed by the owned handle's
write operation. A rejected exclusive open owns nothing: in particular EEXIST
only retries (still five attempts), and never acquires a cleanup capability.
After a successful open, the handle's device/inode identity is recorded before
writing. A failed write/close attempts cleanup of that exact entry, closes the
handle best-effort, and rethrows the original error. Successful storage returns
an internal cleanup closure, kept out of response data, for a subsequent
payment-authorization issuance failure.

Cleanup checks the current entry with `lstat`, refuses symlinks/non-files or a
changed device/inode, and unlinks only the matching entry. Already-absent files
are harmless. Cleanup failures log fixed messages without paths, references,
credentials or exception text, and do not replace the upload error/response.
This assumes the existing server-owned upload directory: the lstat/unlink pair
is not an atomic compare-and-unlink primitive against a hostile local filesystem
writer. If identity cannot be obtained, cleanup is deliberately skipped.

UUID names, exclusive allocation, five collision attempts, MIME/file-size
validation and payment authorization are retained. Return/hero naming and write
behavior are unchanged; their successful local paths are explicitly tested.

### Cloudinary limitation — no unsafe deletion added

The current integration's `destroyImage` helper deletes `type: "upload"`
(public-delivery) images by public ID; payment images use authenticated delivery.
The lock-matching SDK source also exposes destructive name/asset-ID APIs, but
those APIs alone do not establish that this attempt created an asset. An
invalid upload response or overwrite:false collision must not become permission
to delete a pre-existing asset by either its returned ID or the requested UUID.
No ownership-scoped rollback capability has been established using the current
approved integration. No speculative deletion API or account operation was added.

Invalid remote metadata/reference now produces a fixed, non-sensitive warning
and fails closed; explicit `existing`/`overwritten` results are also rejected.
Authorization failure after remote storage similarly warns without deleting.
Tests assert that neither case invokes destructive SDK/helper methods.
**Remote assets can remain orphaned** after these failures, an ambiguous upload
error, or process interruption. Local orphans can remain after cleanup/identity
failure, changed ownership, or process interruption. This is best-effort local
rollback, not an orphan collector or complete remote cleanup implementation.

### R-02: test the intended policy boundary

Partial/conflicting cloud configuration tests retain a valid signing secret and
assert signing configuration succeeds, cloud policy rejects, and no local or
remote storage was attempted. Separate cases cover missing signing configuration,
fully absent cloud configuration (successful local mode), and complete matching
cloud configuration (successful mocked authenticated upload).

### Validation and scope

`npm run test:payment-evidence`: **53 passed, 0 failed**. Added cases exercise
real temporary exclusive opens/removals with injected partial-write, identity and
unlink failures; original error identity and authorization response preservation;
collision/replacement preservation; remote-invalid-metadata safe refusal; and
unchanged hero/return local behavior. SDK/auth/database/network are mocked. No
live Cloudinary or database validation was performed. No dependencies installed.

This follow-up changes only:
- `app/api/upload/route.ts`
- `lib/payment-evidence-server.ts`
- `tests/private-payment-evidence.test.mjs`
- `docs/ISSUE_01_PRIVATE_PAYMENT_EVIDENCE.md`

Before editing, the three prior archives were hash-verified, then a new private
workspace-and-Git checkpoint was created and verified member-by-member:

`/home/user/mukra-r01-r02-checkpoint-vcbm8cqe/workspace-and-git.tar.gz`

SHA256: `1da05dca9e9314f9ed20914bcf9347a0d708c514266c83282cf140569210271c`

579 file/symlink entries; 17,014,440 archive bytes. All earlier uncommitted work,
schema/SQL, settings and archives are preserved. Branch remains
`arena/a9f53089-r2m-e-store`, HEAD
`8e2e038be87ee7e9884931b556bf83cf9254be55`. No SQL, production environment,
account/asset operation, commit, push, merge or deployment performed.


## PR #54 approved remediation — M1–M4 / L1–L2

### M1 — bounded whole-attempt transaction retry

Wallet order creation retains PostgreSQL Serializable isolation and gets at most
three attempts. Only a recognized Prisma P2034 thrown from the actual transaction
promise creates the internal retry marker. Preparation errors, P2002 (including
duplicate TrxID), receipt/replay/stock errors, unknown/network failures and COD
transactions are not retried. Unknown commit outcomes must not be guessed safe.
Backoff is 50–100 ms then 100–200 ms with jitter, outside transactions.

The caller's input is snapshotted once; each attempt rereads catalogue/coupon
policy, recomputes totals, checks the authenticated user and active method,
normalizes wallet fields, rechecks the merchant-number/cloud policy and verifies
the HMAC authorization. The transaction rechecks evidence reuse/expiry before
stock/address/order writes. An aborted transaction's writes must roll back; a
successful attempt returns once. Confirmation email and cache revalidation stay
outside this retry loop, after successful persistence. Exhaustion becomes typed
`ORDER_TRANSACTION_RETRY_EXHAUSTED`, a sanitized no-store 503 with a constant
warning, never raw P2034/driver details. No weaker-isolation fallback was added.

These retries do not introduce general request idempotency, change the two-hour
receipt lifetime, or solve a network disconnect after an unknown commit. The
`paymentRef` index remains explicitly out of scope.

### M2 — conservative, allowlisted remote failure diagnostics

Each payment upload generates a random opaque correlation ID, separate from the
asset UUID and never taken from request headers. Diagnostics expose only a fixed
event, that validated ID, an allowlisted stage/outcome and a numeric HTTP status
(400–599) when supplied by the SDK wrapper. No exception/message, provider body,
credentials, signatures, storage path/public ID, receipt, TrxID or shopper data
is logged by this diagnostic. Explicit rejection statuses are labeled
`provider_rejected`; 408, 5xx and unknown/transport failures remain `ambiguous`.
Invalid metadata is ambiguous; authorization failure after successful storage is
`stored_unclaimed`. The upload error exposed to callers is generic.

No retry, destroy, privatization, invalidation or speculative remote cleanup was
added. Provider rejection is a diagnostic classification, not an ownership proof
or a guarantee that no orphan exists. A canceled browser request may still
finish remotely. Orphan handling remains a separately approved operational task.

### M3 — upload lifecycle ownership

Replacement, removal and unmount invalidate the previous upload generation
before best-effort AbortController cancellation. Every asynchronous success,
failure, finally and toast is gated by the mounted/current generation. A stale
response cannot restore a removed receipt, replace a newer receipt/preview, or
clear a newer upload's busy state. An accepted replacement immediately clears the
prior authorization; failed replacement cannot reuse it. Only owned blob previews
are created/revoked, including on removal/replacement/unmount. Replacement remains
available while uploading; upload controls are blocked during order placement.
Abort is not proof the server/provider stopped and is not remote deletion.

### M4 — confirmation reflects submitted evidence and payment state

Wallet transfer instructions/merchant numbers are shown only for explicit
UNPAID state with no submitted evidence. Submitted evidence shows awaiting
verification and tells the shopper not to pay again; PAID shows verification and
the same no-repeat warning. FAILED/REFUNDED direct the shopper to review/contact,
not another transfer. Pending/unknown states without evidence are conservative.
Genuine unpaid wallet and COD instructions remain available. Receipt contents are
not decoded or rendered; UI acknowledgement is never server proof of payment.

### L1 — new local permissions and explicit trust boundary

New payment-bucket directories request mode 0700 and new exclusively created
payment files request 0600 (the process umask may restrict further). Existing
files/directories are never chmodded/chowned or migrated. Other purposes retain
their existing behavior. UUID naming, five exclusive-open collision attempts,
MIME/size rules and device/inode-checked best-effort cleanup remain intact.

**Required trust model:** the upload root, its ancestors, bucket, filesystem and
application OS identity must be controlled by trusted operators/processes. Do not
share a writable directory or the app's OS identity with untrusted code/users.
Existing permissive directories are NOT repaired by this patch. Restrictive new
modes do not defeat a writer with the same UID, privileged access, ACL grants, or
write access to an ancestor. `lstat` followed by `unlink` is not atomic against a
hostile concurrent writer; the cleanup checks are damage reduction within the
trusted-directory model, not a hostile-filesystem ownership proof.

### L2 — explicit schema and fail-closed catalog verification

The additive SQL now requires the session setting
`mukra.payment_evidence_schema` to name a reviewed schema; there is no default or
search_path-based target. The target must be an ordinary Order table. DDL/data
checks are schema-qualified and the transaction takes ACCESS EXCLUSIVE lock.
Review maintenance/lock duration before any separately approved application.

Existing evidence columns must be nullable TEXT with the expected collation and
no default/generated/identity semantics. Existing invalid/duplicate data fails
without automatic normalization/deletion. Constraint verification is scoped to
the target table OID and checks type, column, expression, validation/inheritance
and deferrability. Index verification checks its schema/name/target, uniqueness,
method, validity/readiness/liveness, keys/includes, predicate/expression,
ordering, opclass/collation and NULL-distinct semantics. Incompatible same-name
objects and equivalent differently named evidence objects require manual review;
there is no silent drop/rebuild. Multiple NULL TrxIDs remain supported for COD and
legacy rows. No paymentRef index was added.

**No SQL was executed.** Canonical `pg_get_expr` comparisons intentionally fail
conservatively and require verification on the deployment's supported PostgreSQL
version. Textual/static assertions do not establish migration correctness.

### Opt-in disposable PostgreSQL harness (not executed against a DB)

`tests/payment-evidence-postgres.integration.mjs` is excluded from the ordinary
`*.test.ts` suite. Its default invocation skips without any DB connection/SQL.
A future separately authorized run requires all of:

- CLI flag `--allow-disposable-postgres`;
- explicit `MUKRA_PR54_DISPOSABLE_DATABASE_URL` (never defaults to DATABASE_URL);
- a literal loopback IP, explicit non-5432 port, no query/connection overrides;
- database named `mukra_pr54_disposable_<lowercase_suffix>` and dedicated role
  `mukra_pr54_test`, which must not be superuser/createdb/createrole;
- installed `psql` and an operator-confirmed **disposable local database**, not a
  port-forward/proxy to production/staging. URL checks cannot prove that last
  infrastructure property or detect every alias of an application database.

The child environment is allowlisted, ignores psql startup files, and does not
print the connection string or raw driver output. It creates UUID-named schemas
and drops only those schemas. Interruption may leave test schemas; never point
it at shared/valuable data. It does not create a DB or install dependencies.

The harness defines clean apply/rerun/NULL/duplicate tests, wrong-column,
wrong/unvalidated/unrelated constraint and incompatible index-object cases,
missing-schema rejection, and two overlapping Serializable predicate reads with
an explicit barrier, disjoint stock-row updates and distinct TrxIDs. It expects one database
abort and one committed stock deduction/order. This is a PostgreSQL catalog/SSI
contract test, **not** end-to-end Prisma P2034 translation/application retry,
Next/browser validation, or proof of safety against hostile filesystem writers.

### Validation actually performed in this remediation

- `node --experimental-vm-modules --test tests/private-payment-evidence.test.mjs`:
  **79 passed, 0 failed**. Includes deterministic transaction/backoff/provider
  mocks, sensitive-canary diagnostics, real temporary-file permission checks,
  source SQL assertions and actual extracted upload-handler/state-selection
  probes. The latter are in-memory VM probes, not mounted React/browser tests.
- `node --check tests/payment-evidence-postgres.integration.mjs`: passed.
- `node --test tests/payment-evidence-postgres.integration.mjs`: **0 passed,
  0 failed, 1 skipped**; opt-in absent, no database connection/SQL.
- `node --experimental-vm-modules --input-type=module` with
  `stripTypeScriptTypes` plus `SourceTextModule` parsed the four changed non-JSX
  application TS files and `tests/issue-01-wallet-payment.test.ts`: **5 passed**.
  The initial probe omitted the VM flag and failed before reading/parsing files;
  the corrected invocation above passed. This is syntax-only, not typechecking.
  TSX parsing, React/JSDOM additions, lint, Next build and browser interactions
  remain unexecuted: repository dependencies are absent and installation was not
  authorized. Review of source/VM probes does not remove these limitations.
- `node --check tests/private-payment-evidence.test.mjs`: passed.
- `git diff --check`: passed. A separate whitespace/hash/mode inventory audit
  covers untracked files too: exactly ten approved existing files changed and
  one approved test added, no baseline files removed or existing modes changed.
- Real PostgreSQL/migration/SSI and live Cloudinary/account-policy behavior remain
  unvalidated. No production/staging/provider/Vercel or deployment operation was
  performed. No permissions of existing storage or archives were changed.

The exact remediation inventory is the ten approved existing files below plus
one opt-in test. It is distinct from the restored PR baseline's pre-existing
working-tree changes (local HEAD is the PR parent, not the remote PR head):

1. `lib/data/orders.ts`
2. `app/api/orders/route.ts`
3. `lib/payment-evidence-server.ts`
4. `app/api/upload/route.ts`
5. `components/checkout/StepPayment.tsx`
6. `components/checkout/StepConfirmation.tsx`
7. `prisma/changes/20261204_order_payment_evidence.sql`
8. `tests/private-payment-evidence.test.mjs`
9. `tests/issue-01-wallet-payment.test.ts`
10. `docs/ISSUE_01_PRIVATE_PAYMENT_EVIDENCE.md`
11. New: `tests/payment-evidence-postgres.integration.mjs`
