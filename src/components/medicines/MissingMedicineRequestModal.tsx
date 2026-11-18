import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PlusCircle, Send, Sparkles, Building2, Pill, CheckCircle2, AlertCircle } from "lucide-react";
import { submitMedicineCatalogueRequest } from "@/lib/data-entry-supabase";
import { getUser } from "@/lib/auth";
import { toast } from "sonner";

interface MissingMedicineRequestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  initialQuery?: string;
  onSuccess?: () => void;
}

export function MissingMedicineRequestModal({
  open,
  onOpenChange,
  tenantId,
  initialQuery = "",
  onSuccess,
}: MissingMedicineRequestModalProps) {
  const currentUser = getUser();

  const [medicineName, setMedicineName] = useState(initialQuery);
  const [manufacturer, setManufacturer] = useState("");
  const [drugComposition, setDrugComposition] = useState("");
  const [strength, setStrength] = useState("");
  const [dosageForm, setDosageForm] = useState("Tablet");
  const [type, setType] = useState("Tablet");
  const [classification, setClassification] = useState<"Ethical" | "Generic">("Ethical");
  const [packSize, setPackSize] = useState("10");
  const [packUnit, setPackUnit] = useState("Strip");
  const [hsnCode, setHsnCode] = useState("");
  const [mrpInr, setMrpInr] = useState("");
  const [additionalNotes, setAdditionalNotes] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (initialQuery && open) {
      setMedicineName(initialQuery);
    }
  }, [initialQuery, open]);

  const resetForm = () => {
    setMedicineName("");
    setManufacturer("");
    setDrugComposition("");
    setStrength("");
    setDosageForm("Tablet");
    setType("Tablet");
    setClassification("Ethical");
    setPackSize("10");
    setPackUnit("Strip");
    setHsnCode("");
    setMrpInr("");
    setAdditionalNotes("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medicineName.trim()) {
      toast.error("Please enter medicine name.");
      return;
    }
    if (!manufacturer.trim()) {
      toast.error("Please enter manufacturer name.");
      return;
    }
    if (!drugComposition.trim()) {
      toast.error("Please enter active drug composition.");
      return;
    }

    setIsSubmitting(true);
    try {
      const parsedMrp = mrpInr.trim() ? Number(mrpInr.trim()) : null;
      if (parsedMrp !== null && (isNaN(parsedMrp) || parsedMrp < 0)) {
        toast.error("MRP must be a non-negative number.");
        setIsSubmitting(false);
        return;
      }

      const res = await submitMedicineCatalogueRequest({
        tenant_id: tenantId,
        requested_by: currentUser?.authUid || currentUser?.id || "unknown",
        requested_by_name: currentUser?.name || currentUser?.phone || "Shop User",
        medicine_name: medicineName.trim(),
        manufacturer: manufacturer.trim(),
        drug_composition: drugComposition.trim(),
        strength: strength.trim() || undefined,
        dosage_form: dosageForm || undefined,
        types: type || undefined,
        ethical_generic_classification: classification,
        pack_size: packSize.trim() || undefined,
        pack_unit: packUnit.trim() || undefined,
        hsn_code: hsnCode.trim() || undefined,
        mrp_inr: parsedMrp,
        additional_information: additionalNotes.trim() || undefined,
      });

      if (res.success) {
        toast.success("Medicine request submitted successfully! Super Admin will review and add it to the central catalogue.");
        resetForm();
        onOpenChange(false);
        onSuccess?.();
      } else {
        toast.error(`Submission failed: ${res.error}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-6">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-lg bg-emerald-100 flex items-center justify-center text-[#08A66A]">
              <PlusCircle className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Request to Add New Medicine</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Cannot find the medicine in Global Catalogue? Submit details for Super Admin review and central integration.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto py-2 pr-1 space-y-4 text-xs">
          {/* Main Attributes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <Label className="text-xs font-semibold">
                Medicine / Brand Name <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={medicineName}
                onChange={(e) => setMedicineName(e.target.value)}
                placeholder="e.g. Almox 500, Dolo 650, Augmentin 625"
                required
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">
                Manufacturer / Marketing Co <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="e.g. Alkem Laboratories, Cipla, Sun Pharma"
                required
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">
                Drug Composition (Salt) <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={drugComposition}
                onChange={(e) => setDrugComposition(e.target.value)}
                placeholder="e.g. Paracetamol, Amoxicillin + Clavulanic Acid"
                required
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Strength / Potency</Label>
              <Input
                value={strength}
                onChange={(e) => setStrength(e.target.value)}
                placeholder="e.g. 500 mg, 650 mg, 10 mg/5ml"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Dosage Form</Label>
              <Select value={dosageForm} onValueChange={setDosageForm}>
                <SelectTrigger className="mt-1 h-9 text-xs">
                  <SelectValue placeholder="Select dosage form" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Tablet">Tablet</SelectItem>
                  <SelectItem value="Capsule">Capsule</SelectItem>
                  <SelectItem value="Syrup">Syrup</SelectItem>
                  <SelectItem value="Injection">Injection</SelectItem>
                  <SelectItem value="Ointment">Ointment / Gel</SelectItem>
                  <SelectItem value="Drops">Eye/Ear Drops</SelectItem>
                  <SelectItem value="Suspension">Suspension</SelectItem>
                  <SelectItem value="Inhaler">Inhaler</SelectItem>
                  <SelectItem value="Powder">Powder</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-semibold">Classification</Label>
              <Select value={classification} onValueChange={(v: "Ethical" | "Generic") => setClassification(v)}>
                <SelectTrigger className="mt-1 h-9 text-xs">
                  <SelectValue placeholder="Select classification" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Ethical">Ethical (Branded)</SelectItem>
                  <SelectItem value="Generic">Generic</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-semibold">Type</Label>
              <Input
                value={type}
                onChange={(e) => setType(e.target.value)}
                placeholder="e.g. Tablet, Syrup, Capsule"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Pack Size</Label>
              <Input
                value={packSize}
                onChange={(e) => setPackSize(e.target.value)}
                placeholder="e.g. 10, 15, 100ml"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Pack Unit</Label>
              <Input
                value={packUnit}
                onChange={(e) => setPackUnit(e.target.value)}
                placeholder="e.g. Strip, Bottle, Tube, Vial"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">HSN Code (Optional)</Label>
              <Input
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                placeholder="e.g. 30049099"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Expected MRP (₹ Optional)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={mrpInr}
                onChange={(e) => setMrpInr(e.target.value)}
                placeholder="e.g. 120.50"
                className="mt-1 h-9 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <Label className="text-xs font-semibold">Additional Notes / Packaging Details</Label>
              <Textarea
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Any additional details e.g. Schedule H1, storage requirements, brand variant..."
                rows={2}
                className="mt-1 text-xs resize-none"
              />
            </div>
          </div>

          <DialogFooter className="pt-3 border-t flex items-center justify-between sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="bg-[#08A66A] hover:bg-[#068e59] text-white text-xs gap-1.5 px-4 font-semibold"
            >
              <Send className="h-3.5 w-3.5" />
              {isSubmitting ? "Submitting..." : "Submit Medicine Request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
