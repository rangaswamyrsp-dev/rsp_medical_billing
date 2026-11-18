import React, { useState, useEffect } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, Plus, Edit2, IndianRupee } from "lucide-react";
import {
  createCatalogueMedicine,
  updateCatalogueMedicine,
  type CatalogueMedicine,
} from "@/lib/catalogue-supabase";
import { toast } from "sonner";

interface AddEditCatalogueModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medicine: CatalogueMedicine | null;
  onSuccess: () => void;
}

export function AddEditCatalogueModal({
  open,
  onOpenChange,
  medicine,
  onSuccess,
}: AddEditCatalogueModalProps) {
  const isEdit = Boolean(medicine);

  // ── Exact 18 Business Attributes ───────────────────────────────────────────
  const [medicineId, setMedicineId] = useState("");
  const [brandName, setBrandName] = useState("");
  const [types, setTypes] = useState("Tablet");
  const [drugComposition, setDrugComposition] = useState("");
  const [strength, setStrength] = useState("");
  const [componentInPack, setComponentInPack] = useState("");
  const [dosageForm, setDosageForm] = useState("Tablet");
  const [classification, setClassification] = useState("Ethical");
  const [prescriptionRequirement, setPrescriptionRequirement] = useState("Rx");
  const [packSize, setPackSize] = useState("10");
  const [packUnit, setPackUnit] = useState("Tabs");
  const [mrpInr, setMrpInr] = useState<string>("");
  const [manufacturer, setManufacturer] = useState("");
  const [marketingCompany, setMarketingCompany] = useState("");
  const [therapeuticClass, setTherapeuticClass] = useState("");
  const [listingStatus, setListingStatus] = useState("Active");
  const [sourceUrl, setSourceUrl] = useState("");
  const [imageLink, setImageLink] = useState("");

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (medicine) {
      setMedicineId(medicine.medicine_id);
      setBrandName(medicine.brand_name);
      setTypes(medicine.types || "Tablet");
      setDrugComposition(medicine.drug_composition || "");
      setStrength(medicine.strength || "");
      setComponentInPack(medicine.component_in_pack || "");
      setDosageForm(medicine.dosage_form || "Tablet");
      setClassification(medicine.ethical_generic_classification || "Ethical");
      setPrescriptionRequirement(medicine.prescription_requirement || "Rx");
      setPackSize(medicine.pack_size || "10");
      setPackUnit(medicine.pack_unit || "Tabs");
      setMrpInr(medicine.mrp_inr !== undefined && medicine.mrp_inr !== null ? String(medicine.mrp_inr) : "");
      setManufacturer(medicine.manufacturer || "");
      setMarketingCompany(medicine.marketing_company || "");
      setTherapeuticClass(medicine.therapeutic_class || "");
      setListingStatus(medicine.listing_status || "Active");
      setSourceUrl(medicine.source_url || "");
      setImageLink(medicine.image_link || "");
    } else {
      const randomSeq = Math.floor(10000 + Math.random() * 90000);
      setMedicineId(`B10-MED-${randomSeq}`);
      setBrandName("");
      setTypes("Tablet");
      setDrugComposition("");
      setStrength("");
      setComponentInPack("");
      setDosageForm("Tablet");
      setClassification("Ethical");
      setPrescriptionRequirement("Rx");
      setPackSize("10");
      setPackUnit("Tabs");
      setMrpInr("");
      setManufacturer("");
      setMarketingCompany("");
      setTherapeuticClass("");
      setListingStatus("Active");
      setSourceUrl("");
      setImageLink("");
    }
  }, [medicine, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!brandName.trim()) {
      toast.error("Brand Name is required.");
      return;
    }
    if (!medicineId.trim()) {
      toast.error("Medicine ID is required.");
      return;
    }

    // Validate MRP if entered
    let parsedMrp: number | null = null;
    if (mrpInr.trim() !== "") {
      const num = Number(mrpInr.trim());
      if (isNaN(num) || num < 0) {
        toast.error("MRP (INR) must be a non-negative number.");
        return;
      }
      parsedMrp = Math.round(num * 100) / 100;
    }

    setSaving(true);
    try {
      if (isEdit && medicine) {
        const res = await updateCatalogueMedicine(medicine.medicine_id, {
          brand_name: brandName.trim(),
          types: types.trim() || null,
          drug_composition: drugComposition.trim() || null,
          strength: strength.trim() || null,
          component_in_pack: componentInPack.trim() || null,
          dosage_form: dosageForm.trim() || null,
          ethical_generic_classification: classification,
          prescription_requirement: prescriptionRequirement.trim() || null,
          pack_size: packSize.trim() || null,
          pack_unit: packUnit.trim() || null,
          mrp_inr: parsedMrp,
          manufacturer: manufacturer.trim() || null,
          marketing_company: marketingCompany.trim() || null,
          therapeutic_class: therapeuticClass.trim() || null,
          listing_status: listingStatus.trim() || "Active",
          source_url: sourceUrl.trim() || null,
          image_link: imageLink.trim() || null,
        });

        if (res.success) {
          toast.success(`Updated ${brandName} successfully.`);
          onSuccess();
          onOpenChange(false);
        } else {
          toast.error(res.error || "Update failed.");
        }
      } else {
        const res = await createCatalogueMedicine({
          medicine_id: medicineId.trim(),
          brand_name: brandName.trim(),
          types: types.trim() || null,
          drug_composition: drugComposition.trim() || null,
          strength: strength.trim() || null,
          component_in_pack: componentInPack.trim() || null,
          dosage_form: dosageForm.trim() || null,
          ethical_generic_classification: classification,
          prescription_requirement: prescriptionRequirement.trim() || null,
          pack_size: packSize.trim() || null,
          pack_unit: packUnit.trim() || null,
          mrp_inr: parsedMrp,
          manufacturer: manufacturer.trim() || null,
          marketing_company: marketingCompany.trim() || null,
          therapeutic_class: therapeuticClass.trim() || null,
          listing_status: listingStatus.trim() || "Active",
          source_url: sourceUrl.trim() || null,
          image_link: imageLink.trim() || null,
        });

        if (res.success) {
          toast.success(`Added ${brandName} to Global Catalogue.`);
          onSuccess();
          onOpenChange(false);
        } else {
          toast.error(res.error || "Failed to create medicine.");
        }
      }
    } catch (err: any) {
      toast.error(`Error: ${err?.message || String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            {isEdit ? <Edit2 className="h-4 w-4 text-blue-600" /> : <Plus className="h-4 w-4 text-blue-600" />}
            {isEdit ? "Edit Catalogue Medicine" : "Add New Medicine to Catalogue"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {isEdit
              ? "Modify details for this central reference medicine across all 18 standard catalogue specifications."
              : "Register a master medicine in the global database using the 18 standard pharmaceutical attributes."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
            {/* 1. Medicine ID */}
            <div>
              <Label className="text-xs font-semibold">1. Medicine ID *</Label>
              <Input
                value={medicineId}
                onChange={(e) => setMedicineId(e.target.value)}
                disabled={isEdit}
                placeholder="e.g. B10-MED-05610"
                className="h-8 text-xs font-mono mt-1"
                required
              />
            </div>

            {/* 2. Brand Name */}
            <div>
              <Label className="text-xs font-semibold">2. Brand Name *</Label>
              <Input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g. AB Phylline Capsule"
                className="h-8 text-xs mt-1"
                required
              />
            </div>

            {/* 3. Types */}
            <div>
              <Label className="text-xs font-semibold">3. Types</Label>
              <Select value={types} onValueChange={setTypes}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Tablet">Tablet</SelectItem>
                  <SelectItem value="Capsule">Capsule</SelectItem>
                  <SelectItem value="Syrup">Syrup</SelectItem>
                  <SelectItem value="Injection">Injection</SelectItem>
                  <SelectItem value="Drops">Drops</SelectItem>
                  <SelectItem value="Ointment">Ointment</SelectItem>
                  <SelectItem value="Suspension">Suspension</SelectItem>
                  <SelectItem value="Gel">Gel</SelectItem>
                  <SelectItem value="Inhaler">Inhaler</SelectItem>
                  <SelectItem value="Cream">Cream</SelectItem>
                  <SelectItem value="Lotion">Lotion</SelectItem>
                  <SelectItem value="Powder">Powder</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 4. Drug Composition */}
            <div className="sm:col-span-2">
              <Label className="text-xs font-semibold">4. Drug Composition (Salt)</Label>
              <Input
                value={drugComposition}
                onChange={(e) => setDrugComposition(e.target.value)}
                placeholder="e.g. Acebrophylline (100 mg) or Paracetamol + Phenylephrine"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 5. Strength */}
            <div>
              <Label className="text-xs font-semibold">5. Strength</Label>
              <Input
                value={strength}
                onChange={(e) => setStrength(e.target.value)}
                placeholder="e.g. 100 mg, 500 mg / 10 ml"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 6. Component in Pack */}
            <div>
              <Label className="text-xs font-semibold">6. Component in Pack</Label>
              <Input
                value={componentInPack}
                onChange={(e) => setComponentInPack(e.target.value)}
                placeholder="e.g. Single Active Ingredient, 1 Combipack"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 7. Dosage Form */}
            <div>
              <Label className="text-xs font-semibold">7. Dosage Form</Label>
              <Select value={dosageForm} onValueChange={setDosageForm}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Tablet">Tablet</SelectItem>
                  <SelectItem value="Film Coated Tablet">Film Coated Tablet</SelectItem>
                  <SelectItem value="Hard Gelatin Oral Capsule">Hard Gelatin Oral Capsule</SelectItem>
                  <SelectItem value="Soft Gelatin Capsule">Soft Gelatin Capsule</SelectItem>
                  <SelectItem value="Oral Liquid">Oral Liquid</SelectItem>
                  <SelectItem value="Injectable Solution">Injectable Solution</SelectItem>
                  <SelectItem value="Topical Gel">Topical Gel</SelectItem>
                  <SelectItem value="Suspension">Suspension</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 8. Ethical / Generic Classification */}
            <div>
              <Label className="text-xs font-semibold">8. Classification</Label>
              <Select value={classification} onValueChange={setClassification}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Ethical">Ethical / Branded</SelectItem>
                  <SelectItem value="Generic">Generic</SelectItem>
                  <SelectItem value="OTC">OTC</SelectItem>
                  <SelectItem value="Ayurvedic">Ayurvedic</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 9. Prescription Requirement */}
            <div>
              <Label className="text-xs font-semibold">9. Prescription Requirement</Label>
              <Select value={prescriptionRequirement} onValueChange={setPrescriptionRequirement}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Rx">Rx (Prescription Only)</SelectItem>
                  <SelectItem value="OTC">OTC (Over The Counter)</SelectItem>
                  <SelectItem value="Schedule H">Schedule H</SelectItem>
                  <SelectItem value="Schedule H1">Schedule H1</SelectItem>
                  <SelectItem value="Schedule X">Schedule X</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 10. Pack Size */}
            <div>
              <Label className="text-xs font-semibold">10. Pack Size</Label>
              <Input
                value={packSize}
                onChange={(e) => setPackSize(e.target.value)}
                placeholder="e.g. 10, 15, 1"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 11. Pack Unit */}
            <div>
              <Label className="text-xs font-semibold">11. Pack Unit</Label>
              <Select value={packUnit} onValueChange={setPackUnit}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1 strip">1 strip</SelectItem>
                  <SelectItem value="Tabs">Tabs</SelectItem>
                  <SelectItem value="Caps">Caps</SelectItem>
                  <SelectItem value="Bottle">Bottle</SelectItem>
                  <SelectItem value="Box">Box</SelectItem>
                  <SelectItem value="Vial">Vial</SelectItem>
                  <SelectItem value="Ampoule">Ampoule</SelectItem>
                  <SelectItem value="Tube">Tube</SelectItem>
                  <SelectItem value="Sachet">Sachet</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 12. MRP (INR) */}
            <div>
              <Label className="text-xs font-semibold flex items-center gap-1">
                12. MRP (₹ INR) <span className="text-muted-foreground font-normal">(Optional)</span>
              </Label>
              <div className="relative mt-1">
                <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={mrpInr}
                  onChange={(e) => setMrpInr(e.target.value)}
                  placeholder="0.00"
                  className="h-8 text-xs pl-6"
                />
              </div>
            </div>

            {/* 13. Manufacturer */}
            <div>
              <Label className="text-xs font-semibold">13. Manufacturer</Label>
              <Input
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="e.g. Sun Pharmaceutical Industries Ltd"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 14. Marketing Company */}
            <div>
              <Label className="text-xs font-semibold">14. Marketing Company</Label>
              <Input
                value={marketingCompany}
                onChange={(e) => setMarketingCompany(e.target.value)}
                placeholder="e.g. Sun Pharmaceutical Industries Ltd"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 15. Therapeutic Class */}
            <div>
              <Label className="text-xs font-semibold">15. Therapeutic Class</Label>
              <Input
                value={therapeuticClass}
                onChange={(e) => setTherapeuticClass(e.target.value)}
                placeholder="e.g. Respiratory / Bronchodilator"
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 16. Listing Status */}
            <div>
              <Label className="text-xs font-semibold">16. Listing Status</Label>
              <Select value={listingStatus} onValueChange={setListingStatus}>
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Discontinued">Discontinued</SelectItem>
                  <SelectItem value="Under Review">Under Review</SelectItem>
                  <SelectItem value="Banned">Banned</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 17. Source URL */}
            <div>
              <Label className="text-xs font-semibold">17. Source URL</Label>
              <Input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="h-8 text-xs mt-1"
              />
            </div>

            {/* 18. Image Link */}
            <div>
              <Label className="text-xs font-semibold">18. Image Link</Label>
              <Input
                value={imageLink}
                onChange={(e) => setImageLink(e.target.value)}
                placeholder="https://..."
                className="h-8 text-xs mt-1"
              />
            </div>
          </div>

          <DialogFooter className="mt-6 pt-3 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs gap-1.5 px-4 font-semibold"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isEdit ? "Save Changes" : "Create Medicine"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
