import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ExternalLink,
  Pill,
  Factory,
  Building,
  FlaskConical,
  Package,
  Image as ImageIcon,
  IndianRupee,
  ShieldAlert,
  Layers,
  HeartPulse,
} from "lucide-react";
import type { CatalogueMedicine } from "@/lib/catalogue-supabase";

interface CatalogueDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medicine: CatalogueMedicine | null;
  onEdit?: (med: CatalogueMedicine) => void;
}

export function CatalogueDetailModal({
  open,
  onOpenChange,
  medicine,
  onEdit,
}: CatalogueDetailModalProps) {
  if (!medicine) return null;

  const isGeneric = (medicine.ethical_generic_classification || "").toLowerCase().includes("generic");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <DialogTitle className="text-base font-bold flex items-center gap-2 text-slate-900">
                <Pill className="h-5 w-5 text-blue-600" />
                {medicine.brand_name}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                <span className="font-mono text-blue-600 font-semibold">{medicine.medicine_id}</span>
                {medicine.therapeutic_class && (
                  <span className="ml-2 font-medium text-slate-600">· {medicine.therapeutic_class}</span>
                )}
              </DialogDescription>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {medicine.prescription_requirement && (
                <Badge variant="outline" className="text-xs font-bold border-rose-200 text-rose-700 bg-rose-50/50">
                  {medicine.prescription_requirement}
                </Badge>
              )}
              {medicine.ethical_generic_classification && (
                <Badge
                  variant="outline"
                  className={
                    isGeneric
                      ? "bg-amber-50 text-amber-700 border-amber-200 text-xs font-semibold"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-semibold"
                  }
                >
                  {medicine.ethical_generic_classification}
                </Badge>
              )}
              {medicine.listing_status && (
                <Badge
                  variant="secondary"
                  className={`text-xs ${
                    medicine.listing_status.toLowerCase() === "active"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {medicine.listing_status}
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Main 18-Attribute Specification Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 p-4 bg-slate-50 border border-slate-200/80 rounded-xl">
            {/* 3. Types */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Type / Category</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{medicine.types || "N/A"}</span>
            </div>

            {/* 4. Drug Composition */}
            <div className="sm:col-span-2">
              <span className="text-[11px] text-muted-foreground block font-medium">Drug Composition (Salt)</span>
              <span className="font-bold text-slate-900 mt-0.5 block">{medicine.drug_composition || "N/A"}</span>
            </div>

            {/* 5. Strength */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Strength / Potency</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.strength || "N/A"}</span>
            </div>

            {/* 6. Component in Pack */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Component in Pack</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.component_in_pack || "N/A"}</span>
            </div>

            {/* 7. Dosage Form */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Dosage Form</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.dosage_form || "N/A"}</span>
            </div>

            {/* 10. Pack Size & 11. Pack Unit */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Packaging Unit</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">
                {medicine.pack_size ? `${medicine.pack_size} ${medicine.pack_unit || ""}` : "N/A"}
              </span>
            </div>

            {/* 12. MRP (INR) */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">MRP (₹ INR)</span>
              <span className="font-bold text-emerald-700 text-sm mt-0.5 block">
                {medicine.mrp_inr !== undefined && medicine.mrp_inr !== null
                  ? `₹${Number(medicine.mrp_inr).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : "N/A"}
              </span>
            </div>

            {/* 15. Therapeutic Class */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Therapeutic Class</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.therapeutic_class || "N/A"}</span>
            </div>

            {/* 13. Manufacturer */}
            <div className="sm:col-span-2">
              <span className="text-[11px] text-muted-foreground block font-medium">Manufacturer</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.manufacturer || "N/A"}</span>
            </div>

            {/* 14. Marketing Company */}
            <div>
              <span className="text-[11px] text-muted-foreground block font-medium">Marketing Company</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{medicine.marketing_company || "N/A"}</span>
            </div>
          </div>

          {/* 17. Source URL & 18. Image Link */}
          <div className="space-y-2 border-t pt-3">
            <h5 className="font-semibold text-slate-800 flex items-center gap-1.5">
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
              Source & Media Verification
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="p-3 border rounded-lg bg-white">
                <span className="text-[11px] text-muted-foreground block font-medium">Source Reference URL</span>
                {medicine.source_url ? (
                  <a
                    href={medicine.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 hover:underline truncate block mt-0.5 font-semibold text-xs"
                  >
                    {medicine.source_url}
                  </a>
                ) : (
                  <span className="text-muted-foreground italic mt-0.5 block">None provided</span>
                )}
              </div>

              <div className="p-3 border rounded-lg bg-white flex items-center justify-between gap-2">
                <div className="truncate">
                  <span className="text-[11px] text-muted-foreground block font-medium">Product Image</span>
                  {medicine.image_link ? (
                    <a
                      href={medicine.image_link}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 hover:underline truncate block mt-0.5 text-xs font-semibold"
                    >
                      View Image Link
                    </a>
                  ) : (
                    <span className="text-muted-foreground italic mt-0.5 block">None provided</span>
                  )}
                </div>
                {medicine.image_link && (
                  <img
                    src={medicine.image_link}
                    alt={medicine.brand_name}
                    className="h-10 w-10 object-contain rounded border bg-slate-50 shrink-0"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = "none";
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* System Audit Timestamps */}
          <div className="flex items-center justify-between text-[11px] text-muted-foreground border-t pt-3 flex-wrap gap-2">
            <div>
              <span>Created: {medicine.created_at ? new Date(medicine.created_at).toLocaleString() : "N/A"}</span>
              {medicine.is_imported && <span className="ml-2 font-medium text-purple-600">· Bulk Imported</span>}
              {medicine.is_edited && <span className="ml-2 font-medium text-amber-600">· Edited</span>}
            </div>
            <div>
              <span>Updated: {medicine.updated_at ? new Date(medicine.updated_at).toLocaleString() : "N/A"}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="border-t pt-3 flex items-center justify-between sm:justify-between">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs">
            Close
          </Button>
          {onEdit && (
            <Button
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onEdit(medicine);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs gap-1.5 font-semibold"
            >
              Edit Details
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
