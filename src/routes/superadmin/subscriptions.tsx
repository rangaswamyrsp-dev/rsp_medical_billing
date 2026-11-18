import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { LocationsAndPlansTab } from "@/components/admin/LocationsAndPlansTab";

export const Route = createFileRoute("/superadmin/subscriptions")({
  head: () => ({
    meta: [
      { title: "Subscriptions & Billing · Super Admin · RSP MediBill" },
      { name: "description", content: "Subscription management and payment tracking." },
    ],
  }),
  component: SubscriptionsPage,
});

function SubscriptionsPage() {
  const { locations, plans, loadAllData } = useSuperAdminData();

  return <LocationsAndPlansTab locations={locations} plans={plans} onRefresh={loadAllData} />;
}
