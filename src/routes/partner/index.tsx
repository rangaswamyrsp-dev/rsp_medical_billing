import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";

export const Route = createFileRoute("/partner/")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const partner = await verifyPartnerSession();
      if (!partner) {
        throw redirect({ to: "/partner/login" });
      }
      if (partner.must_change_password) {
        throw redirect({ to: "/partner/set-password" });
      }
      throw redirect({ to: "/partner/dashboard" });
    }
  },
  component: () => null,
});
