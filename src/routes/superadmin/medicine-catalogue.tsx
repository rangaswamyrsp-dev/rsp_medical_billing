import { createFileRoute } from "@tanstack/react-router";
import { MedicineCatalogueTab } from "@/components/admin/MedicineCatalogueTab";

export const Route = createFileRoute("/superadmin/medicine-catalogue")({
  head: () => ({
    meta: [
      { title: "Global Medicine Catalogue · Super Admin · RSP MediBill" },
      { name: "description", content: "Master reference medicine catalogue for RSP MediBill." },
    ],
  }),
  component: MedicineCataloguePage,
});

function MedicineCataloguePage() {
  return <MedicineCatalogueTab />;
}
