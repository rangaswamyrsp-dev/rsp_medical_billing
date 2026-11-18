import { createFileRoute } from "@tanstack/react-router";
import { MasterDataManagementTab } from "@/components/admin/MasterDataManagementTab";

export const Route = createFileRoute("/superadmin/medicine-types")({
  head: () => ({
    meta: [
      { title: "Medicine Types · Super Admin · RSP MediBill" },
      { name: "description", content: "Master database of medicine categories." },
    ],
  }),
  component: MedicineTypesPage,
});

function MedicineTypesPage() {
  return <MasterDataManagementTab category="type" />;
}
