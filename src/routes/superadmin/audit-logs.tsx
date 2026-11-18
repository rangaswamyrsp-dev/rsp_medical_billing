import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { AuditAndReportsTab } from "@/components/admin/AuditAndReportsTab";

export const Route = createFileRoute("/superadmin/audit-logs")({
  head: () => ({
    meta: [
      { title: "Audit Logs · Super Admin · RSP MediBill" },
      { name: "description", content: "Immutable system activity logs and compliance history." },
    ],
  }),
  component: AuditLogsPage,
});

function AuditLogsPage() {
  const { clients, commissions, withdrawals } = useSuperAdminData();

  return (
    <AuditAndReportsTab
      clients={clients}
      commissions={commissions}
      withdrawals={withdrawals}
    />
  );
}
