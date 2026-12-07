import { requireAdminSection } from "@/lib/auth";

/**
 * RBAC gate for System Health & Alerts — super admins only.
 *
 * `middleware.ts` already blocks the route at the edge (`/admin/alerts` maps to
 * the `alerts` section in `lib/rbac.ts`); this layout re-checks on the server
 * against the live database role, so the page can never render for any other
 * role, and `resolveSystemAlertAction` re-checks a third time before it writes.
 */
export default async function AdminAlertsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await requireAdminSection("alerts");

  return <>{children}</>;
}
