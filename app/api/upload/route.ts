/**
 * Protected upload endpoint.
 *
 * Every upload requires an active, server-verified session and an explicit,
 * authorized purpose:
 * - **Payment proof** — `?purpose=payment` (or `folder=mukra/payments`),
 *   authenticated user session, stored in `mukra/payments`.
 * - **Return evidence** — `?purpose=return` (or `folder=mukra/returns`),
 *   authenticated user session + verified ownership of a delivered `orderId`,
 *   stored in `mukra/returns`.
 * - **Hero media** — `?purpose=hero`, `settings:write` staff permission only,
 *   stored in `mukra/hero`.
 *
 * Unapproved purposes/folders and unauthenticated requests are rejected; there
 * is no unguarded catch-all upload bucket. Console images (products,
 * categories, banners) go through `POST /api/admin/upload` instead.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, open, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import {
  getVerifiedSessionUser,
  requireActionRole,
  requireRole,
} from "@/lib/auth";
import { raiseSystemAlert } from "@/lib/alert";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { paymentEvidenceUsesCloudinary, uploadPrivatePaymentEvidence, reportPaymentEvidenceUploadFailure } from "@/lib/payment-evidence-server";
import { assertPaymentEvidenceAuthorizationConfigured, authorizePaymentEvidenceUpload } from "@/lib/payment-evidence-authorization";
import { PRIVATE_EVIDENCE_HEADERS } from "@/lib/payment-evidence";
import { MediaError, deleteManagedImage } from "@/lib/data/media";
import { isCloudinaryConfigured } from "@/lib/integrations";
import { validateHeroUploadFile, validateUploadFile } from "@/lib/images";
import { MEDIA_IMAGE_EXTENSIONS, sniffImageType } from "@/lib/media";
import { requireDatabase } from "@/lib/prisma";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";
import { rolesForPermission } from "@/lib/rbac";
import { UPLOAD_BUCKETS, UPLOAD_ROOT, UPLOAD_URL_PREFIX, type UploadBucket } from "@/lib/uploads";
import type { ApiResponse } from "@/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/** 20 uploads / minute / authenticated user. */
const limiter = createRateLimiter({ max: 20, windowMs: 60_000 });

type UploadPurpose = "hero" | "payment" | "return";

const PURPOSE_ALIASES: ReadonlyMap<string, UploadPurpose> = new Map<string, UploadPurpose>([
  ["hero", "hero"],
  ["payment", "payment"],
  ["payments", "payment"],
  ["return", "return"],
  ["returns", "return"],
]);

const FOLDER_PURPOSES: ReadonlyMap<string, UploadPurpose> = new Map<string, UploadPurpose>([
  ["hero", "hero"],
  ["mukra/hero", "hero"],
  ["payment", "payment"],
  ["payments", "payment"],
  ["mukra/payments", "payment"],
  ["return", "return"],
  ["returns", "return"],
  ["mukra/returns", "return"],
]);

function normalizeToken(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  return cleaned.length > 0 ? cleaned : undefined;
}

function resolveBucketForPurpose(purpose: UploadPurpose): UploadBucket | null {
  switch (purpose) {
    case "hero":
      return UPLOAD_BUCKETS.hero;
    case "payment":
      return UPLOAD_BUCKETS.payments;
    case "return":
      return UPLOAD_BUCKETS.returns;
    default: {
      const _exhaustive: never = purpose;
      void _exhaustive;
      return null;
    }
  }
}

type ResolvedUploadTarget =
  | { ok: true; purpose: UploadPurpose; bucket: UploadBucket }
  | { ok: false; status: 400 | 403; error: string };

function resolveUploadTarget(
  queryPurposeValues: readonly string[],
  formPurposeValues: readonly FormDataEntryValue[],
  formFolderValues: readonly FormDataEntryValue[],
): ResolvedUploadTarget {
  let fromQuery: UploadPurpose | undefined;
  for (const rawQueryPurpose of queryPurposeValues) {
    const queryToken = rawQueryPurpose.trim().toLowerCase();
    if (!queryToken || !PURPOSE_ALIASES.has(queryToken)) {
      return { ok: false, status: 403, error: "Upload purpose is not permitted" };
    }
    const mapped = PURPOSE_ALIASES.get(queryToken);
    if (!mapped) {
      return { ok: false, status: 403, error: "Upload purpose is not permitted" };
    }
    if (fromQuery !== undefined && fromQuery !== mapped) {
      return { ok: false, status: 400, error: "Conflicting upload purpose values" };
    }
    fromQuery = mapped;
  }

  let fromForm: UploadPurpose | undefined;
  for (const rawFormPurpose of formPurposeValues) {
    if (typeof rawFormPurpose !== "string") {
      return { ok: false, status: 403, error: "Upload purpose is not permitted" };
    }
    const formToken = normalizeToken(rawFormPurpose);
    if (!formToken || !PURPOSE_ALIASES.has(formToken)) {
      return { ok: false, status: 403, error: "Upload purpose is not permitted" };
    }
    const mapped = PURPOSE_ALIASES.get(formToken);
    if (!mapped) {
      return { ok: false, status: 403, error: "Upload purpose is not permitted" };
    }
    if (fromForm !== undefined && fromForm !== mapped) {
      return { ok: false, status: 400, error: "Conflicting upload purpose values" };
    }
    fromForm = mapped;
  }

  if (fromQuery && fromForm && fromQuery !== fromForm) {
    return { ok: false, status: 400, error: "Conflicting upload purpose values" };
  }

  let fromFolder: UploadPurpose | undefined;
  for (const rawFolder of formFolderValues) {
    if (typeof rawFolder !== "string") {
      return { ok: false, status: 403, error: "Upload destination is not permitted" };
    }
    const folderToken = normalizeToken(rawFolder);
    if (!folderToken || !FOLDER_PURPOSES.has(folderToken)) {
      return { ok: false, status: 403, error: "Upload destination is not permitted" };
    }
    const mapped = FOLDER_PURPOSES.get(folderToken);
    if (!mapped) {
      return { ok: false, status: 403, error: "Upload destination is not permitted" };
    }
    if (fromFolder !== undefined && fromFolder !== mapped) {
      return { ok: false, status: 400, error: "Upload purpose and folder do not match" };
    }
    fromFolder = mapped;
  }

  const explicitPurpose = fromQuery ?? fromForm;
  if (explicitPurpose && fromFolder && explicitPurpose !== fromFolder) {
    return { ok: false, status: 400, error: "Upload purpose and folder do not match" };
  }

  const purpose = explicitPurpose ?? fromFolder;
  if (!purpose) {
    return { ok: false, status: 400, error: "Upload purpose is required" };
  }

  const bucket = resolveBucketForPurpose(purpose);
  if (!bucket) {
    return { ok: false, status: 403, error: "Upload purpose is not permitted" };
  }

  return { ok: true, purpose, bucket };
}

function failure(error: string, status: number): NextResponse<ApiResponse<unknown>> {
  return NextResponse.json(
    { data: null, error, success: false },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

/* -------------------------------------------------------------------------- */
/*  Local disk fallback                                                        */
/* -------------------------------------------------------------------------- */

/** Only a successfully exclusive-opened file may acquire this cleanup capability.
 * The upload directory is server-owned. Refuse cleanup if its entry changed;
 * never derive a cleanup path from client input or an EEXIST error.
 */
async function cleanupOwnedPaymentFile(file: string, identity: { dev: bigint; ino: bigint }): Promise<void> {
  try {
    const current = await lstat(file, { bigint: true });
    if (!current.isFile() || current.dev !== identity.dev || current.ino !== identity.ino) {
      console.warn("[api/upload] Payment evidence cleanup skipped: file ownership changed");
      return;
    }
    await unlink(file);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    // Never log the exception: filesystem messages can contain private paths.
    console.warn("[api/upload] Payment evidence cleanup failed");
  }
}

async function saveLocally(
  bytes: Buffer,
  bucket: UploadBucket,
  extension: string,
  originalName: string,
): Promise<{ url: string; publicId: string; bytes: number; cleanupPaymentUpload?: () => Promise<void> }> {
  const target = path.join(UPLOAD_ROOT, bucket);
  // mode affects only newly created directories, never chmods existing storage.
  await mkdir(target, { recursive: true, ...(bucket === UPLOAD_BUCKETS.payments ? { mode: 0o700 } : {}) });

  const safeName = originalName
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9-_]/g, "-")
    .slice(0, 60);
  let fileName: string;
  let cleanupPaymentUpload: (() => Promise<void>) | undefined;
  if (bucket === UPLOAD_BUCKETS.payments) {
    // Payment evidence is immutable. Even a UUID collision must never replace
    // an already-referenced file. Other upload purposes keep their behavior.
    let created: string | undefined;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `${randomUUID()}.${extension}`;
      const file = path.join(target, candidate);
      // Split allocation from writing: a rejected open owns nothing, whereas a
      // rejected write may have left a partial file that THIS request created.
      const handle = await open(file, "wx", 0o600).catch((error: unknown) => {
        if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") return null;
        throw error;
      });
      if (!handle) continue;
      let cleanup: (() => Promise<void>) | undefined;
      try {
        const identity = await handle.stat({ bigint: true });
        cleanup = () => cleanupOwnedPaymentFile(file, identity);
        await handle.writeFile(bytes);
        await handle.close();
        created = candidate;
        cleanupPaymentUpload = cleanup;
        break;
      } catch (error) {
        if (cleanup) await cleanup();
        else console.warn("[api/upload] Payment evidence cleanup skipped: file identity unavailable");
        try { await handle.close(); }
        catch { console.warn("[api/upload] Payment evidence file close failed"); }
        throw error; // Cleanup must never replace the original failure.
      }
    }
    if (!created) throw new Error("Could not allocate payment evidence storage");
    fileName = created;
  } else {
    fileName = `${Date.now()}-${safeName || "asset"}.${extension}`;
    await writeFile(path.join(target, fileName), bytes);
  }

  return {
    // Payment evidence uses an authenticated delivery namespace; storage stays unchanged.
    url: bucket === UPLOAD_BUCKETS.payments
      ? `${UPLOAD_URL_PREFIX}/mukra/payments/${fileName}`
      : `${UPLOAD_URL_PREFIX}/${bucket}/${fileName}`,
    publicId: `local:${bucket}/${fileName}`,
    bytes: bytes.byteLength,
    ...(cleanupPaymentUpload ? { cleanupPaymentUpload } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/*  POST — multipart upload                                                    */
/* -------------------------------------------------------------------------- */

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const queryPurposeValues = request.nextUrl.searchParams.getAll("purpose");

  // Require an active, database-verified session before buffering multipart data.
  const verifiedUser = await getVerifiedSessionUser();
  if (!verifiedUser) {
    return failure("Authentication required. Sign in to upload files.", 401);
  }

  // Reject unapproved query-string purposes early before reading request body.
  let earlyQueryPurpose: UploadPurpose | undefined;
  for (const rawQueryPurpose of queryPurposeValues) {
    const normalizedQueryPurpose = rawQueryPurpose.trim().toLowerCase();
    if (!normalizedQueryPurpose || !PURPOSE_ALIASES.has(normalizedQueryPurpose)) {
      return failure("Upload purpose is not permitted", 403);
    }
    const mappedPurpose = PURPOSE_ALIASES.get(normalizedQueryPurpose);
    if (!mappedPurpose) {
      return failure("Upload purpose is not permitted", 403);
    }
    if (earlyQueryPurpose !== undefined && earlyQueryPurpose !== mappedPurpose) {
      return failure("Conflicting upload purpose values", 400);
    }
    earlyQueryPurpose = mappedPurpose;
    if (mappedPurpose === "hero") {
      const heroGate = requireRole(
        { user: verifiedUser },
        rolesForPermission("settings:write"),
      );
      if (!heroGate.ok) {
        return failure(heroGate.message, heroGate.reason === "unauthenticated" ? 401 : 403);
      }
    }
  }

  const key = `user:${verifiedUser.id}:${clientIp(request.headers)}`;
  const limit = limiter.check(key);
  if (!limit.ok) return failure(`Too many uploads — try again in ${limit.retryAfter}s`, 429);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return failure("Expected multipart/form-data", 400);
  }

  const target = resolveUploadTarget(
    queryPurposeValues,
    form.getAll("purpose"),
    form.getAll("folder"),
  );
  if (!target.ok) {
    return failure(target.error, target.status);
  }

  const isHeroUpload = target.purpose === "hero";
  if (isHeroUpload) {
    /* Hero/banner media is the SEO manager's surface (plus super admins). */
    const gate = requireRole(
      { user: verifiedUser },
      rolesForPermission("settings:write"),
    );
    if (!gate.ok) return failure(gate.message, gate.reason === "unauthenticated" ? 401 : 403);
  } else if (target.purpose === "return") {
    const formOrderId = form.get("orderId");
    if (formOrderId !== null && typeof formOrderId !== "string") {
      return failure("Invalid order ID", 400);
    }
    const orderId = (
      typeof formOrderId === "string"
        ? formOrderId
        : (request.nextUrl.searchParams.get("orderId") ?? "")
    ).trim();
    if (!orderId) {
      return failure("Order ID is required for return evidence uploads", 400);
    }
    if (orderId.length > 128 || /[\u0000-\u001F\u007F]/.test(orderId)) {
      return failure("Invalid order ID", 400);
    }

    let order: { id: string; userId: string | null; status: string } | null;
    try {
      order = await requireDatabase(async (db) =>
        (await db.order.findFirst({
          where: { id: orderId },
          select: { id: true, userId: true, status: true },
        })) as { id: string; userId: string | null; status: string } | null,
      );
    } catch {
      return failure("Order verification is temporarily unavailable", 503);
    }

    if (!order || order.userId !== verifiedUser.id) {
      return failure("You do not have permission to upload return evidence for this order", 403);
    }
    if (order.status !== "DELIVERED") {
      return failure("Return evidence can only be uploaded for delivered orders", 403);
    }
  } else if (target.purpose !== "payment") {
    return failure("Upload purpose is not permitted", 403);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return failure("No file provided", 400);

  const validation = (isHeroUpload ? validateHeroUploadFile : validateUploadFile)({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (!validation.ok) return failure(validation.error ?? "That file can't be uploaded", 400);

  const buffer = Buffer.from(await file.arrayBuffer());
  let extension = file.name.split(".").pop()?.toLowerCase() ?? "bin";

  // Customer images must really be images — a renamed PDF/HTML file is refused.
  if (!isHeroUpload) {
    const sniffed = sniffImageType(buffer);
    if (!sniffed || sniffed === "image/avif") {
      return failure("That file isn't a valid JPEG, PNG or WebP image", 400);
    }
    extension = MEDIA_IMAGE_EXTENSIONS[sniffed];
  }

  const bucket = target.bucket;
  const resourceType = validation.kind === "video" ? "video" : "image";

  // Cloudinary when configured (a failure is reported, not hidden on local
  // disk that may be read-only); local disk otherwise so uploads still work.
  let asset: Record<string, unknown>;
  let cleanupPaymentUpload: (() => Promise<void>) | undefined;
  // Generated here, not copied from attacker-controlled request headers.
  const paymentUploadAttemptId = target.purpose === "payment" ? randomBytes(16).toString("hex") : undefined;
  let useCloudinary = isCloudinaryConfigured();
  if (target.purpose === "payment") {
    try {
      assertPaymentEvidenceAuthorizationConfigured();
      useCloudinary = paymentEvidenceUsesCloudinary();
    } catch {
      raiseSystemAlert("PAYMENT_EVIDENCE_CONFIG_INVALID", { correlationId: paymentUploadAttemptId });
      return NextResponse.json({ data: null, error: "Private payment evidence storage is unavailable", success: false }, { status: 503, headers: PRIVATE_EVIDENCE_HEADERS });
    }
  }
  if (useCloudinary) {
    if (target.purpose === "payment") {
      try {
        asset = { ...await uploadPrivatePaymentEvidence(buffer, paymentUploadAttemptId) };
      } catch {
        raiseSystemAlert("PAYMENT_EVIDENCE_UPLOAD_FAILED", { correlationId: paymentUploadAttemptId });
        return NextResponse.json({ data: null, error: "Private payment evidence storage is unavailable", success: false }, { status: 503, headers: PRIVATE_EVIDENCE_HEADERS });
      }
    } else {
      const remote = await uploadToCloudinary(
        { buffer, mimetype: file.type, originalName: file.name },
        `mukra/${bucket}`,
        resourceType,
      );
      if (!remote) {
        raiseSystemAlert("UPLOAD_PROVIDER_FAILED");
        return failure("The upload to Cloudinary failed — try again", 502);
      }
      asset = { ...remote };
    }
  } else {
    try {
      const { cleanupPaymentUpload: cleanup, ...stored } = await saveLocally(buffer, bucket, extension, file.name);
      cleanupPaymentUpload = cleanup;
      asset = {
        ...stored,
        provider: "local",
        format: extension,
      };
    } catch (error) {
      if (target.purpose === "payment") {
        console.error("[api/upload] Payment evidence storage failed");
        raiseSystemAlert("PAYMENT_EVIDENCE_STORAGE_UNAVAILABLE", { correlationId: paymentUploadAttemptId });
      } else console.error("[api/upload] local upload failed:", error);
      return failure("Uploads are unavailable right now — please try again later", 503);
    }
  }

  if (target.purpose === "payment") {
    // Return an uploader-bound upload authorization, never a bare storage
    // reference that a different shopper can submit as their own evidence.
    try {
      asset = {
        url: authorizePaymentEvidenceUpload(String(asset.url), verifiedUser.id),
        provider: asset.provider, bytes: asset.bytes, format: asset.format,
      };
    } catch {
      raiseSystemAlert("PAYMENT_EVIDENCE_AUTHORIZATION_FAILED", { correlationId: paymentUploadAttemptId });
      if (cleanupPaymentUpload) await cleanupPaymentUpload();
      else if (useCloudinary) {
        // The existing SDK helper deletes public assets by name; it cannot
        // establish ownership for a safe authenticated-asset rollback.
        reportPaymentEvidenceUploadFailure(paymentUploadAttemptId ?? "unavailable", "authorization");
      }
      return NextResponse.json({ data: null, error: "Private payment evidence authorization is unavailable", success: false }, { status: 503, headers: PRIVATE_EVIDENCE_HEADERS });
    }
  }

  return NextResponse.json(
    {
      data: {
        ...asset,
        kind: validation.kind,
        provider: useCloudinary ? "cloudinary" : "local",
        storage: useCloudinary ? "cloudinary" : ".uploads",
      },
      error: null,
      success: true,
    },
    { status: 201, ...(target.purpose === "payment" ? { headers: PRIVATE_EVIDENCE_HEADERS } : {}) },
  );
}

/* -------------------------------------------------------------------------- */
/*  DELETE — console images only (?publicId=…[&url=…])                         */
/* -------------------------------------------------------------------------- */

/**
 * Kept for older console builds. It now requires a media role and delegates
 * to the same guarded delete as `DELETE /api/admin/upload` (managed folders
 * only, folder owner only, never an image a saved record still uses).
 */
export async function DELETE(request: NextRequest): Promise<NextResponse<ApiResponse<unknown>>> {
  const gate = await requireActionRole(rolesForPermission("media:upload"));
  if (!gate.ok) return failure(gate.message, gate.reason === "unauthenticated" ? 401 : 403);

  const publicId = request.nextUrl.searchParams.get("publicId")?.trim();
  if (!publicId) return failure("publicId is required", 400);

  try {
    const removed = await deleteManagedImage(gate.user.role, {
      publicId,
      url: request.nextUrl.searchParams.get("url"),
    });
    return NextResponse.json({
      data: {
        deleted: true,
        result: removed.result,
        provider: publicId.startsWith("local:") ? "local" : "cloudinary",
      },
      error: null,
      success: true,
    });
  } catch (error) {
    if (error instanceof MediaError) return failure(error.message, error.status);
    console.error("[api/upload] delete failed:", error);
    return failure("The image couldn't be deleted — try again", 500);
  }
}
