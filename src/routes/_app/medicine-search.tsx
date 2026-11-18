import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { MedicineSearchEngine } from "@/components/catalogue/MedicineSearchEngine";
import { type CatalogueMedicine } from "@/lib/catalogue-supabase";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/medicine-search")({
  head: () => ({
    meta: [
      { title: "Medicine Search Engine · RSP MediBill" },
      { name: "description", content: "Global pharmaceutical medicine search and formulation intelligence." },
    ],
  }),
  component: ShopMedicineSearchPage,
});

function ShopMedicineSearchPage() {
  const navigate = useNavigate();

  const handleAddToInventory = (med: CatalogueMedicine) => {
    toast.info(`Staging ${med.brand_name} for shop inventory onboarding.`);
    // Navigate to medicines with prefilled search or staging
    navigate({
      to: "/medicines",
      search: () => ({ addName: med.brand_name }),
    });
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
      <MedicineSearchEngine
        isSuperAdmin={false}
        onAddToShopInventory={handleAddToInventory}
      />
    </div>
  );
}
