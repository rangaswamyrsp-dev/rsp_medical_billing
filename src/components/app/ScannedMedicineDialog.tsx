import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScanBarcode, Building2, Package, Layers, ShoppingCart } from "lucide-react";
import type { Medicine } from "@/data/medicines";
import { parsePackInfo, calculateUnitMrp, formatStockDisplay } from "@/lib/medicine-units";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scannedCode: string;
  medicines: Medicine[];
  onAddToBill?: (medicine: Medicine) => void;
};

function isExpired(expiry?: string): boolean {
  if (!expiry) return false;
  const parts = expiry.trim().split("-");
  if (parts.length < 2) return false;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (isNaN(year) || isNaN(month)) return false;
  const now = new Date();
  return year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1);
}

export function ScannedMedicineDialog({
  open,
  onOpenChange,
  scannedCode,
  medicines,
  onAddToBill,
}: Props) {
  const primary = medicines[0];
  if (!primary) return null;

  const packInfo = parsePackInfo(primary);
  const totalStock = medicines.reduce((sum, m) => sum + Math.max(0, Number(m.stock) || 0), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <ScanBarcode className="h-5 w-5 text-emerald-600" />
            <span>{primary.name}</span>
            <Badge variant="outline" className="font-mono text-xs ml-1">
              {primary.code || scannedCode}
            </Badge>
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1">
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              Mfr: <strong>{primary.company || "—"}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Package className="h-3.5 w-3.5 text-slate-400" />
              Pack: <strong>{primary.pack ?? packInfo.packSize}</strong>
              {primary.units?.trim() && (
                <span>· Unit: <strong>{primary.units.trim()}</strong></span>
              )}
            </span>
            <span>
              HSN: <strong className="font-mono">{primary.hsn || "—"}</strong>
            </span>
            <span>
              GST: <strong>{Number(primary.gst) || 0}%</strong>
            </span>
            <span>
              Total Stock: <strong>{totalStock} {packInfo.unitLabel}{totalStock !== 1 ? "s" : ""}</strong>
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-2 py-2 pr-1">
          <div className="text-xs font-semibold text-slate-600 flex items-center gap-1.5 px-1">
            <Layers className="h-3.5 w-3.5 text-emerald-600" />
            <span>
              {medicines.length} Batch{medicines.length !== 1 ? "es" : ""} Found (Live from Supabase · FEFO Order)
            </span>
          </div>

          {medicines.map((med, idx) => {
            const pInfo = parsePackInfo(med);
            const unitRate = calculateUnitMrp(med.mrp, pInfo.packSize);
            const expired = isExpired(med.expiry);
            const stock = Math.max(0, Number(med.stock) || 0);

            return (
              <div
                key={med.id}
                className={cn(
                  "p-3 rounded-xl border flex flex-wrap sm:flex-nowrap items-center justify-between gap-3",
                  expired
                    ? "bg-red-50/50 border-red-200"
                    : stock <= 0
                      ? "bg-amber-50/40 border-amber-200"
                      : "bg-white border-slate-200"
                )}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-xs text-slate-900">
                      BATCH: {med.batch || "DEFAULT"}
                    </span>
                    {idx === 0 && !expired && stock > 0 && medicines.length > 1 && (
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] py-0">
                        FEFO Recommended
                      </Badge>
                    )}
                    {expired && (
                      <Badge variant="destructive" className="text-[10px] py-0">
                        EXPIRED
                      </Badge>
                    )}
                    {!expired && stock <= 0 && (
                      <Badge variant="outline" className="text-[10px] py-0 border-amber-400 text-amber-700">
                        OUT OF STOCK
                      </Badge>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Expiry: <strong>{med.expiry || "—"}</strong></span>
                    <span>
                      Stock: <strong>{formatStockDisplay(stock, pInfo.packSize, pInfo.unitLabel, pInfo.packLabel).full}</strong>
                    </span>
                    {med.rack && <span>Rack: <strong>{med.rack}</strong></span>}
                    {med.box_no && <span>Box: <strong>{med.box_no}</strong></span>}
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-0.5">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    ₹{Number(med.mrp).toFixed(2)} <span className="text-[10px] text-slate-500">MRP</span>
                  </div>
                  <div className="text-xs text-emerald-700 font-semibold tabular-nums">
                    Selling: ₹{unitRate.toFixed(2)} / {pInfo.unitLabel}
                  </div>
                </div>

                {onAddToBill && (
                  <Button
                    size="sm"
                    variant={expired || stock <= 0 ? "outline" : "default"}
                    disabled={expired || stock <= 0}
                    className="gap-1.5 shrink-0"
                    onClick={() => onAddToBill(med)}
                  >
                    <ShoppingCart className="h-3.5 w-3.5" /> Add to Bill
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
