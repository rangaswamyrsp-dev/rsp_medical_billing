import { createFileRoute } from "@tanstack/react-router";
import { MedicineDataEntryView } from "@/components/medicines/MedicineDataEntryView";

export const Route = createFileRoute("/_app/medicines_/data-entry")({
  head: () => ({
    meta: [
      { title: "Medicine Data Entry · Opening Stock · RSP MediBill" },
      { name: "description", content: "Fast intelligent medicine data entry and opening stock onboarding." },
    ],
  }),
  component: MedicineDataEntryPage,
});

function MedicineDataEntryPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
      <MedicineDataEntryView />
    </div>
  );
}
