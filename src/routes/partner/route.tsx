import { createFileRoute, Outlet, useLocation, redirect } from "@tanstack/react-router";
import { PartnerPortalLayout } from "@/components/partner/PartnerPortalLayout";
import { verifyPartnerSession } from "@/lib/supabase-auth";

const PUBLIC_PARTNER_ROUTES = [
  "/partner/login",
  "/partner/reset-request",
  "/partner/set-password",
];

export const Route = createFileRoute("/partner")({
  beforeLoad: async ({ location }) => {
    if (PUBLIC_PARTNER_ROUTES.some((path) => location.pathname.startsWith(path))) {
      return;
    }
    if (typeof window !== "undefined") {
      const partner = await verifyPartnerSession();
      if (!partner) {
        throw redirect({ to: "/partner/login" });
      }
      if (partner.must_change_password) {
        throw redirect({ to: "/partner/set-password" });
      }
    }
  },
  component: PartnerRouteLayout,
});

function PartnerRouteLayout() {
  const location = useLocation();

  if (PUBLIC_PARTNER_ROUTES.some((path) => location.pathname.startsWith(path))) {
    return <Outlet />;
  }

  return (
    <PartnerPortalLayout>
      <Outlet />
    </PartnerPortalLayout>
  );
}

