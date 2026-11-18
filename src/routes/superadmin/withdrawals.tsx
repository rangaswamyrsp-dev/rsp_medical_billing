import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { WithdrawalsTab } from "@/components/admin/WithdrawalsTab";

export const Route = createFileRoute("/superadmin/withdrawals")({
  head: () => ({
    meta: [
      { title: "Withdrawal Requests · Super Admin · RSP MediBill" },
      { name: "description", content: "Review and process partner wallet payouts and bank transfers." },
    ],
  }),
  component: WithdrawalsPage,
});

function WithdrawalsPage() {
  const { withdrawals, partners, loadAllData } = useSuperAdminData();

  return (
    <WithdrawalsTab
      withdrawals={withdrawals}
      partners={partners}
      onRefresh={loadAllData}
    />
  );
}
