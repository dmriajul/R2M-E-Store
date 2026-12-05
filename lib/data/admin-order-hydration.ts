import "server-only";
import { hasPermission } from "@/lib/rbac";
import { getAdminOrders } from "@/lib/data/admin-orders";
import type { AdminRole, AdminOrder } from "@/types";

/** Authorize before querying or serializing. Empty also clears a previous role's client cache. */
export async function loadAdminOrderHydration(role: AdminRole): Promise<AdminOrder[]> {
  if (!hasPermission(role, "orders:read")) return [];
  return getAdminOrders();
}
