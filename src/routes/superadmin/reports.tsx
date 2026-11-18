import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { AuditAndReportsTab } from "@/components/admin/AuditAndReportsTab";

export const Route = createFileRoute("/superadmin/reports")({
  head: () => ({
    meta: [
      { title: "Reports & Analytics · Super Admin · RSP MediBill" },
      { name: "description", content: "Performance metrics, client adoption, and financial summaries." },
    ],
  }),
  component: ReportsPage,
});

function ReportsPage() {
  const { clients, commissions, withdrawals } = useSuperAdminData();

  return (
    <AuditAndReportsTab
      clients={clients}
      commissions={commissions}
      withdrawals={withdrawals}
    />
  );
}
