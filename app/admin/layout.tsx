import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminDataHydrator } from "@/components/admin/AdminDataHydrator";
import { AdminSessionProvider } from "@/components/admin/AdminSessionProvider";
import { requireAdminSection } from "@/lib/auth";
import { getAdminProducts } from "@/lib/data/admin-products";
import { loadAdminOrderHydration } from "@/lib/data/admin-order-hydration";
import { getAdminCategories } from "@/lib/data/categories";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Admin · Mukra" },
  description: "MUKRA operations console — products, orders and inventory.",
  robots: { index: false, follow: false },
};

/**
 * The console reads live records on every request, so the whole `/admin`
 * segment renders dynamically (never a build-time snapshot of the catalogue).
 */
export const dynamic = "force-dynamic";

/**
 * Console layout. It sits outside the `(shop)` route group on purpose: the admin
 * area has its own shell rather than the storefront Navbar/Footer.
 *
 * **Access control.** `requireAdminSection("dashboard")` resolves the Auth.js
 * session and redirects anyone without a console role (`/login` for guests,
 * `/unauthorized` for shoppers). The dashboard itself is open to all four
 * console roles — each `/admin/<section>` layout narrows that further, so
 * `/admin/coupons` is super-admin only while `/admin/orders` is support. The
 * middleware enforces the same matrix at the edge; this is the server-side
 * second layer (and the source of the session the UI renders).
 *
 * Order records are loaded only for roles with orders:read, before anything
 * is passed to a client component. Other roles receive an empty order list.
 * Authorized collections load from Postgres, or `null` when the read fails
 * (logged, not thrown) so a broken connection renders empty tables with a notice
 * instead of white-screening the
 * console. There is no demo dataset: an empty database shows empty tables.
 */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireAdminSection("dashboard");

  const [products, orders, categories] = await Promise.all([
    getAdminProducts().catch((error: unknown) => {
      console.error("[admin] Could not load products", error);
      return null;
    }),
    loadAdminOrderHydration(user.role).catch(() => {
      console.error("[admin] Could not load orders", {
        event: "admin_order_hydration_failure", correlationId: randomUUID(),
      });
      return null;
    }),
    getAdminCategories().catch((error: unknown) => {
      console.error("[admin] Could not load categories", error);
      return null;
    }),
  ]);

  return (
    <AdminSessionProvider user={user}>
      <AdminDataHydrator products={products} orders={orders} categories={categories}>
        <AdminShell>{children}</AdminShell>
      </AdminDataHydrator>
    </AdminSessionProvider>
  );
}
