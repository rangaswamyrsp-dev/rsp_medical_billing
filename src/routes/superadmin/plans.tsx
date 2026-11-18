import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { SubscriptionPlansTab } from "@/components/admin/SubscriptionPlansTab";

export const Route = createFileRoute("/superadmin/plans")({
  head: () => ({
    meta: [
      { title: "Plans & Pricing · Super Admin · RSP MediBill" },
      { name: "description", content: "Subscription tiers, pricing plans, and feature configurations." },
    ],
  }),
  component: PlansPage,
});

function PlansPage() {
  const { plans, loadAllData } = useSuperAdminData();

  return <SubscriptionPlansTab plans={plans} onRefresh={loadAllData} />;
}
