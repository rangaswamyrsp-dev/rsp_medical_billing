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
import { Switch } from "@/components/ui/switch";
import { Sliders, RotateCcw, CheckCircle2, Shield, Settings2 } from "lucide-react";
import {
  type ShopDataEntrySettings,
  DEFAULT_DATA_ENTRY_SETTINGS,
  saveShopDataEntrySettings,
} from "@/lib/data-entry-supabase";
import { toast } from "sonner";

interface MedicineDataEntrySettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  settings: ShopDataEntrySettings;
  onSettingsUpdated: (newSettings: ShopDataEntrySettings) => void;
}

export function MedicineDataEntrySettingsModal({
  open,
  onOpenChange,
  tenantId,
  settings: currentSettings,
  onSettingsUpdated,
}: MedicineDataEntrySettingsModalProps) {
  const [formState, setFormState] = useState<ShopDataEntrySettings>(currentSettings);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setFormState(currentSettings);
  }, [currentSettings, open]);

  const handleToggle = (key: keyof ShopDataEntrySettings) => {
    setFormState((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleResetDefaults = () => {
    setFormState(DEFAULT_DATA_ENTRY_SETTINGS);
    toast.info("Reset configuration to default shop settings.");
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await saveShopDataEntrySettings(tenantId, formState);
      if (res.success) {
        onSettingsUpdated(formState);
        toast.success("Data entry field settings saved to database successfully!");
        onOpenChange(false);
      } else if (res.isLocalFallback) {
        onSettingsUpdated(formState);
        toast.warning(res.error, { duration: 6000 });
        onOpenChange(false);
      } else {
        toast.error(`Failed to save settings: ${res.error}`);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-6">
        <DialogHeader>
          <div className="flex items-center gap-2 text-slate-900">
            <div className="h-9 w-9 rounded-lg bg-blue-100 flex items-center justify-center text-blue-700">
              <Settings2 className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Data Entry Field Settings</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Configure which fields are visible, editable, or mandatory during medicine stock onboarding.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto py-2 pr-1 space-y-4 text-xs">
          {/* Information Notice */}
          <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-lg flex items-start gap-2.5 text-blue-900">
            <Shield className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <strong>Shop-Level Isolation:</strong> These configurations are specific to your shop and do not modify the Global Medicine Catalogue. Catalogue values populate automatically as defaults.
            </div>
          </div>

          {/* Settings Table Grid */}
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-100/80 text-slate-700 border-b">
                <tr>
                  <th className="text-left p-2.5 font-semibold">Field Name</th>
                  <th className="text-center p-2.5 font-semibold w-20">Show</th>
                  <th className="text-center p-2.5 font-semibold w-20">Editable</th>
                  <th className="text-center p-2.5 font-semibold w-24">Required</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {(
                  [
                    {
                      label: "Medicine Name",
                      sub: "Primary brand name from catalogue",
                      showKey: "show_name",
                      editKey: "edit_name",
                      reqKey: "require_name",
                    },
                    {
                      label: "Manufacturer",
                      sub: "Manufacturer / Marketing company",
                      showKey: "show_manufacturer",
                      editKey: "edit_manufacturer",
                      reqKey: "require_manufacturer",
                    },
                    {
                      label: "Composition",
                      sub: "Active drug composition / generic",
                      showKey: "show_composition",
                      editKey: "edit_composition",
                      reqKey: "require_composition",
                    },
                    {
                      label: "Strength",
                      sub: "Dosage strength (e.g. 650 mg)",
                      showKey: "show_strength",
                      editKey: "edit_strength",
                      reqKey: "require_strength",
                    },
                    {
                      label: "Dosage Form",
                      sub: "Tablet, Capsule, Syrup, Injection...",
                      showKey: "show_dosage_form",
                      editKey: "edit_dosage_form",
                      reqKey: "require_dosage_form",
                    },
                    {
                      label: "Medicine Type",
                      sub: "Formulation classification type",
                      showKey: "show_type",
                      editKey: "edit_type",
                      reqKey: "require_type",
                    },
                    {
                      label: "Pack Size",
                      sub: "Units per strip / bottle / pack",
                      showKey: "show_pack",
                      editKey: "edit_pack",
                      reqKey: "require_pack",
                    },
                    {
                      label: "Pack Unit",
                      sub: "Unit label (e.g. 1 Strip, Tabs, ml)",
                      showKey: "show_pack_unit",
                      editKey: "edit_pack_unit",
                      reqKey: "require_pack_unit",
                    },
                    {
                      label: "HSN Code",
                      sub: "Tax classification for GST",
                      showKey: "show_hsn",
                      editKey: "edit_hsn",
                      reqKey: "require_hsn",
                      highlight: "bg-blue-50/20",
                    },
                    {
                      label: "GST",
                      sub: "Applicable GST % (0, 5, 12, 18)",
                      showKey: "show_gst",
                      editKey: "edit_gst",
                      reqKey: "require_gst",
                      highlight: "bg-blue-50/20",
                    },
                    {
                      label: "Supplier",
                      sub: "Distributor / Opening Stock",
                      showKey: "show_supplier",
                      editKey: "edit_supplier",
                      reqKey: "require_supplier",
                    },
                    {
                      label: "Invoice Number",
                      sub: "Enable / disable batch purchase invoice ref",
                      showKey: "show_invoice_no",
                      editKey: "edit_invoice_no",
                      reqKey: "require_invoice_no",
                      highlight: "bg-emerald-50/30",
                    },
                    {
                      label: "Batch Number",
                      sub: "Critical for batch inventory",
                      showKey: "show_batch",
                      editKey: "edit_batch",
                      reqKey: "require_batch",
                      highlight: "bg-amber-50/20",
                      subClass: "text-amber-700",
                    },
                    {
                      label: "Expiry Date",
                      sub: "Required for sales safety (YYYY-MM)",
                      showKey: "show_expiry",
                      editKey: "edit_expiry",
                      reqKey: "require_expiry",
                      highlight: "bg-amber-50/20",
                      subClass: "text-amber-700",
                    },
                    {
                      label: "Purchase Rate",
                      sub: "₹ Cost per pack",
                      showKey: "show_cost",
                      editKey: "edit_cost",
                      reqKey: "require_cost",
                    },
                    {
                      label: "MRP",
                      sub: "₹ Retail price per pack",
                      showKey: "show_mrp",
                      editKey: "edit_mrp",
                      reqKey: "require_mrp",
                    },
                    {
                      label: "Quantity",
                      sub: "Number of packs / strips",
                      showKey: "show_quantity",
                      editKey: "edit_quantity",
                      reqKey: "require_quantity",
                    },
                    {
                      label: "Extra Quantity",
                      sub: "Cutting / loose base units (default 0)",
                      showKey: "show_extra_qty",
                      editKey: "edit_extra_qty",
                      reqKey: "require_extra_qty",
                    },
                    {
                      label: "Medicine Image",
                      sub: "Catalogue image preview / custom image",
                      showKey: "show_image",
                      editKey: "edit_image",
                      reqKey: "require_image",
                    },
                  ] as Array<{
                    label: string;
                    sub: string;
                    showKey: keyof ShopDataEntrySettings;
                    editKey: keyof ShopDataEntrySettings;
                    reqKey: keyof ShopDataEntrySettings;
                    highlight?: string;
                    subClass?: string;
                  }>
                ).map((row) => {
                  const isShown = Boolean(formState[row.showKey]);
                  return (
                    <tr key={row.showKey} className={`hover:bg-slate-50 ${row.highlight || ""} ${!isShown ? "opacity-60" : ""}`}>
                      <td className="p-2.5 font-medium text-slate-800">
                        {row.label}
                        <span className={`text-[10px] block ${row.subClass || "text-muted-foreground"}`}>{row.sub}</span>
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} Show`}
                          checked={Boolean(formState[row.showKey])}
                          onChange={() => handleToggle(row.showKey)}
                          className="rounded accent-blue-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} Editable`}
                          disabled={!isShown}
                          checked={isShown && Boolean(formState[row.editKey])}
                          onChange={() => handleToggle(row.editKey)}
                          className="rounded accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${row.label} Required`}
                          disabled={!isShown}
                          checked={isShown && Boolean(formState[row.reqKey])}
                          onChange={() => handleToggle(row.reqKey)}
                          className="rounded accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <DialogFooter className="pt-3 border-t flex items-center justify-between sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetDefaults}
            className="text-xs gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
          </Button>

          <div className="flex items-center gap-2">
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
              type="button"
              size="sm"
              disabled={isSaving}
              onClick={handleSave}
              className="bg-[#1E60F2] hover:bg-[#1850ce] text-white text-xs gap-1.5 px-4 font-semibold"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isSaving ? "Saving..." : "Save Settings"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
