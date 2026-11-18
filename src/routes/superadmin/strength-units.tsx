import { createFileRoute } from "@tanstack/react-router";
import { MasterDataManagementTab } from "@/components/admin/MasterDataManagementTab";

export const Route = createFileRoute("/superadmin/strength-units")({
  head: () => ({
    meta: [
      { title: "Strength Units · Super Admin · RSP MediBill" },
      { name: "description", content: "Master database of strength measurement units." },
    ],
  }),
  component: StrengthUnitsPage,
});

function StrengthUnitsPage() {
  return <MasterDataManagementTab category="strength" />;
}
