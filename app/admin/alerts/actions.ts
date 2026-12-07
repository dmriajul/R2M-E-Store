"use server";

/**
 * System Health & Alerts Server Actions — SUPER_ADMIN only (`system:read`).
 *
 * Kept out of `app/admin/actions.ts` on purpose: that file is large and is
 * executed as source by existing tests. Same rules apply here: auth first
 * (a Server Action is a public POST endpoint), Zod-validate every argument,
 * never fake a write.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionRole } from "@/lib/auth";
import { resolveSystemAlert, type ResolveOutcome } from "@/lib/data/system-alerts";
import { rolesForPermission } from "@/lib/rbac";

export type ResolveSystemAlertResult =
  | { ok: true; outcome: "resolved" }
  | { ok: false; outcome: ResolveOutcome | "unauthorized" | "invalid"; error: string };

const resolveSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  /** The occurrence count the console displayed. */
  count: z.number().int().min(1).max(2_147_483_647),
  /** The `lastSeenAt` the console displayed (ISO 8601). */
  lastSeenAt: z.string().datetime({ offset: true }),
});

const OUTCOME_COPY: Record<Exclude<ResolveOutcome, "resolved">, string> = {
  recurred: "This alert happened again after the page loaded — it was left open. Review the latest occurrence and resolve again.",
  already_resolved: "This alert was already resolved.",
  not_found: "That alert no longer exists — reload the page.",
  unconfigured: "Alert storage is not configured (DATABASE_URL is missing).",
  not_initialised: "Alert storage is not initialised yet — the SystemAlert table has not been created.",
  unavailable: "Alert storage is temporarily unavailable — try again.",
};

export async function resolveSystemAlertAction(input: unknown): Promise<ResolveSystemAlertResult> {
  const gate = await requireActionRole(rolesForPermission("system:read"));
  if (!gate.ok) return { ok: false, outcome: "unauthorized", error: gate.message };

  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, outcome: "invalid", error: "Invalid alert reference — reload the page." };

  const outcome = await resolveSystemAlert({ ...parsed.data, resolvedById: gate.user.id });
  if (outcome === "resolved") {
    revalidatePath("/admin/alerts");
    revalidatePath("/admin");
    return { ok: true, outcome };
  }
  return { ok: false, outcome, error: OUTCOME_COPY[outcome] };
}
