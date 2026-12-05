import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  History, Download, Printer, Search, Calendar, Filter, Eye, RefreshCw,
  FileSpreadsheet, FileText, CheckCircle2, Clock, XCircle, ArrowUpRight, ArrowDownRight,
  ExternalLink,
} from "lucide-react";
import { actions, useStore, type StockAdjustment } from "@/lib/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import * as XLSX from "xlsx";

export const Route = createFileRoute("/_app/stock-audit-history")({
  head: () => ({ meta: [{ title: "Stock Audit History · RSP Medical Billing" }] }),
  component: StockAuditHistoryPage,
});

type DatePeriod =
  | "all"
  | "today"
  | "yesterday"
  | "last7days"
  | "thisMonth"
  | "previousMonth"
  | "custom";

export function StockAuditHistoryPage() {
  const stockAdjustments = useStore((s) => s.stockAdjustments || []);
  const medicines = useStore((s) => s.medicines || []);

  // Date Period Filter
  const [period, setPeriod] = useState<DatePeriod>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  // Granular Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [medicineFilter, setMedicineFilter] = useState("all");
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [batchFilter, setBatchFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "excess" | "shortage">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "approved" | "pending" | "rejected">("all");
  const [userFilter, setUserFilter] = useState("all");

  // Detail Modal
  const [selectedAdjustment, setSelectedAdjustment] = useState<StockAdjustment | null>(null);

  useEffect(() => {
    actions.syncStockAdjustments();
    actions.syncMedicines();
  }, []);

  const medicineCodeMap = useMemo(() => {
    const map = new Map<string, string>();
    medicines.forEach((m) => {
      if (m.id && m.code) map.set(m.id.toLowerCase(), m.code.toLowerCase());
      if (m.name && m.code) map.set(`n:${m.name.toLowerCase().trim()}`, m.code.toLowerCase());
    });
    return map;
  }, [medicines]);

  // Distinct values for filter dropdowns
  const distinctMedicines = useMemo(() => {
    return Array.from(new Set(stockAdjustments.map((a) => a.medicineName).filter(Boolean))).sort();
  }, [stockAdjustments]);

  const distinctManufacturers = useMemo(() => {
    return Array.from(new Set(stockAdjustments.map((a) => a.manufacturer).filter(Boolean))).sort();
  }, [stockAdjustments]);

  const distinctBatches = useMemo(() => {
    return Array.from(new Set(stockAdjustments.map((a) => a.batch).filter(Boolean))).sort();
  }, [stockAdjustments]);

  const distinctUsers = useMemo(() => {
    const set = new Set<string>();
    stockAdjustments.forEach((a) => {
      if (a.requestedByName) set.add(a.requestedByName);
      if (a.approvedByName) set.add(a.approvedByName);
    });
    return Array.from(set).sort();
  }, [stockAdjustments]);

  // Date range calculation
  const dateRange = useMemo(() => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    if (period === "all") return null;

    if (period === "today") {
      return { start: todayStr, end: todayStr };
    }

    if (period === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().slice(0, 10);
      return { start: yStr, end: yStr };
    }

    if (period === "last7days") {
      const d7 = new Date(now);
      d7.setDate(d7.getDate() - 7);
      return { start: d7.toISOString().slice(0, 10), end: todayStr };
    }

    if (period === "thisMonth") {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      return { start: firstDay, end: todayStr };
    }

    if (period === "previousMonth") {
      const prevMonthFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10);
      const prevMonthLast = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().slice(0, 10);
      return { start: prevMonthFirst, end: prevMonthLast };
    }

    if (period === "custom") {
      return { start: customStart, end: customEnd };
    }

    return null;
  }, [period, customStart, customEnd]);

  // Filtered dataset
  const filteredRecords = useMemo(() => {
    return stockAdjustments.filter((adj) => {
      // Date Period
      if (dateRange) {
        const itemDate = (adj.requestedAt || adj.createdAt || "").slice(0, 10);
        if (dateRange.start && itemDate < dateRange.start) return false;
        if (dateRange.end && itemDate > dateRange.end) return false;
      }

      // Status
      if (statusFilter !== "all" && adj.status !== statusFilter) return false;

      // Type
      if (typeFilter !== "all" && adj.adjustmentType !== typeFilter) return false;

      // Medicine
      if (medicineFilter !== "all" && adj.medicineName !== medicineFilter) return false;

      // Manufacturer
      if (manufacturerFilter !== "all" && adj.manufacturer !== manufacturerFilter) return false;

      // Batch
      if (batchFilter !== "all" && adj.batch !== batchFilter) return false;

      // User / Approver
      if (userFilter !== "all") {
        const matchReq = adj.requestedByName === userFilter;
        const matchApp = adj.approvedByName === userFilter;
        if (!matchReq && !matchApp) return false;
      }

      // Free Search (supports exact Medicine ID + partial Name / Batch / Manufacturer / Reason / Adjustment No)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const linkedCode =
          medicineCodeMap.get((adj.medicineId || "").toLowerCase()) ||
          medicineCodeMap.get(`n:${(adj.medicineName || "").toLowerCase().trim()}`) ||
          "";
        const exactIdMatch =
          (adj.medicineId || "").toLowerCase() === q ||
          (linkedCode && linkedCode === q);
        const m1 = adj.medicineName.toLowerCase().includes(q);
        const m2 = adj.batch.toLowerCase().includes(q);
        const m3 = (adj.manufacturer || "").toLowerCase().includes(q);
        const m4 = adj.reason.toLowerCase().includes(q);
        const m5 = adj.adjustmentNo.toLowerCase().includes(q);
        const m6 = adj.requestedByName.toLowerCase().includes(q);
        const m7 = (adj.approvedByName || "").toLowerCase().includes(q);
        if (!exactIdMatch && !m1 && !m2 && !m3 && !m4 && !m5 && !m6 && !m7) return false;
      }

      return true;
    });
  }, [
    stockAdjustments,
    medicineCodeMap,
    dateRange,
    statusFilter,
    typeFilter,
    medicineFilter,
    manufacturerFilter,
    batchFilter,
    userFilter,
    searchQuery,
  ]);

  // Export to Excel
  function exportToExcel() {
    if (filteredRecords.length === 0) {
      toast.error("No records to export");
      return;
    }

    const dataRows = filteredRecords.map((a) => ({
      "Adjustment No": a.adjustmentNo,
      "Date": (a.requestedAt || a.createdAt || "").slice(0, 10),
      "Medicine Name": a.medicineName,
      "Manufacturer": a.manufacturer || "—",
      "Batch": a.batch,
      "Expiry": a.expiry,
      "Previous Stock": a.previousStock,
      "Adjustment Qty": a.adjustmentQty,
      "New Stock": a.newStock,
      "Adjustment Type": a.adjustmentType.toUpperCase(),
      "Reason": a.reason,
      "Requested By": a.requestedByName,
      "Approved By": a.approvedByName || "—",
      "Status": a.status.toUpperCase(),
      "Applied to Stock": a.appliedToStock ? "YES" : "NO",
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Stock Audit History");

    const filename = `Stock_Audit_History_${period}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(workbook, filename);
    toast.success(`Exported ${filteredRecords.length} records to ${filename}`);
  }

  // Print PDF
  function handlePrint() {
    window.print();
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto print:p-0">
      {/* ── Header ───────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <History className="h-6 w-6 text-primary" /> Stock Audit History
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Audit log of all stock adjustments, approval transactions, and physical variance reconciliations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              actions.syncStockAdjustments();
              toast.success("Synchronized with database");
            }}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={exportToExcel}
            className="gap-1.5 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-300"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="gap-1.5 text-xs"
          >
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </Button>
        </div>
      </div>

      {/* ── Separation Notice Card ─────────────────────────────────────────── */}
      <Card className="p-3.5 bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 flex items-center justify-between text-xs print:hidden">
        <div className="flex items-center gap-2.5 text-blue-900 dark:text-blue-200">
          <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
          <span>
            <strong>Audit Separation Policy:</strong> This page audits approved & pending stock adjustments. Physical stock audit worksheets are managed separately in{" "}
            <a href="/audit-inventory" className="underline font-semibold hover:text-blue-700 inline-flex items-center gap-0.5">
              Audit Inventory Worksheet <ExternalLink className="h-3 w-3 inline" />
            </a>.
          </span>
        </div>
      </Card>

      {/* ── Period Selector Bar ─────────────────────────────────────────────── */}
      <Card className="p-3 border bg-muted/40 print:hidden space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold mr-1 flex items-center gap-1 text-muted-foreground">
              <Calendar className="h-3.5 w-3.5" /> Period:
            </span>
            {(
              [
                ["all", "All Time"],
                ["today", "Today"],
                ["yesterday", "Yesterday"],
                ["last7days", "Last 7 Days"],
                ["thisMonth", "This Month"],
                ["previousMonth", "Previous Month"],
                ["custom", "Custom Range"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={period === key ? "default" : "outline"}
                onClick={() => setPeriod(key as DatePeriod)}
                className={cn(
                  "h-7 px-2.5 text-xs",
                  period === key && "bg-primary text-primary-foreground font-semibold"
                )}
              >
                {label}
              </Button>
            ))}
          </div>

          {period === "custom" && (
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-7 text-xs w-36 bg-background"
                placeholder="Start date"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-7 text-xs w-36 bg-background"
                placeholder="End date"
              />
            </div>
          )}
        </div>

        {/* ── Granular Filters ──────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 border-t">
          {/* Free Search */}
          <div className="relative sm:col-span-2">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search medicine, batch, reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 h-8 text-xs bg-background"
            />
          </div>

          {/* Medicine Filter */}
          <div>
            <Select value={medicineFilter} onValueChange={setMedicineFilter}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="All Medicines" />
              </SelectTrigger>
              <SelectContent className="max-h-56">
                <SelectItem value="all">All Medicines</SelectItem>
                {distinctMedicines.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Batch Filter */}
          <div>
            <Select value={batchFilter} onValueChange={setBatchFilter}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="All Batches" />
              </SelectTrigger>
              <SelectContent className="max-h-56">
                <SelectItem value="all">All Batches</SelectItem>
                {distinctBatches.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Type Filter */}
          <div>
            <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types (+ / -)</SelectItem>
                <SelectItem value="excess">Excess (+)</SelectItem>
                <SelectItem value="shortage">Shortage (-)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Status Filter */}
          <div>
            <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* ── Table: Display Columns specified in prompt ───────────────────────── */}
      <Card className="overflow-hidden border shadow-sm">
        <div className="p-3 bg-muted/30 border-b flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Showing <strong>{filteredRecords.length}</strong> adjustment transactions
          </span>
          <span className="font-mono text-[11px]">Period: {period.toUpperCase()}</span>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 text-xs">
                <TableHead className="font-semibold">Date</TableHead>
                <TableHead className="font-semibold">Medicine</TableHead>
                <TableHead className="font-semibold">Batch</TableHead>
                <TableHead className="text-right font-semibold">Previous Stock</TableHead>
                <TableHead className="text-center font-semibold">Adjustment (+ / -)</TableHead>
                <TableHead className="text-right font-semibold">New Stock</TableHead>
                <TableHead className="font-semibold">Reason</TableHead>
                <TableHead className="font-semibold">Requested By</TableHead>
                <TableHead className="font-semibold">Approved By</TableHead>
                <TableHead className="text-center font-semibold">Status</TableHead>
                <TableHead className="text-right font-semibold print:hidden">View</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRecords.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="text-center py-12 text-muted-foreground text-xs">
                    No stock adjustment audit records found for the selected period and filters.
                  </TableCell>
                </TableRow>
              ) : (
                filteredRecords.map((rec) => {
                  const dateStr = (rec.requestedAt || rec.createdAt || "").slice(0, 10);
                  const isPositive = rec.adjustmentQty > 0;
                  return (
                    <TableRow key={rec.id} className="text-xs hover:bg-muted/30 transition-colors">
                      {/* Date */}
                      <TableCell className="font-mono whitespace-nowrap text-muted-foreground">
                        {dateStr}
                      </TableCell>

                      {/* Medicine */}
                      <TableCell className="font-medium text-foreground">
                        <div>{rec.medicineName}</div>
                        {rec.manufacturer && (
                          <div className="text-[10px] text-muted-foreground">{rec.manufacturer}</div>
                        )}
                      </TableCell>

                      {/* Batch */}
                      <TableCell className="font-mono text-muted-foreground">
                        {rec.batch}
                      </TableCell>

                      {/* Previous Stock */}
                      <TableCell className="text-right tabular-nums">
                        {rec.previousStock}
                      </TableCell>

                      {/* Adjustment (+ / -) */}
                      <TableCell className="text-center tabular-nums font-bold">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded text-[11px]",
                            isPositive
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                          )}
                        >
                          {isPositive ? `+${rec.adjustmentQty}` : rec.adjustmentQty}
                        </span>
                      </TableCell>

                      {/* New Stock */}
                      <TableCell className="text-right tabular-nums font-bold text-foreground">
                        {rec.newStock}
                      </TableCell>

                      {/* Reason */}
                      <TableCell className="max-w-[180px] truncate text-muted-foreground" title={rec.reason}>
                        {rec.reason}
                      </TableCell>

                      {/* Requested By */}
                      <TableCell className="text-muted-foreground">
                        {rec.requestedByName}
                      </TableCell>

                      {/* Approved By */}
                      <TableCell className="text-muted-foreground">
                        {rec.approvedByName || (rec.status === "pending" ? "— (Pending)" : "—")}
                      </TableCell>

                      {/* Status */}
                      <TableCell className="text-center">
                        {rec.status === "approved" && (
                          <Badge className="bg-emerald-600 text-white hover:bg-emerald-600 text-[10px]">
                            Approved
                          </Badge>
                        )}
                        {rec.status === "pending" && (
                          <Badge variant="secondary" className="bg-amber-100 text-amber-800 text-[10px]">
                            Pending
                          </Badge>
                        )}
                        {rec.status === "rejected" && (
                          <Badge variant="destructive" className="text-[10px]">
                            Rejected
                          </Badge>
                        )}
                      </TableCell>

                      {/* View Action Modal */}
                      <TableCell className="text-right print:hidden">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedAdjustment(rec)}
                          className="h-7 w-7 p-0"
                          title="View Details"
                        >
                          <Eye className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* ── Detailed View Modal ──────────────────────────────────────────────── */}
      <Dialog open={!!selectedAdjustment} onOpenChange={(open) => !open && setSelectedAdjustment(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" /> Adjustment Details
            </DialogTitle>
            <DialogDescription>
              Transaction audit record: <strong>{selectedAdjustment?.adjustmentNo}</strong>
            </DialogDescription>
          </DialogHeader>

          {selectedAdjustment && (
            <div className="space-y-4 pt-2 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/30">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Medicine Name</span>
                  <span className="font-bold text-foreground text-sm">{selectedAdjustment.medicineName}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Manufacturer</span>
                  <span className="font-medium">{selectedAdjustment.manufacturer || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Batch Number</span>
                  <span className="font-mono font-medium">{selectedAdjustment.batch}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Expiry Date</span>
                  <span className="font-mono font-medium">{selectedAdjustment.expiry || "—"}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center p-3 rounded-lg border bg-background">
                <div className="p-2 rounded bg-muted/40">
                  <span className="text-muted-foreground block text-[10px]">Previous Stock</span>
                  <span className="text-base font-semibold">{selectedAdjustment.previousStock}</span>
                </div>
                <div className="p-2 rounded bg-muted/40">
                  <span className="text-muted-foreground block text-[10px]">Adjustment</span>
                  <span className={cn(
                    "text-base font-bold",
                    selectedAdjustment.adjustmentQty > 0 ? "text-emerald-600" : "text-rose-600"
                  )}>
                    {selectedAdjustment.adjustmentQty > 0
                      ? `+${selectedAdjustment.adjustmentQty}`
                      : selectedAdjustment.adjustmentQty}
                  </span>
                </div>
                <div className="p-2 rounded bg-muted/40">
                  <span className="text-muted-foreground block text-[10px]">New Stock</span>
                  <span className="text-base font-bold text-primary">{selectedAdjustment.newStock}</span>
                </div>
              </div>

              <div className="space-y-1.5 p-3 rounded-lg border">
                <span className="text-muted-foreground block text-[10px] font-semibold">Reason</span>
                <p className="text-foreground leading-relaxed">{selectedAdjustment.reason}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] p-3 rounded-lg border bg-muted/20">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Requested By</span>
                  <span className="font-medium">{selectedAdjustment.requestedByName}</span>
                  <span className="block text-[10px] text-muted-foreground font-mono">
                    {new Date(selectedAdjustment.requestedAt).toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">
                    {selectedAdjustment.status === "rejected" ? "Rejected By" : "Approved By"}
                  </span>
                  <span className="font-medium">
                    {selectedAdjustment.approvedByName || selectedAdjustment.rejectedByName || "—"}
                  </span>
                  {(selectedAdjustment.approvedAt || selectedAdjustment.rejectedAt) && (
                    <span className="block text-[10px] text-muted-foreground font-mono">
                      {new Date(
                        (selectedAdjustment.approvedAt || selectedAdjustment.rejectedAt) as string
                      ).toLocaleString()}
                    </span>
                  )}
                </div>
              </div>

              {selectedAdjustment.rejectionReason && (
                <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300">
                  <span className="font-semibold block text-[10px]">Rejection Reason:</span>
                  <span>{selectedAdjustment.rejectionReason}</span>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedAdjustment(null)}
              className="text-xs"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
