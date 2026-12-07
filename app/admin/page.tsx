import { Suspense } from "react";
import AdminDashboard from "@/components/admin/AdminDashboard";
import { SystemHealthSummary } from "@/components/admin/SystemHealthSummary";
import { requireAdminSection } from "@/lib/auth";
import { canAccessSection } from "@/lib/rbac";

/**
 * Console dashboard.
 *
 * A thin server shell: `app/admin/layout.tsx` has already resolved the session
 * and rejected anyone without a console role, and the client component reads it
 * from `AdminSessionProvider` to render the panels this role may see.
 *
 * Super admins also get the server-rendered **System Health** card (unresolved
 * alert counts + configuration checks). It streams in its own Suspense
 * boundary so it never delays the dashboard, and its visibility is decided
 * from the live database role, not the client session.
 */
export default async function AdminDashboardPage() {
  const operator = await requireAdminSection("dashboard");
  const showSystemHealth = canAccessSection(operator.role, "alerts");

  return (
    <AdminDashboard
      systemHealth={
        showSystemHealth ? (
          <Suspense fallback={null}>
            <SystemHealthSummary />
          </Suspense>
        ) : undefined
      }
    />
  );
}
