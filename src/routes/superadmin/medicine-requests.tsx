import { createFileRoute } from "@tanstack/react-router";
import { MedicineRequestsTab } from "@/components/admin/MedicineRequestsTab";

export const Route = createFileRoute("/superadmin/medicine-requests")({
  head: () => ({
    meta: [
      { title: "Medicine Catalogue Requests · Super Admin · RSP MediBill" },
      { name: "description", content: "Review and approve missing medicine requests submitted by shop users." },
    ],
  }),
  component: MedicineRequestsPage,
});

function MedicineRequestsPage() {
  return <MedicineRequestsTab />;
}
