import { createFileRoute, Outlet, useLocation, redirect } from "@tanstack/react-router";
import { SuperAdminPortalLayout } from "@/components/admin/SuperAdminPortalLayout";
import { verifyAdminSession } from "@/lib/supabase-auth";

export const Route = createFileRoute("/superadmin")({
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/superadmin/login") {
      return;
    }
    if (typeof window !== "undefined") {
      const admin = await verifyAdminSession();
      if (!admin) {
        throw redirect({ to: "/superadmin/login" });
      }
    }
  },
  component: SuperAdminLayout,
});

function SuperAdminLayout() {
  const location = useLocation();

  if (location.pathname === "/superadmin/login") {
    return <Outlet />;
  }

  return (
    <SuperAdminPortalLayout>
      <Outlet />
    </SuperAdminPortalLayout>
  );
}

