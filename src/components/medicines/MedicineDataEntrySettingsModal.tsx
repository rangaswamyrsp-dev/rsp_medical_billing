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
                {/* Medicine Code */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">
                    Medicine Code
                    <span className="text-[10px] text-muted-foreground block">Auto-derived from catalogue/sequence</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] text-slate-400">Locked</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Medicine Name */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">
                    Medicine Name (Brand)
                    <span className="text-[10px] text-muted-foreground block">Primary medicine brand</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] text-slate-400">Locked</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Manufacturer */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Manufacturer (MFR)</td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_manufacturer}
                      onChange={() => handleToggle("show_manufacturer")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_manufacturer}
                      onChange={() => handleToggle("edit_manufacturer")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center text-slate-400">-</td>
                </tr>

                {/* Type & Formulation */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Type / Formulation</td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_type}
                      onChange={() => handleToggle("show_type")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_type}
                      onChange={() => handleToggle("edit_type")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center text-slate-400">-</td>
                </tr>

                {/* Category (Ethical / Generic) */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Category (Ethical / Generic)</td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_category}
                      onChange={() => handleToggle("show_category")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_category}
                      onChange={() => handleToggle("edit_category")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center text-slate-400">-</td>
                </tr>

                {/* HSN Code */}
                <tr className="hover:bg-slate-50 bg-blue-50/20">
                  <td className="p-2.5 font-medium text-slate-800">
                    HSN Code
                    <span className="text-[10px] text-muted-foreground block">Tax classification for GST</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_hsn}
                      onChange={() => handleToggle("show_hsn")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_hsn}
                      onChange={() => handleToggle("edit_hsn")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.require_hsn}
                      onChange={() => handleToggle("require_hsn")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                </tr>

                {/* Dosage / Strength */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Dosage / Strength</td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_strength}
                      onChange={() => handleToggle("show_strength")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_strength}
                      onChange={() => handleToggle("edit_strength")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.require_strength}
                      onChange={() => handleToggle("require_strength")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                </tr>

                {/* Pack Size */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Packaging (Pack Size)</td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_pack}
                      onChange={() => handleToggle("show_pack")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_pack}
                      onChange={() => handleToggle("edit_pack")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center text-slate-400">-</td>
                </tr>

                {/* Batch Number */}
                <tr className="hover:bg-slate-50 bg-amber-50/20">
                  <td className="p-2.5 font-medium text-slate-800">
                    Batch Number
                    <span className="text-[10px] text-amber-700 block">Critical for batch inventory</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Expiry Date */}
                <tr className="hover:bg-slate-50 bg-amber-50/20">
                  <td className="p-2.5 font-medium text-slate-800">
                    Expiry Date
                    <span className="text-[10px] text-amber-700 block">Required for sales safety</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Purchase Rate */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Purchase Rate (₹ Cost)</td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* MRP */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">
                    MRP (₹ Retail Price)
                    <span className="text-[10px] text-muted-foreground block">Allow editing catalogue MRP</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_mrp}
                      onChange={() => handleToggle("edit_mrp")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Quantity */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">Quantity (Stock)</td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-bold text-slate-500">Always</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_quantity}
                      onChange={() => handleToggle("edit_quantity")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <span className="text-[11px] font-semibold text-emerald-600">Yes</span>
                  </td>
                </tr>

                {/* Extra Qty */}
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-800">
                    Extra Qty (Cutting Medicine)
                    <span className="text-[10px] text-muted-foreground block">Default is 0</span>
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.show_extra_qty}
                      onChange={() => handleToggle("show_extra_qty")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={formState.edit_extra_qty}
                      onChange={() => handleToggle("edit_extra_qty")}
                      className="rounded accent-blue-600 cursor-pointer"
                    />
                  </td>
                  <td className="p-2.5 text-center text-slate-400">-</td>
                </tr>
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
