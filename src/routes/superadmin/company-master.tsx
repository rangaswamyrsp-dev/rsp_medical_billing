import { createFileRoute } from "@tanstack/react-router";
import { MasterDataManagementTab } from "@/components/admin/MasterDataManagementTab";

export const Route = createFileRoute("/superadmin/company-master")({
  head: () => ({
    meta: [
      { title: "Company Master · Super Admin · RSP MediBill" },
      { name: "description", content: "Master database of pharmaceutical companies." },
    ],
  }),
  component: CompanyMasterPage,
});

function CompanyMasterPage() {
  return <MasterDataManagementTab category="company" />;
}
