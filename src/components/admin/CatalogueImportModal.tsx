import React, { useState, useRef } from "react";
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
import { Progress } from "@/components/ui/progress";
import {
  Upload,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  Copy,
  Loader2,
  XCircle,
  FileText,
} from "lucide-react";
import {
  downloadCatalogueTemplate,
  parseCatalogueExcelFile,
  exportImportErrorReport,
  type CatalogueImportValidationResult,
} from "@/lib/catalogue-excel";
import {
  bulkUpsertCatalogueMedicines,
  type CatalogueMedicine,
  type BulkImportProgress,
} from "@/lib/catalogue-supabase";
import { toast } from "sonner";

interface CatalogueImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function CatalogueImportModal({
  open,
  onOpenChange,
  onSuccess,
}: CatalogueImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [validationResult, setValidationResult] = useState<CatalogueImportValidationResult | null>(null);
  const [duplicateAction, setDuplicateAction] = useState<"skip" | "update">("skip");
  const [activeTab, setActiveTab] = useState<"valid" | "duplicate" | "invalid">("valid");

  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetState = () => {
    setFile(null);
    setIsParsing(false);
    setValidationResult(null);
    setIsImporting(false);
    setProgress(null);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.match(/\.(xlsx|csv|xls)$/i)) {
      toast.error("Please upload an Excel (.xlsx) or CSV file.");
      return;
    }

    setFile(selected);
    setIsParsing(true);
    setValidationResult(null);

    try {
      const result = await parseCatalogueExcelFile(selected);
      setValidationResult(result);

      if (result.validRows.length === 0 && result.invalidRows.length > 0) {
        setActiveTab("invalid");
      } else if (result.validRows.length === 0 && result.duplicateRows.length > 0) {
        setActiveTab("duplicate");
      } else {
        setActiveTab("valid");
      }

      toast.success(
        `Parsed ${result.totalRows} rows: ${result.validRows.length} valid, ${result.duplicateRows.length} duplicate, ${result.invalidRows.length} invalid.`
      );
    } catch (err: any) {
      toast.error(`Failed to parse file: ${err?.message || String(err)}`);
      setFile(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleStartImport = async () => {
    if (!validationResult) return;

    const toImport: CatalogueMedicine[] = [...validationResult.validRows];
    if (duplicateAction === "update") {
      validationResult.duplicateRows.forEach((d) => toImport.push(d.medicine));
    }

    if (toImport.length === 0) {
      toast.error("No valid records selected to import.");
      return;
    }

    setIsImporting(true);
    try {
      const res = await bulkUpsertCatalogueMedicines(toImport, {
        batchSize: 500,
        onConflict: duplicateAction,
        onProgress: (p) => setProgress(p),
      });

      if (res.success) {
        toast.success(`Successfully imported ${res.imported} catalogue medicines!`);
        onSuccess();
        onOpenChange(false);
        resetState();
      } else {
        toast.error(`Import finished with issues: ${res.imported} imported, ${res.failed} failed.`);
      }
    } catch (err: any) {
      toast.error(`Import execution error: ${err?.message || String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!isImporting) { onOpenChange(v); if (!v) resetState(); } }}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-6">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                Bulk Import Medicine Catalogue
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-1">
                Upload master medicine records (.xlsx or .csv) suitable for 1,00,000+ items.
              </DialogDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={downloadCatalogueTemplate}
              className="text-xs gap-1.5 h-8 border-slate-300"
            >
              <Download className="h-3.5 w-3.5" /> Download Template
            </Button>
          </div>
        </DialogHeader>

        {/* ── File Selection / Dropzone ────────────────────────────────────── */}
        {!validationResult && (
          <div className="py-8 flex flex-col items-center justify-center border-2 border-dashed rounded-xl bg-slate-50/50 hover:bg-slate-50/80 transition-colors">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileSelect}
              className="hidden"
            />
            {isParsing ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
                <span className="text-sm font-medium text-slate-700">Analyzing and validating file rows...</span>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center p-4">
                <div className="h-12 w-12 rounded-full bg-emerald-100 flex items-center justify-center mb-3 text-emerald-600">
                  <Upload className="h-6 w-6" />
                </div>
                <h4 className="text-sm font-semibold text-slate-800">Choose Excel or CSV file to import</h4>
                <p className="text-xs text-muted-foreground max-w-sm mt-1">
                  File should have 18 columns matching standard template. Maximum batch size up to 1 Lakh+ records.
                </p>
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-9 px-4 gap-1.5"
                >
                  <FileText className="h-4 w-4" /> Browse File
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ── Validation & Preview View ────────────────────────────────────── */}
        {validationResult && (
          <div className="flex-1 flex flex-col min-h-0 space-y-4">
            {/* Top Counters Bar */}
            <div className="flex items-center justify-between flex-wrap gap-2 p-3 bg-slate-50 border rounded-lg text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">{file?.name}</span>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {validationResult.totalRows.toLocaleString()} rows
                </Badge>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={activeTab === "valid" ? "default" : "outline"}
                  onClick={() => setActiveTab("valid")}
                  className={`h-7 text-xs gap-1.5 ${activeTab === "valid" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Valid ({validationResult.validRows.length})
                </Button>

                <Button
                  size="sm"
                  variant={activeTab === "duplicate" ? "default" : "outline"}
                  onClick={() => setActiveTab("duplicate")}
                  className={`h-7 text-xs gap-1.5 ${activeTab === "duplicate" ? "bg-amber-600 hover:bg-amber-700 text-white" : ""}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicates ({validationResult.duplicateRows.length})
                </Button>

                <Button
                  size="sm"
                  variant={activeTab === "invalid" ? "default" : "outline"}
                  onClick={() => setActiveTab("invalid")}
                  className={`h-7 text-xs gap-1.5 ${activeTab === "invalid" ? "bg-rose-600 hover:bg-rose-700 text-white" : ""}`}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Invalid ({validationResult.invalidRows.length})
                </Button>

                {(validationResult.invalidRows.length > 0 || validationResult.duplicateRows.length > 0) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => exportImportErrorReport(validationResult.invalidRows, validationResult.duplicateRows)}
                    className="h-7 text-xs gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Error Report
                  </Button>
                )}
              </div>
            </div>

            {/* Preview Table */}
            <div className="flex-1 overflow-auto border rounded-lg max-h-[360px]">
              {activeTab === "valid" && (
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 sticky top-0">
                    <tr>
                      <th className="p-2 border-b">#</th>
                      <th className="p-2 border-b">Medicine ID</th>
                      <th className="p-2 border-b">Brand Name</th>
                      <th className="p-2 border-b">Type</th>
                      <th className="p-2 border-b">Composition</th>
                      <th className="p-2 border-b">Strength</th>
                      <th className="p-2 border-b">Pack</th>
                      <th className="p-2 border-b">MRP (INR)</th>
                      <th className="p-2 border-b">Manufacturer</th>
                      <th className="p-2 border-b">Marketing Co</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {validationResult.validRows.slice(0, 50).map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="p-2 text-muted-foreground">{i + 1}</td>
                        <td className="p-2 font-mono font-medium text-blue-600">{r.medicine_id}</td>
                        <td className="p-2 font-semibold text-slate-800">{r.brand_name}</td>
                        <td className="p-2">{r.types || "-"}</td>
                        <td className="p-2 max-w-[200px] truncate">{r.drug_composition || "-"}</td>
                        <td className="p-2">{r.strength || "-"}</td>
                        <td className="p-2">{r.pack_size ? `${r.pack_size} ${r.pack_unit || ""}` : "-"}</td>
                        <td className="p-2 font-medium text-emerald-700">{r.mrp_inr != null ? `₹${Number(r.mrp_inr).toFixed(2)}` : "-"}</td>
                        <td className="p-2 max-w-[150px] truncate">{r.manufacturer || "-"}</td>
                        <td className="p-2 max-w-[150px] truncate">{r.marketing_company || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeTab === "duplicate" && (
                <table className="w-full text-xs text-left">
                  <thead className="bg-amber-50 text-amber-900 sticky top-0">
                    <tr>
                      <th className="p-2 border-b">Row #</th>
                      <th className="p-2 border-b">Medicine ID</th>
                      <th className="p-2 border-b">Brand Name</th>
                      <th className="p-2 border-b">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {validationResult.duplicateRows.slice(0, 50).map((d, i) => (
                      <tr key={i} className="hover:bg-amber-50/50">
                        <td className="p-2 text-muted-foreground">{d.rowNumber}</td>
                        <td className="p-2 font-mono text-amber-700">{d.medicine.medicine_id}</td>
                        <td className="p-2 font-semibold">{d.medicine.brand_name}</td>
                        <td className="p-2 text-amber-800">{d.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeTab === "invalid" && (
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-50 text-rose-900 sticky top-0">
                    <tr>
                      <th className="p-2 border-b">Row #</th>
                      <th className="p-2 border-b">Brand Name</th>
                      <th className="p-2 border-b">Marketing Co / Mfr</th>
                      <th className="p-2 border-b">Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {validationResult.invalidRows.slice(0, 50).map((inv, i) => (
                      <tr key={i} className="hover:bg-rose-50/50">
                        <td className="p-2 text-muted-foreground">{inv.rowNumber}</td>
                        <td className="p-2 font-semibold">{inv.raw["Brand Name"] || inv.raw["brand_name"] || "-"}</td>
                        <td className="p-2">{inv.raw["Marketing Company"] || inv.raw["marketing_company"] || inv.raw["Manufacturer"] || inv.raw["manufacturer"] || "-"}</td>
                        <td className="p-2 text-rose-600 font-medium">{inv.errors.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Duplicate Resolution Strategy */}
            {validationResult.duplicateRows.length > 0 && (
              <div className="flex items-center justify-between p-3 bg-amber-50/80 border border-amber-200 rounded-lg text-xs">
                <div className="flex items-center gap-2 text-amber-900">
                  <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Found {validationResult.duplicateRows.length} duplicates. How should they be handled?</span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                    <input
                      type="radio"
                      name="dupAction"
                      checked={duplicateAction === "skip"}
                      onChange={() => setDuplicateAction("skip")}
                    />
                    Skip Duplicates (Recommended)
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                    <input
                      type="radio"
                      name="dupAction"
                      checked={duplicateAction === "update"}
                      onChange={() => setDuplicateAction("update")}
                    />
                    Overwrite / Update Existing
                  </label>
                </div>
              </div>
            )}

            {/* Progress Bar while executing */}
            {isImporting && progress && (
              <div className="space-y-1.5 p-3 bg-slate-50 border rounded-lg">
                <div className="flex justify-between text-xs font-semibold text-slate-700">
                  <span>Importing Batch {progress.currentBatch} of {progress.totalBatches}...</span>
                  <span>{Math.round((progress.processed / progress.total) * 100)}% ({progress.processed.toLocaleString()} / {progress.total.toLocaleString()})</span>
                </div>
                <Progress value={(progress.processed / progress.total) * 100} className="h-2" />
              </div>
            )}
          </div>
        )}

        <DialogFooter className="mt-4 pt-3 border-t flex items-center justify-between sm:justify-between">
          <Button
            variant="ghost"
            onClick={resetState}
            disabled={isImporting}
            className="text-xs"
          >
            Clear / Upload Another
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isImporting}
              className="text-xs"
            >
              Cancel
            </Button>
            {validationResult && (
              <Button
                onClick={handleStartImport}
                disabled={isImporting || validationResult.validRows.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 px-4"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Importing Records...
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" /> Start Import ({validationResult.validRows.length + (duplicateAction === "update" ? validationResult.duplicateRows.length : 0)})
                  </>
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
