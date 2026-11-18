import { createFileRoute } from "@tanstack/react-router";
import { MasterDataManagementTab } from "@/components/admin/MasterDataManagementTab";

export const Route = createFileRoute("/superadmin/dosage-forms")({
  head: () => ({
    meta: [
      { title: "Dosage Forms · Super Admin · RSP MediBill" },
      { name: "description", content: "Master database of dosage formulation types." },
    ],
  }),
  component: DosageFormsPage,
});

function DosageFormsPage() {
  return <MasterDataManagementTab category="dosage" />;
}
