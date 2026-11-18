import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { DemoRequestsTab } from "@/components/admin/DemoRequestsTab";

export const Route = createFileRoute("/superadmin/demo-requests")({
  head: () => ({
    meta: [
      { title: "Demo Evaluation Requests · Super Admin · RSP MediBill" },
      { name: "description", content: "Review and schedule medical billing software trial requests." },
    ],
  }),
  component: DemoRequestsPage,
});

function DemoRequestsPage() {
  const { clients, partners, loadAllData } = useSuperAdminData();

  return (
    <DemoRequestsTab
      clients={clients}
      partners={partners}
      onRefresh={loadAllData}
    />
  );
}
