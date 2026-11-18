import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyAdminSession } from "@/lib/supabase-auth";

export const Route = createFileRoute("/superadmin/")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const admin = await verifyAdminSession();
      if (!admin) {
        throw redirect({ to: "/superadmin/login" });
      }
      throw redirect({ to: "/superadmin/dashboard" });
    }
  },
  component: () => null,
});
