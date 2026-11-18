import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { DashboardTab } from "@/components/admin/DashboardTab";

export const Route = createFileRoute("/superadmin/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard · Super Admin · RSP MediBill" },
      { name: "description", content: "Master operations and referral management dashboard for RSP MediBill." },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const { clients, partners, commissions, withdrawals, onOpenAddClient, onOpenAddPartner } = useSuperAdminData();

  return (
    <DashboardTab
      clients={clients}
      partners={partners}
      commissions={commissions}
      withdrawals={withdrawals}
      onNavigateTab={() => {}}
      onOpenAddClient={onOpenAddClient}
      onOpenAddPartner={onOpenAddPartner}
    />
  );
}
