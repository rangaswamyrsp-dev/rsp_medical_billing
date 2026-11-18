import { createFileRoute } from "@tanstack/react-router";
import { MedicineSearchEngine } from "@/components/catalogue/MedicineSearchEngine";

export const Route = createFileRoute("/superadmin/medicine-search")({
  head: () => ({
    meta: [
      { title: "Medicine Search Engine · Super Admin · RSP MediBill" },
      { name: "description", content: "Global pharmaceutical medicine search and formulation engine." },
    ],
  }),
  component: SuperAdminMedicineSearchPage,
});

function SuperAdminMedicineSearchPage() {
  return <MedicineSearchEngine isSuperAdmin={true} />;
}
