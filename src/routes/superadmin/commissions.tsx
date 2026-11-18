import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { CommissionsTab } from "@/components/admin/CommissionsTab";

export const Route = createFileRoute("/superadmin/commissions")({
  head: () => ({
    meta: [
      { title: "Referral Commissions · Super Admin · RSP MediBill" },
      { name: "description", content: "Audit and verify partner referral commissions and Stage 5 bonuses." },
    ],
  }),
  component: CommissionsPage,
});

function CommissionsPage() {
  const { commissions, partners, loadAllData } = useSuperAdminData();

  return (
    <CommissionsTab
      commissions={commissions}
      partners={partners}
      onRefresh={loadAllData}
    />
  );
}
