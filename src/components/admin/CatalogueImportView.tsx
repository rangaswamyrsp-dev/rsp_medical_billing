import React, { useState, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  Copy,
  AlertTriangle,
  Table as TableIcon,
  Database,
  ExternalLink,
  ImageIcon,
  Loader2,
  FileText,
  RotateCcw,
  Check,
  AlertOctagon,
} from "lucide-react";
import {
  parseCatalogueExcelFile,
  type CatalogueImportValidationResult,
} from "@/lib/catalogue-excel";
import {
  bulkUpsertCatalogueMedicines,
  type CatalogueMedicine,
  type BulkImportProgress,
} from "@/lib/catalogue-supabase";
import { toast } from "sonner";

interface CatalogueImportViewProps {
  onBack: () => void;
  onImportComplete: () => void;
}

export function CatalogueImportView({
  onBack,
  onImportComplete,
}: CatalogueImportViewProps) {
  // ── Step State ─────────────────────────────────────────────────────────────
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // ── Upload & Validation State ──────────────────────────────────────────────
  const [file, setFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [validationResult, setValidationResult] = useState<CatalogueImportValidationResult | null>(null);
  const [uploadedAtStr, setUploadedAtStr] = useState<string>("");

  // ── Configurable Batch & Conflict Settings ─────────────────────────────────
  const [batchSize, setBatchSize] = useState<number>(500);
  const [updateExisting, setUpdateExisting] = useState<boolean>(false);

  // ── Import Progress State ──────────────────────────────────────────────────
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);
  const [failedRecords, setFailedRecords] = useState<CatalogueMedicine[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.match(/\.(xlsx|csv|xls)$/i)) {
      toast.error("Please upload an Excel (.xlsx) or CSV file.");
      return;
    }

    setFile(selected);
    setIsParsing(true);
    setCurrentStep(1);
    setValidationResult(null);
    setProgress(null);
    setFailedRecords([]);

    const now = new Date();
    const formattedDate =
      now.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }) +
      ", " +
      now.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    setUploadedAtStr(formattedDate);

    try {
      const result = await parseCatalogueExcelFile(selected);
      setValidationResult(result);
      setCurrentStep(2);
      setProgress({
        processed: 0,
        total: result.validRows.length,
        imported: 0,
        updated: 0,
        failed: 0,
        currentBatch: 0,
        totalBatches: Math.ceil(result.validRows.length / batchSize),
      });

      toast.success(
        `Parsed ${result.totalRows.toLocaleString("en-IN")} rows: ${result.validRows.length.toLocaleString("en-IN")} valid, ${result.duplicateRows.length.toLocaleString("en-IN")} duplicate, ${result.invalidRows.length.toLocaleString("en-IN")} invalid.`
      );
    } catch (err: any) {
      toast.error(`File parsing error: ${err?.message || String(err)}`);
      setFile(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleStartImport = async (recordsToImport?: CatalogueMedicine[]) => {
    const targetRows = recordsToImport || (validationResult ? validationResult.validRows : []);

    if (!targetRows || targetRows.length === 0) {
      toast.error("No valid records found to import.");
      return;
    }

    setIsImporting(true);
    try {
      const res = await bulkUpsertCatalogueMedicines(targetRows, {
        batchSize,
        onConflict: updateExisting ? "update" : "skip",
        onProgress: (p) => setProgress(p),
      });

      if (res.success) {
        setCurrentStep(3);
        setFailedRecords([]);
        toast.success(
          `Successfully imported ${res.imported.toLocaleString("en-IN")} catalogue medicines!`
        );
        onImportComplete();
      } else {
        toast.error(`Import finished with issues: ${res.imported} imported, ${res.failed} failed.`);
      }
    } catch (err: any) {
      toast.error(`Import execution error: ${err?.message || String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  // Preview data to display
  const previewRows = validationResult?.validRows?.length
    ? validationResult.validRows.slice(0, 100)
    : [];

  const totalRowCount = validationResult ? validationResult.totalRows : 0;
  const validRowCount = validationResult ? validationResult.validRows.length : 0;
  const duplicateRowCount = validationResult ? validationResult.duplicateRows.length : 0;
  const invalidRowCount = validationResult ? validationResult.invalidRows.length : 0;

  const progressTotal = progress?.total || (validationResult ? validationResult.validRows.length : 0);
  const progressProcessed = progress?.processed || 0;
  const progressPercent =
    progressTotal > 0
      ? Math.min(100, Math.round((progressProcessed / progressTotal) * 100))
      : 0;

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "-";
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  };

  return (
    <div className="space-y-4 select-none pb-12">
      {/* ── 1. Top Header Banner ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            className="h-8 w-8 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
            title="Back to Global Medicine Catalogue"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>

          <div className="h-9 w-9 rounded-lg bg-[#08A66A] flex items-center justify-center text-white shadow-xs shrink-0">
            <FileSpreadsheet className="h-5 w-5" />
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Import Medicines from Excel
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Dynamically import medicines into the Global Medicine Catalogue (supports 10 Lakh+ records, .xlsx, .csv).
            </p>
          </div>
        </div>

        {/* Batch Configuration Settings */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-semibold">Batch Size:</span>
            <Select
              value={String(batchSize)}
              onValueChange={(v) => setBatchSize(Number(v))}
              disabled={isImporting}
            >
              <SelectTrigger className="h-8 w-24 text-xs font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="500">500 items</SelectItem>
                <SelectItem value="1000">1,000 items</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={updateExisting}
              onChange={(e) => setUpdateExisting(e.target.checked)}
              disabled={isImporting}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
            />
            <span className="font-medium">Overwrite duplicates</span>
          </label>
        </div>
      </div>

      {/* ── 2. Stepper ────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-center py-2">
        <div className="flex items-center gap-3 md:gap-6 text-xs font-semibold">
          {/* Step 1 */}
          <div className="flex items-center gap-2">
            <div
              className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                currentStep >= 1
                  ? "bg-[#08A66A] text-white"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              1
            </div>
            <span
              className={
                currentStep >= 1 ? "text-slate-900 font-bold" : "text-slate-500"
              }
            >
              Upload File
            </span>
          </div>

          <div
            className={`h-0.5 w-12 md:w-24 ${
              currentStep >= 2 ? "bg-[#08A66A]" : "bg-slate-300"
            }`}
          />

          {/* Step 2 */}
          <div className="flex items-center gap-2">
            <div
              className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                currentStep >= 2
                  ? "bg-[#1E60F2] text-white"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              2
            </div>
            <span
              className={
                currentStep >= 2 ? "text-slate-900 font-bold" : "text-slate-500"
              }
            >
              Preview & Validate
            </span>
          </div>

          <div
            className={`h-0.5 w-12 md:w-24 ${
              currentStep >= 3 ? "bg-[#08A66A]" : "bg-slate-300"
            }`}
          />

          {/* Step 3 */}
          <div className="flex items-center gap-2">
            <div
              className={`h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                currentStep >= 3
                  ? "bg-[#08A66A] text-white"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              3
            </div>
            <span
              className={
                currentStep >= 3 ? "text-slate-900 font-bold" : "text-slate-500"
              }
            >
              Import Complete
            </span>
          </div>
        </div>
      </div>

      {/* ── 3. Three Top Cards Row ────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
        {/* Card 1: File Dropzone (col-span-4) */}
        <Card
          onClick={() => fileInputRef.current?.click()}
          className="md:col-span-4 p-4 border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/20 transition-all rounded-xl bg-white flex flex-col items-center justify-center text-center cursor-pointer min-h-[150px] shadow-xs"
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".xlsx,.xls,.csv"
            className="hidden"
          />
          <div className="h-10 w-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-[#08A66A] mb-1.5">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <span className="text-xs font-bold text-slate-900">
            {file ? file.name : "Drag & drop your Excel file here"}
          </span>
          <span className="text-[11px] text-muted-foreground mt-0.5 mb-2">
            {file ? "Click to choose a different file" : "or click to choose a file"}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs border-blue-400 text-blue-600 hover:bg-blue-50 gap-1.5 font-medium px-3"
          >
            <Upload className="h-3 w-3" /> Choose Excel File
          </Button>
          <span className="text-[10px] text-slate-400 mt-2">
            Supported formats: .xlsx, .csv | Max size: 100 MB
          </span>
        </Card>

        {/* Card 2: File Details (col-span-4) */}
        <Card className="md:col-span-4 p-4 bg-white border border-slate-200/80 shadow-xs rounded-xl flex flex-col justify-between">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-blue-600" />
              <h3 className="text-xs font-bold text-slate-900">File Details</h3>
            </div>
            {validationResult ? (
              <div className="h-5 w-5 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </div>
            ) : (
              <span className="text-[10px] text-slate-400">Waiting for upload</span>
            )}
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="text-slate-500 text-[11px]">File Name</span>
              <span
                className="font-semibold text-slate-900 text-[11px] truncate max-w-[200px]"
                title={file?.name || "None"}
              >
                : {file?.name || "None"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 text-[11px]">Total Rows</span>
              <span className="font-semibold text-slate-900 text-[11px] tabular-nums">
                : {totalRowCount.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 text-[11px]">File Size</span>
              <span className="font-semibold text-slate-900 text-[11px]">
                : {formatFileSize(file?.size)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 text-[11px]">Uploaded At</span>
              <span className="font-semibold text-slate-900 text-[11px]">
                : {uploadedAtStr || "-"}
              </span>
            </div>
          </div>
        </Card>

        {/* Card 3: Valid / Duplicate / Invalid Stats (col-span-4) */}
        <div className="md:col-span-4 grid grid-cols-3 gap-2">
          {/* Valid Rows */}
          <Card className="p-3 bg-emerald-50/50 border border-emerald-200/80 rounded-xl flex flex-col items-center justify-center text-center shadow-xs">
            <div className="h-7 w-7 rounded-full bg-emerald-100 text-[#08A66A] flex items-center justify-center mb-1">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <span className="text-[10px] font-semibold text-slate-600">Valid Rows</span>
            <span className="text-lg font-bold text-[#08A66A] tabular-nums">
              {validRowCount.toLocaleString("en-IN")}
            </span>
          </Card>

          {/* Duplicate Rows */}
          <Card className="p-3 bg-amber-50/50 border border-amber-200/80 rounded-xl flex flex-col items-center justify-center text-center shadow-xs">
            <div className="h-7 w-7 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mb-1">
              <Copy className="h-4 w-4" />
            </div>
            <span className="text-[10px] font-semibold text-slate-600">Duplicate Rows</span>
            <span className="text-lg font-bold text-amber-700 tabular-nums">
              {duplicateRowCount.toLocaleString("en-IN")}
            </span>
          </Card>

          {/* Invalid Rows */}
          <Card className="p-3 bg-rose-50/50 border border-rose-200/80 rounded-xl flex flex-col items-center justify-center text-center shadow-xs">
            <div className="h-7 w-7 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mb-1">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <span className="text-[10px] font-semibold text-slate-600">Invalid Rows</span>
            <span className="text-lg font-bold text-rose-700 tabular-nums">
              {invalidRowCount.toLocaleString("en-IN")}
            </span>
          </Card>
        </div>
      </div>

      {/* ── 4. Preview & Validate Records Table ───────────────────────────────── */}
      <Card className="bg-white border border-slate-200/80 shadow-xs rounded-xl overflow-hidden">
        {/* Table Title Banner */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <TableIcon className="h-4 w-4 text-blue-600" />
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                Preview & Validate Records
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {previewRows.length > 0
                  ? `Showing first ${previewRows.length} of ${totalRowCount.toLocaleString("en-IN")} rows from the uploaded file. All 18 columns will be imported.`
                  : "Upload an Excel or CSV file to validate and preview records."}
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Table with Sticky Navy Header (18-Column Sequence) */}
        <div className="overflow-x-auto max-h-[360px] relative">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-[#1c2e4a] text-white z-10 select-none text-[11px]">
              <tr>
                <th className="px-3 py-2.5 font-bold text-center w-12 border-b border-slate-700">#</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Medicine ID</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[160px]">Brand Name</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Types</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[180px]">Drug Composition</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Strength</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[140px]">Component in Pack</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[140px]">Dosage Form</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[150px]">Ethical / Generic Classification</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[140px]">Prescription Requirement</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Pack Size</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Pack Unit</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">MRP (INR)</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[180px]">Manufacturer</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[180px]">Marketing Company</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[160px]">Therapeutic Class</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700">Listing Status</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[160px]">Source URL</th>
                <th className="px-3 py-2.5 font-bold whitespace-nowrap border-b border-slate-700 min-w-[160px]">Image Link</th>
                <th className="px-3 py-2.5 font-bold text-center whitespace-nowrap border-b border-slate-700">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {isParsing ? (
                <tr>
                  <td colSpan={20} className="py-12 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                      <span>Parsing Excel file and validating all 18 columns dynamically...</span>
                    </div>
                  </td>
                </tr>
              ) : previewRows.length === 0 ? (
                <tr>
                  <td colSpan={20} className="py-12 text-center text-muted-foreground">
                    No records to preview. Please upload an Excel (.xlsx) or CSV file.
                  </td>
                </tr>
              ) : (
                previewRows.map((row, idx) => (
                  <tr key={row.medicine_id || idx} className="hover:bg-slate-50 transition-colors text-slate-700">
                    <td className="px-3 py-2 text-center font-medium text-slate-500 tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 whitespace-nowrap">{row.medicine_id}</td>
                    <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">{row.brand_name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.types ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200/60">
                          {row.types}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-800">{row.drug_composition || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-medium text-slate-800">{row.strength || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-700">{row.component_in_pack || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.dosage_form || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.ethical_generic_classification ? (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                            row.ethical_generic_classification.toLowerCase().includes("generic")
                              ? "bg-amber-50 text-amber-800 border border-amber-200/60"
                              : "bg-emerald-50 text-emerald-800 border border-emerald-200/60"
                          }`}
                        >
                          {row.ethical_generic_classification}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap font-medium text-slate-800">
                      {row.prescription_requirement || "-"}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{row.pack_size || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.pack_unit || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap font-semibold text-emerald-700 tabular-nums">
                      {row.mrp_inr !== undefined && row.mrp_inr !== null ? `₹${row.mrp_inr}` : "-"}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{row.manufacturer || "-"}</td>
                    <td className="px-3 py-2 text-slate-700">{row.marketing_company || "-"}</td>
                    <td className="px-3 py-2 text-slate-700">{row.therapeutic_class || "-"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                        {row.listing_status || "Active"}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.source_url ? (
                        <a
                          href={row.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline text-[11px] max-w-[140px] truncate"
                          title={row.source_url}
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span className="truncate">{row.source_url}</span>
                        </a>
                      ) : (
                        <span className="text-slate-400 font-mono">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {row.image_link ? (
                        <a
                          href={row.image_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline text-[11px] max-w-[140px] truncate"
                          title={row.image_link}
                        >
                          <ImageIcon className="h-3 w-3 shrink-0" />
                          <span className="truncate">{row.image_link}</span>
                        </a>
                      ) : (
                        <span className="text-slate-400 font-mono">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-[#08A66A] border border-emerald-200">
                        ✔ Valid
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── 5. Bottom Progress and Confirm Action Section ────────────────────── */}
      <Card className="p-4 bg-white border border-slate-200/80 shadow-xs rounded-xl space-y-3.5">
        {/* Progress Bar Row */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-600" />
              <span className="font-bold text-slate-900">Import Progress</span>
            </div>
            <span className="font-semibold text-slate-800 tabular-nums">
              {progressPercent}% ({progressProcessed.toLocaleString("en-IN")} / {progressTotal.toLocaleString("en-IN")})
            </span>
          </div>

          <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#08A66A] transition-all duration-300 rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Bottom Counts Row & Action Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
          {/* 4 Status Pills */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Inserted */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 text-xs font-semibold text-[#08A66A]">
              <span className="text-base leading-none font-bold">+</span>
              <span>Inserted</span>
              <span className="font-bold tabular-nums ml-1">
                {(progress?.imported || 0).toLocaleString("en-IN")}
              </span>
            </div>

            {/* Updated */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50/60 text-xs font-semibold text-blue-700">
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Updated</span>
              <span className="font-bold tabular-nums ml-1">
                {(progress?.updated || 0).toLocaleString("en-IN")}
              </span>
            </div>

            {/* Skipped (Duplicates) */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50/60 text-xs font-semibold text-amber-700">
              <span className="text-xs">⏭</span>
              <span>Skipped (Duplicates)</span>
              <span className="font-bold tabular-nums ml-1">
                {(duplicateRowCount || 0).toLocaleString("en-IN")}
              </span>
            </div>

            {/* Failed (Invalid) */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50/60 text-xs font-semibold text-rose-700">
              <span className="text-xs">✕</span>
              <span>Failed (Invalid)</span>
              <span className="font-bold tabular-nums ml-1">
                {((progress?.failed || 0) + invalidRowCount).toLocaleString("en-IN")}
              </span>
            </div>
          </div>

          {/* Confirm Button */}
          <div className="flex flex-col items-center sm:items-end">
            <Button
              disabled={isImporting || isParsing || validRowCount === 0}
              onClick={() => handleStartImport()}
              className="bg-[#08A66A] hover:bg-[#068e59] text-white font-bold h-10 px-5 rounded-lg gap-2 shadow-xs text-xs"
            >
              {isImporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importing... ({progressPercent}%)
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Confirm Import ({validRowCount.toLocaleString("en-IN")})
                </>
              )}
            </Button>
            <span className="text-[10px] text-muted-foreground mt-1">
              {validRowCount > 0
                ? "This will import all valid records into the catalogue."
                : "Select an Excel or CSV file to import."}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
