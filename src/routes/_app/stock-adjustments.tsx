import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Search, SlidersHorizontal, Plus, Minus, CheckCircle2, XCircle, Clock,
  ArrowUpRight, ArrowDownRight, RefreshCw, AlertTriangle, PackageCheck,
  Save, RotateCcw, Send, History, Boxes, Check, AlertCircle, Eye,
} from "lucide-react";
import { actions, useStore, type StockAdjustment, type Medicine } from "@/lib/store";
import { getUser } from "@/lib/auth";
import { useTenant } from "@/lib/tenant";
import { daysToExpiry } from "@/lib/expiry";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { filterSearchMedicines } from "@/lib/barcode-scanner";
import { sb_searchMedicines } from "@/lib/medicines-supabase";

export const Route = createFileRoute("/_app/stock-adjustments")({
  head: () => ({ meta: [{ title: "Stock Adjustment · RSP Medical Billing" }] }),
  component: StockAdjustmentsPage,
});

const QUICK_REASONS = [
  "Physical count verification",
  "Damaged / Broken packaging",
  "Expired / Near-expiry removal",
  "Found unrecorded stock",
  "Supplier sample added",
  "Dispensing count correction",
  "Theft / Unaccounted loss",
];

interface RowAdjustment {
  physicalCount?: number;
  adjustmentType: "excess" | "shortage";
  adjustmentQty: number; // positive number > 0
  reason: string;
  selected: boolean;
}

export function StockAdjustmentsPage() {
  const stockAdjustments = useStore((s) => s.stockAdjustments || []);
  const medicines = useStore((s) => s.medicines || []);
  const [currentUser, setCurrentUser] = useState<ReturnType<typeof getUser>>(null);
  const tenant = useTenant();
  const tenantId = tenant?.id || "default";

  // Tab State
  const [activeTab, setActiveTab] = useState<"worksheet" | "approvals">("worksheet");

  // In-memory adjustments state keyed by medicine ID
  const [adjustmentsMap, setAdjustmentsMap] = useState<Record<string, RowAdjustment>>({});

  // Filters for Worksheet
  const [searchQuery, setSearchQuery] = useState("");
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [rackFilter, setRackFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState<"all" | "in_stock" | "low" | "out">("all");
  const [expiryFilter, setExpiryFilter] = useState<"all" | "expired" | "expiring_30" | "expiring_90">("all");
  const [adjustmentFilter, setAdjustmentFilter] = useState<"all" | "adjusted" | "excess" | "shortage" | "unchanged">("all");

  // Pagination for Worksheet
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Submit Modal
  const [openSubmitDialog, setOpenSubmitDialog] = useState(false);
  const [defaultReason, setDefaultReason] = useState("Physical count verification");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Approval Queue State
  const [approvalSearchQuery, setApprovalSearchQuery] = useState("");
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);
  const [rejectingAdj, setRejectingAdj] = useState<StockAdjustment | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);
  const [isApproving, setIsApproving] = useState(false);

  // Stale confirmation modal
  const [staleApprovalAdj, setStaleApprovalAdj] = useState<{ adj: StockAdjustment; liveStock: number } | null>(null);

  useEffect(() => {
    setCurrentUser(getUser());
    actions.syncStockAdjustments();
    actions.syncMedicines();

    // Check for saved draft in localStorage
    try {
      const draftKey = `rsp_stock_adj_draft_${tenantId}`;
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          setAdjustmentsMap(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, [tenantId]);

  const role = ((currentUser?.role as string) || "").trim();
  const isSuperAdmin = role.toUpperCase() === "SUPERADMIN" || (currentUser as any)?.isSuperAdmin;
  const isAdmin = !isSuperAdmin && (role === "Shop Admin" || role.toUpperCase() === "ADMIN" || role.toUpperCase() === "SHOP_ADMIN" || role.toUpperCase() === "OWNER");

  // Distinct Filter Options
  const distinctManufacturers = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      const comp = (m.company || "").trim();
      if (comp) set.add(comp);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  const distinctRacks = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      const r = (m.rack || "").trim();
      if (r) set.add(r);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  // Debounced Supabase fallback search for exact Medicine IDs / large inventories
  useEffect(() => {
    const raw = searchQuery.trim();
    if (raw.length < 2 || !tenantId || tenantId === "default") return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { medicines: remoteMeds } = await sb_searchMedicines(tenantId, raw);
        if (active && remoteMeds && remoteMeds.length > 0) {
          actions.mergeMedicines(remoteMeds);
        }
      } catch {}
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, tenantId]);

  // Filtered Medicines for Worksheet (supports exact Medicine ID + partial Name / Batch / MFR)
  const filteredMeds = useMemo(() => {
    const baseList = searchQuery.trim() ? filterSearchMedicines(medicines, searchQuery) : medicines;

    return baseList.filter((m) => {

      // 2. Manufacturer Filter
      if (manufacturerFilter !== "all") {
        if ((m.company || "").trim().toLowerCase() !== manufacturerFilter.toLowerCase()) {
          return false;
        }
      }

      // 3. Rack Filter
      if (rackFilter !== "all") {
        if ((m.rack || "").trim().toLowerCase() !== rackFilter.toLowerCase()) {
          return false;
        }
      }

      // 4. Stock Filter
      const qty = Number(m.stock) || 0;
      if (stockFilter === "in_stock" && qty <= 0) return false;
      if (stockFilter === "low" && (qty <= 0 || qty > 10)) return false;
      if (stockFilter === "out" && qty > 0) return false;

      // 5. Expiry Filter
      if (expiryFilter !== "all" && m.expiry) {
        const days = daysToExpiry(m.expiry);
        if (expiryFilter === "expired" && (days === null || days > 0)) return false;
        if (expiryFilter === "expiring_30" && (days === null || days < 0 || days > 30)) return false;
        if (expiryFilter === "expiring_90" && (days === null || days < 0 || days > 90)) return false;
      }

      // 6. Adjustment Status Filter
      const adj = adjustmentsMap[m.id];
      const hasAdj = adj && adj.adjustmentQty > 0;
      if (adjustmentFilter === "adjusted" && !hasAdj) return false;
      if (adjustmentFilter === "excess" && (!hasAdj || adj.adjustmentType !== "excess")) return false;
      if (adjustmentFilter === "shortage" && (!hasAdj || adj.adjustmentType !== "shortage")) return false;
      if (adjustmentFilter === "unchanged" && hasAdj) return false;

      return true;
    });
  }, [medicines, searchQuery, manufacturerFilter, rackFilter, stockFilter, expiryFilter, adjustmentFilter, adjustmentsMap]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, manufacturerFilter, rackFilter, stockFilter, expiryFilter, adjustmentFilter, pageSize]);

  // Paginated Medicines
  const totalPages = Math.max(1, Math.ceil(filteredMeds.length / pageSize));
  const paginatedMeds = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredMeds.slice(start, start + pageSize);
  }, [filteredMeds, currentPage, pageSize]);

  // Pending adjustments queue
  const pendingAdjustments = useMemo(() => {
    return stockAdjustments
      .filter((a) => a.status === "pending")
      .filter((a) => {
        if (!approvalSearchQuery.trim()) return true;
        const q = approvalSearchQuery.toLowerCase().trim();
        return (
          a.medicineName.toLowerCase().includes(q) ||
          a.batch.toLowerCase().includes(q) ||
          a.adjustmentNo.toLowerCase().includes(q) ||
          (a.requestedByName || "").toLowerCase().includes(q)
        );
      });
  }, [stockAdjustments, approvalSearchQuery]);

  // Row Adjustment Handlers
  const handlePhysicalCountChange = (med: Medicine, value: string) => {
    const currentStock = Number(med.stock) || 0;
    if (value === "") {
      setAdjustmentsMap((prev) => {
        const updated = { ...prev };
        delete updated[med.id];
        return updated;
      });
      return;
    }

    const count = parseInt(value, 10);
    if (isNaN(count) || count < 0) return;

    const diff = count - currentStock;
    if (diff === 0) {
      setAdjustmentsMap((prev) => {
        const updated = { ...prev };
        delete updated[med.id];
        return updated;
      });
      return;
    }

    const isExcess = diff > 0;
    const qty = Math.abs(diff);

    setAdjustmentsMap((prev) => ({
      ...prev,
      [med.id]: {
        physicalCount: count,
        adjustmentType: isExcess ? "excess" : "shortage",
        adjustmentQty: qty,
        reason: prev[med.id]?.reason || defaultReason,
        selected: true,
      },
    }));
  };

  const handleToggleAdjustmentType = (med: Medicine, type: "excess" | "shortage") => {
    const current = adjustmentsMap[med.id];
    const qty = current?.adjustmentQty || 1;
    setAdjustmentsMap((prev) => ({
      ...prev,
      [med.id]: {
        physicalCount: undefined,
        adjustmentType: type,
        adjustmentQty: qty,
        reason: prev[med.id]?.reason || defaultReason,
        selected: true,
      },
    }));
  };

  const handleAdjustmentQtyChange = (med: Medicine, value: string) => {
    if (value === "") {
      setAdjustmentsMap((prev) => {
        const updated = { ...prev };
        delete updated[med.id];
        return updated;
      });
      return;
    }

    const qty = Math.abs(parseInt(value, 10) || 0);
    if (qty === 0) {
      setAdjustmentsMap((prev) => {
        const updated = { ...prev };
        delete updated[med.id];
        return updated;
      });
      return;
    }

    const currentType = adjustmentsMap[med.id]?.adjustmentType || "excess";
    setAdjustmentsMap((prev) => ({
      ...prev,
      [med.id]: {
        physicalCount: undefined,
        adjustmentType: currentType,
        adjustmentQty: qty,
        reason: prev[med.id]?.reason || defaultReason,
        selected: true,
      },
    }));
  };

  const handleReasonChange = (medId: string, reason: string) => {
    setAdjustmentsMap((prev) => {
      if (!prev[medId]) return prev;
      return {
        ...prev,
        [medId]: {
          ...prev[medId],
          reason,
        },
      };
    });
  };

  const handleToggleRowSelection = (medId: string) => {
    setAdjustmentsMap((prev) => {
      const existing = prev[medId];
      if (!existing) return prev;
      return {
        ...prev,
        [medId]: {
          ...existing,
          selected: !existing.selected,
        },
      };
    });
  };

  // Draft Handlers
  const handleSaveDraft = () => {
    try {
      const draftKey = `rsp_stock_adj_draft_${tenantId}`;
      localStorage.setItem(draftKey, JSON.stringify(adjustmentsMap));
      const count = Object.values(adjustmentsMap).filter((a) => a.adjustmentQty > 0).length;
      toast.success(`Saved draft with ${count} stock adjustments.`);
    } catch (err: any) {
      toast.error(`Failed to save draft: ${err?.message || String(err)}`);
    }
  };

  const handleClearAll = () => {
    setAdjustmentsMap({});
    try {
      const draftKey = `rsp_stock_adj_draft_${tenantId}`;
      localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    toast.info("Cleared all entered stock adjustments.");
  };

  // Computed summary for selected rows ready to submit
  const selectedAdjustments = useMemo(() => {
    const list: Array<{ med: Medicine; adj: RowAdjustment }> = [];
    Object.entries(adjustmentsMap).forEach(([medId, adj]) => {
      if (adj.selected && adj.adjustmentQty > 0) {
        const med = medicines.find((m) => m.id === medId);
        if (med) {
          list.push({ med, adj });
        }
      }
    });
    return list;
  }, [adjustmentsMap, medicines]);

  const summary = useMemo(() => {
    let excessCount = 0;
    let shortageCount = 0;
    let excessUnits = 0;
    let shortageUnits = 0;

    selectedAdjustments.forEach(({ adj }) => {
      if (adj.adjustmentType === "excess") {
        excessCount++;
        excessUnits += adj.adjustmentQty;
      } else {
        shortageCount++;
        shortageUnits += adj.adjustmentQty;
      }
    });

    return {
      totalRows: selectedAdjustments.length,
      excessCount,
      shortageCount,
      excessUnits,
      shortageUnits,
    };
  }, [selectedAdjustments]);

  // Select all / Deselect all for current page/filtered
  const allFilteredAdjustedSelected = useMemo(() => {
    const adjustedFiltered = filteredMeds.filter((m) => adjustmentsMap[m.id]?.adjustmentQty > 0);
    if (adjustedFiltered.length === 0) return false;
    return adjustedFiltered.every((m) => adjustmentsMap[m.id]?.selected);
  }, [filteredMeds, adjustmentsMap]);

  const handleToggleSelectAll = () => {
    const targetState = !allFilteredAdjustedSelected;
    setAdjustmentsMap((prev) => {
      const updated = { ...prev };
      filteredMeds.forEach((m) => {
        if (updated[m.id] && updated[m.id].adjustmentQty > 0) {
          updated[m.id] = {
            ...updated[m.id],
            selected: targetState,
          };
        }
      });
      return updated;
    });
  };

  // Bulk Submission Handler
  const handleConfirmSubmit = async () => {
    if (selectedAdjustments.length === 0) {
      toast.error("No valid adjustments selected to submit.");
      return;
    }

    setIsSubmitting(true);
    try {
      const items = selectedAdjustments.map(({ med, adj }) => {
        const prevStock = Number(med.stock) || 0;
        const safeQty = Math.max(1, Math.abs(Math.trunc(Number(adj.adjustmentQty) || 1)));
        const signedQty = adj.adjustmentType === "excess" ? safeQty : -safeQty;
        const newStock = Math.max(0, prevStock + signedQty);
        const reason = adj.reason.trim() || defaultReason;

        return {
          medicineId: med.id,
          medicineName: med.name,
          manufacturer: med.company || "",
          batch: med.batch || "",
          expiry: med.expiry || "",
          previousStock: prevStock,
          adjustmentQty: safeQty,
          newStock,
          adjustmentType: adj.adjustmentType,
          reason,
        };
      });

      const res = await actions.createBulkStockAdjustments(items, {
        id: currentUser?.id || "unknown",
        authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
        name: currentUser?.name || "Employee",
        role: currentUser?.role,
      });

      if (res.error) {
        toast.error(`Submission failed: ${res.error}`);
        return;
      }

      toast.success(`Successfully submitted ${res.created.length} stock adjustments for Shop Admin approval.`);

      // Refresh the Admin Approval Queue from Supabase after successful submission
      await actions.syncStockAdjustments(tenantId);

      // Remove submitted adjustments from state & draft
      setAdjustmentsMap((prev) => {
        const updated = { ...prev };
        selectedAdjustments.forEach(({ med }) => {
          delete updated[med.id];
        });
        try {
          const draftKey = `rsp_stock_adj_draft_${tenantId}`;
          localStorage.setItem(draftKey, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });

      setOpenSubmitDialog(false);
      setActiveTab("approvals");
    } catch (err: any) {
      toast.error(`Submission failed: ${err?.message || String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Approval Handlers
  const handleApproveSingle = async (adj: StockAdjustment) => {
    if (!isAdmin) {
      toast.error("Only authorized Shop Admin can approve stock adjustments.");
      return;
    }

    const liveMed = medicines.find((m) => m.id === adj.medicineId);
    const liveStock = liveMed ? Number(liveMed.stock) || 0 : adj.previousStock;

    // Check for stale stock
    if (liveStock !== adj.previousStock) {
      setStaleApprovalAdj({ adj, liveStock });
      return;
    }

    setIsApproving(true);
    try {
      const res = await actions.approveStockAdjustment(
        adj.id,
        {
          id: currentUser?.id || "admin",
          authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
          name: currentUser?.name || "Shop Admin",
          role: currentUser?.role,
        },
        { forceStale: false }
      );

      if (res.success) {
        toast.success(`Approved ${adj.adjustmentNo} for ${adj.medicineName}. Stock updated to ${res.adj?.newStock}.`);
        setSelectedPendingIds((prev) => prev.filter((id) => id !== adj.id));
      } else {
        toast.error(res.error || "Approval failed.");
      }
    } catch (err: any) {
      toast.error(`Approval error: ${err?.message || String(err)}`);
    } finally {
      setIsApproving(false);
    }
  };

  const handleConfirmStaleApproval = async () => {
    if (!staleApprovalAdj) return;
    setIsApproving(true);
    try {
      const res = await actions.approveStockAdjustment(
        staleApprovalAdj.adj.id,
        {
          id: currentUser?.id || "admin",
          authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
          name: currentUser?.name || "Shop Admin",
          role: currentUser?.role,
        },
        { forceStale: true }
      );

      if (res.success) {
        toast.success(`Approved ${staleApprovalAdj.adj.adjustmentNo} with updated stock: ${res.adj?.newStock}.`);
        setSelectedPendingIds((prev) => prev.filter((id) => id !== staleApprovalAdj.adj.id));
      } else {
        toast.error(res.error || "Approval failed.");
      }
    } catch (err: any) {
      toast.error(`Approval error: ${err?.message || String(err)}`);
    } finally {
      setIsApproving(false);
      setStaleApprovalAdj(null);
    }
  };

  const handleRejectSingle = async () => {
    if (!rejectingAdj || !isAdmin) return;
    setIsRejecting(true);
    try {
      const res = await actions.rejectStockAdjustment(rejectingAdj.id, {
        id: currentUser?.id || "admin",
        authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
        name: currentUser?.name || "Shop Admin",
        role: currentUser?.role,
        reason: rejectionReason || "Rejected by Shop Admin",
      });

      if (res.success) {
        toast.info(`Rejected adjustment ${rejectingAdj.adjustmentNo}.`);
        setSelectedPendingIds((prev) => prev.filter((id) => id !== rejectingAdj.id));
        setRejectingAdj(null);
        setRejectionReason("");
      } else {
        toast.error(res.error || "Rejection failed.");
      }
    } catch (err: any) {
      toast.error(`Rejection error: ${err?.message || String(err)}`);
    } finally {
      setIsRejecting(false);
    }
  };

  const handleBulkApprove = async () => {
    if (!isAdmin) {
      toast.error("Only authorized Shop Admin can approve stock adjustments.");
      return;
    }
    if (selectedPendingIds.length === 0) {
      toast.error("Select at least one pending adjustment to approve.");
      return;
    }

    setIsApproving(true);
    try {
      const res = await actions.approveBulkStockAdjustments(
        selectedPendingIds,
        {
          id: currentUser?.id || "admin",
          authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
          name: currentUser?.name || "Shop Admin",
          role: currentUser?.role,
        },
        { forceStale: true }
      );

      if (res.approvedCount > 0) {
        toast.success(`Successfully approved ${res.approvedCount} adjustments.`);
      }
      if (res.errors.length > 0) {
        toast.error(`${res.errors.length} adjustments could not be approved.`);
      }
      setSelectedPendingIds([]);
    } catch (err: any) {
      toast.error(`Bulk approval error: ${err?.message || String(err)}`);
    } finally {
      setIsApproving(false);
    }
  };

  const handleBulkReject = async () => {
    if (!isAdmin) {
      toast.error("Only authorized Shop Admin can reject stock adjustments.");
      return;
    }
    if (selectedPendingIds.length === 0) {
      toast.error("Select at least one pending adjustment to reject.");
      return;
    }

    setIsRejecting(true);
    try {
      const res = await actions.rejectBulkStockAdjustments(selectedPendingIds, {
        id: currentUser?.id || "admin",
        authUid: currentUser?.authUid || (currentUser as any)?.auth_user_id,
        name: currentUser?.name || "Shop Admin",
        role: currentUser?.role,
        reason: "Bulk rejected by Shop Admin",
      });

      if (res.rejectedCount > 0) {
        toast.info(`Rejected ${res.rejectedCount} adjustments.`);
      }
      setSelectedPendingIds([]);
    } catch (err: any) {
      toast.error(`Bulk rejection error: ${err?.message || String(err)}`);
    } finally {
      setIsRejecting(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 pb-24">
      {/* ── Page Header ──────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PackageCheck className="h-6 w-6 text-primary" /> Stock Adjustment
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Full-page bulk stock corrections, physical count verification, and approval management.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link to="/stock-audit-history">
            <Button variant="outline" size="sm" className="text-xs gap-1.5 h-9">
              <History className="h-3.5 w-3.5 text-muted-foreground" /> Stock Audit History
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              actions.syncStockAdjustments();
              actions.syncMedicines();
              toast.success("Synchronized medicines & stock adjustments.");
            }}
            className="text-xs gap-1.5 h-9"
          >
            <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" /> Refresh
          </Button>
        </div>
      </div>

      {/* ── Main Tabs: Worksheet & Approval Queue ───────────────────────────── */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          setActiveTab(v as any);
          if (v === "approvals") {
            actions.syncStockAdjustments(tenantId);
          }
        }}
        className="space-y-4"
      >
        <div className="flex items-center justify-between border-b pb-3 flex-wrap gap-3">
          <TabsList className="grid grid-cols-2 w-[340px]">
            <TabsTrigger value="worksheet" className="text-xs gap-1.5 font-medium">
              <Boxes className="h-3.5 w-3.5" /> Bulk Worksheet
              {summary.totalRows > 0 && (
                <Badge variant="secondary" className="ml-1 text-[10px] h-4 px-1.5 font-bold">
                  {summary.totalRows}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="approvals" className="text-xs gap-1.5 font-medium">
              <Clock className="h-3.5 w-3.5" /> Approval Queue
              {pendingAdjustments.length > 0 && (
                <Badge variant="destructive" className="ml-1 text-[10px] h-4 px-1.5 font-bold">
                  {pendingAdjustments.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>

          {activeTab === "worksheet" && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveDraft}
                className="text-xs gap-1.5 h-8"
                title="Save pending input locally"
              >
                <Save className="h-3.5 w-3.5 text-blue-600" /> Save Draft
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearAll}
                className="text-xs gap-1.5 h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear All
              </Button>
            </div>
          )}
        </div>

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 1: BULK WORKSHEET
           ═══════════════════════════════════════════════════════════════════════ */}
        <TabsContent value="worksheet" className="space-y-4 m-0">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <Card className="p-3.5 bg-card/60 backdrop-blur border">
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
                Total Medicines
              </div>
              <div className="text-2xl font-bold mt-1 tabular-nums text-foreground flex items-center gap-2">
                <Boxes className="h-5 w-5 text-muted-foreground" />
                {filteredMeds.length.toLocaleString("en-IN")}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">Matching current filters</div>
            </Card>

            <Card className="p-3.5 bg-card/60 backdrop-blur border">
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
                Selected for Adjustment
              </div>
              <div className="text-2xl font-bold mt-1 tabular-nums text-foreground">
                {summary.totalRows} <span className="text-xs font-normal text-muted-foreground">rows</span>
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">Ready for submission</div>
            </Card>

            <Card className="p-3.5 bg-card/60 backdrop-blur border">
              <div className="text-xs text-emerald-700 font-medium uppercase tracking-wider">
                Total Excess (+)
              </div>
              <div className="text-2xl font-bold mt-1 tabular-nums text-emerald-600 flex items-center gap-1.5">
                <ArrowUpRight className="h-5 w-5" />
                +{summary.excessUnits}
              </div>
              <div className="text-[11px] text-emerald-600/80 mt-0.5">{summary.excessCount} batches increasing</div>
            </Card>

            <Card className="p-3.5 bg-card/60 backdrop-blur border">
              <div className="text-xs text-rose-700 font-medium uppercase tracking-wider">
                Total Shortage (−)
              </div>
              <div className="text-2xl font-bold mt-1 tabular-nums text-rose-600 flex items-center gap-1.5">
                <ArrowDownRight className="h-5 w-5" />
                −{summary.shortageUnits}
              </div>
              <div className="text-[11px] text-rose-600/80 mt-0.5">{summary.shortageCount} batches decreasing</div>
            </Card>
          </div>

          {/* Search & Filters Toolbar */}
          <Card className="p-3.5 bg-card/60 border space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {/* Search */}
              <div className="relative lg:col-span-2">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search Medicine Name, Batch, MFR…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              {/* Manufacturer */}
              <div>
                <Select value={manufacturerFilter} onValueChange={setManufacturerFilter}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All MFRs" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Manufacturers</SelectItem>
                    {distinctManufacturers.map((mfr) => (
                      <SelectItem key={mfr} value={mfr}>
                        {mfr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Rack */}
              <div>
                <Select value={rackFilter} onValueChange={setRackFilter}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="All Racks" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Racks</SelectItem>
                    {distinctRacks.map((r) => (
                      <SelectItem key={r} value={r}>
                        Rack: {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Stock Status */}
              <div>
                <Select value={stockFilter} onValueChange={(v) => setStockFilter(v as any)}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Stock Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Stock Levels</SelectItem>
                    <SelectItem value="in_stock">In Stock (&gt;0)</SelectItem>
                    <SelectItem value="low">Low Stock (≤10)</SelectItem>
                    <SelectItem value="out">Out of Stock (0)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Adjustment Status */}
              <div>
                <Select value={adjustmentFilter} onValueChange={(v) => setAdjustmentFilter(v as any)}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Adjustment Type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types (+ / −)</SelectItem>
                    <SelectItem value="adjusted">Adjusted Only</SelectItem>
                    <SelectItem value="excess">Excess (+) Only</SelectItem>
                    <SelectItem value="shortage">Shortage (−) Only</SelectItem>
                    <SelectItem value="unchanged">Unchanged Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          {/* 14-Column Inventory Worksheet Table */}
          <div className="border rounded-md bg-card overflow-hidden shadow-sm">
            <div className="overflow-x-auto max-h-[600px] relative">
              <Table>
                <TableHeader className="sticky top-0 bg-muted/80 backdrop-blur z-10 border-b">
                  <TableRow className="hover:bg-transparent text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <TableHead className="w-[36px] text-center px-1">
                      <Checkbox
                        checked={allFilteredAdjustedSelected}
                        onCheckedChange={handleToggleSelectAll}
                        title="Select/Deselect all adjusted rows"
                      />
                    </TableHead>
                    <TableHead className="w-[42px] text-center">#</TableHead>
                    <TableHead className="min-w-[180px]">Medicine Name</TableHead>
                    <TableHead className="min-w-[110px]">Manufacturer</TableHead>
                    <TableHead className="w-[75px]">Pack</TableHead>
                    <TableHead className="w-[85px]">Batch</TableHead>
                    <TableHead className="w-[75px]">Expiry</TableHead>
                    <TableHead className="w-[70px] text-right">MRP</TableHead>
                    <TableHead className="w-[80px] text-right bg-muted/40 font-bold">System Stock</TableHead>
                    <TableHead className="w-[100px] text-center">Physical Count</TableHead>
                    <TableHead className="w-[120px] text-center">Adjustment (+ / −)</TableHead>
                    <TableHead className="w-[110px] text-center">Excess / Shortage</TableHead>
                    <TableHead className="w-[85px] text-right font-bold">New Stock</TableHead>
                    <TableHead className="min-w-[150px]">Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedMeds.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={14} className="h-40 text-center text-muted-foreground">
                        <AlertCircle className="h-8 w-8 mx-auto mb-2 text-muted-foreground/60" />
                        No medicines match the selected filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedMeds.map((med, index) => {
                      const sNo = (currentPage - 1) * pageSize + index + 1;
                      const currentStock = Number(med.stock) || 0;
                      const rowAdj = adjustmentsMap[med.id];
                      const hasAdj = Boolean(rowAdj && rowAdj.adjustmentQty > 0);
                      const isExcess = rowAdj?.adjustmentType === "excess";
                      const qty = rowAdj?.adjustmentQty || 0;

                      let newStock = currentStock;
                      if (hasAdj) {
                        newStock = isExcess ? currentStock + qty : Math.max(0, currentStock - qty);
                      }

                      return (
                        <TableRow
                          key={med.id}
                          className={cn(
                            "text-xs transition-colors hover:bg-muted/30",
                            hasAdj && isExcess && "bg-emerald-500/5 hover:bg-emerald-500/10",
                            hasAdj && !isExcess && "bg-rose-500/5 hover:bg-rose-500/10"
                          )}
                        >
                          {/* 1. Selection Checkbox */}
                          <TableCell className="text-center px-1">
                            <Checkbox
                              checked={Boolean(rowAdj?.selected)}
                              onCheckedChange={() => handleToggleRowSelection(med.id)}
                              disabled={!hasAdj}
                            />
                          </TableCell>

                          {/* 2. S.No */}
                          <TableCell className="text-center text-muted-foreground font-mono text-[11px]">
                            {sNo}
                          </TableCell>

                          {/* 3. Medicine Name */}
                          <TableCell className="font-medium text-foreground">
                            <div>{med.name}</div>
                            {med.rack && (
                              <div className="text-[10px] text-muted-foreground font-mono">
                                Loc: Rack {med.rack}
                              </div>
                            )}
                          </TableCell>

                          {/* 4. Manufacturer */}
                          <TableCell className="text-muted-foreground truncate max-w-[130px]">
                            {med.company || "—"}
                          </TableCell>

                          {/* 5. Pack */}
                          <TableCell className="text-muted-foreground font-mono text-[11px]">
                            {med.pack ?? "—"}
                          </TableCell>

                          {/* 6. Batch */}
                          <TableCell className="font-mono text-[11px] font-medium">
                            {med.batch || "—"}
                          </TableCell>

                          {/* 7. Expiry */}
                          <TableCell className="font-mono text-[11px]">
                            {med.expiry || "—"}
                          </TableCell>

                          {/* 8. MRP */}
                          <TableCell className="text-right font-mono tabular-nums">
                            ₹{Number(med.mrp || 0).toFixed(2)}
                          </TableCell>

                          {/* 9. Current System Stock */}
                          <TableCell className="text-right font-mono font-bold tabular-nums bg-muted/20">
                            {currentStock}
                          </TableCell>

                          {/* 10. Physical Count (Optional input) */}
                          <TableCell className="text-center p-1.5">
                            <Input
                              type="number"
                              min="0"
                              placeholder="Count"
                              value={rowAdj?.physicalCount !== undefined ? rowAdj.physicalCount : ""}
                              onChange={(e) => handlePhysicalCountChange(med, e.target.value)}
                              className="h-8 w-20 text-xs font-mono text-center mx-auto"
                            />
                          </TableCell>

                          {/* 11. Adjustment (+ / -) Controls */}
                          <TableCell className="text-center p-1.5">
                            <div className="flex items-center justify-center gap-1">
                              {/* + Excess Button */}
                              <button
                                type="button"
                                onClick={() => handleToggleAdjustmentType(med, "excess")}
                                className={cn(
                                  "h-7 w-7 rounded flex items-center justify-center border font-bold text-xs transition-colors",
                                  hasAdj && isExcess
                                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                                    : "bg-background text-muted-foreground hover:bg-emerald-50 hover:text-emerald-700 border-input"
                                )}
                                title="Excess (Increase stock)"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>

                              {/* - Shortage Button */}
                              <button
                                type="button"
                                onClick={() => handleToggleAdjustmentType(med, "shortage")}
                                className={cn(
                                  "h-7 w-7 rounded flex items-center justify-center border font-bold text-xs transition-colors",
                                  hasAdj && !isExcess
                                    ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                                    : "bg-background text-muted-foreground hover:bg-rose-50 hover:text-rose-700 border-input"
                                )}
                                title="Shortage (Decrease stock)"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>

                              {/* Qty Input */}
                              <Input
                                type="number"
                                min="0"
                                placeholder="0"
                                value={hasAdj ? qty : ""}
                                onChange={(e) => handleAdjustmentQtyChange(med, e.target.value)}
                                className={cn(
                                  "h-7 w-14 text-xs font-mono text-center p-0",
                                  hasAdj && isExcess && "border-emerald-500 font-bold text-emerald-700",
                                  hasAdj && !isExcess && "border-rose-500 font-bold text-rose-700"
                                )}
                              />
                            </div>
                          </TableCell>

                          {/* 12. Shortage / Excess Badge */}
                          <TableCell className="text-center">
                            {hasAdj ? (
                              isExcess ? (
                                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 font-mono text-[11px] gap-1 px-1.5">
                                  +{qty} Excess
                                </Badge>
                              ) : (
                                <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border border-rose-300 font-mono text-[11px] gap-1 px-1.5">
                                  −{qty} Shortage
                                </Badge>
                              )
                            ) : (
                              <span className="text-muted-foreground/40 font-mono">—</span>
                            )}
                          </TableCell>

                          {/* 13. Resulting New Stock */}
                          <TableCell
                            className={cn(
                              "text-right font-mono tabular-nums font-bold text-[13px]",
                              hasAdj && isExcess && "text-emerald-700",
                              hasAdj && !isExcess && "text-rose-700",
                              !hasAdj && "text-muted-foreground"
                            )}
                          >
                            {newStock}
                          </TableCell>

                          {/* 14. Reason Input */}
                          <TableCell className="p-1.5">
                            <Input
                              placeholder="Reason for adjustment"
                              value={rowAdj?.reason || ""}
                              onChange={(e) => handleReasonChange(med.id, e.target.value)}
                              disabled={!hasAdj}
                              className="h-8 text-xs placeholder:text-muted-foreground/50"
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination Toolbar */}
            <div className="flex items-center justify-between p-3 border-t bg-muted/20 flex-wrap gap-2 text-xs text-muted-foreground">
              <div>
                Showing {paginatedMeds.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} to{" "}
                {Math.min(currentPage * pageSize, filteredMeds.length)} of {filteredMeds.length} items
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span>Rows:</span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={(val) => setPageSize(Number(val))}
                  >
                    <SelectTrigger className="h-7 w-16 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1}
                  >
                    Prev
                  </Button>
                  <span className="px-2 text-xs font-medium">
                    {currentPage} / {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Bottom Action Bar */}
          <div className="fixed bottom-0 left-0 right-0 z-30 bg-background/95 backdrop-blur border-t p-3.5 shadow-lg">
            <div className="max-w-7xl mx-auto flex items-center justify-between flex-wrap gap-4 px-4">
              <div className="flex items-center gap-4 text-xs">
                <div className="font-semibold text-foreground flex items-center gap-1.5">
                  <PackageCheck className="h-4 w-4 text-primary" />
                  <span>Selected: <strong>{summary.totalRows}</strong> adjustments</span>
                </div>
                <div className="h-4 w-px bg-border hidden sm:block" />
                <div className="text-emerald-700 font-medium">
                  Excess: +<strong>{summary.excessUnits}</strong> units
                </div>
                <div className="text-rose-700 font-medium">
                  Shortage: −<strong>{summary.shortageUnits}</strong> units
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSaveDraft}
                  className="text-xs gap-1.5 h-9"
                >
                  <Save className="h-3.5 w-3.5" /> Save Draft
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (summary.totalRows === 0) {
                      toast.error("Enter at least one adjustment and ensure the row checkbox is selected.");
                      return;
                    }
                    setOpenSubmitDialog(true);
                  }}
                  disabled={summary.totalRows === 0}
                  className="text-xs gap-1.5 h-9 bg-primary text-primary-foreground font-semibold px-4"
                >
                  <Send className="h-3.5 w-3.5" /> Submit for Approval ({summary.totalRows})
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 2: APPROVAL QUEUE
           ═══════════════════════════════════════════════════════════════════════ */}
        <TabsContent value="approvals" className="space-y-4 m-0">
          <Card className="p-3.5 bg-card/60 border flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <div className="relative w-full sm:w-80">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search Pending Adjustments..."
                  value={approvalSearchQuery}
                  onChange={(e) => setApprovalSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await actions.syncStockAdjustments(tenantId);
                  toast.success("Approval Queue refreshed from Supabase.");
                }}
                className="h-9 text-xs gap-1.5"
                title="Refresh from Supabase"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </Button>
            </div>

            {isAdmin && selectedPendingIds.length > 0 && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={handleBulkApprove}
                  disabled={isApproving}
                  className="text-xs gap-1.5 h-8 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Bulk Approve ({selectedPendingIds.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBulkReject}
                  disabled={isRejecting}
                  className="text-xs gap-1.5 h-8 text-rose-600 border-rose-200 hover:bg-rose-50"
                >
                  <XCircle className="h-3.5 w-3.5" /> Bulk Reject ({selectedPendingIds.length})
                </Button>
              </div>
            )}
          </Card>

          <div className="border rounded-md bg-card overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-muted/80 text-[11px] font-semibold text-muted-foreground uppercase">
                <TableRow>
                  {isAdmin && (
                    <TableHead className="w-[36px] text-center px-1">
                      <Checkbox
                        checked={
                          pendingAdjustments.length > 0 &&
                          selectedPendingIds.length === pendingAdjustments.length
                        }
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedPendingIds(pendingAdjustments.map((a) => a.id));
                          } else {
                            setSelectedPendingIds([]);
                          }
                        }}
                      />
                    </TableHead>
                  )}
                  <TableHead className="w-[110px]">Adjustment #</TableHead>
                  <TableHead className="w-[120px]">Requested</TableHead>
                  <TableHead>Medicine & Batch</TableHead>
                  <TableHead className="w-[140px] text-center">System vs Live</TableHead>
                  <TableHead className="w-[110px] text-center">Adjustment</TableHead>
                  <TableHead className="w-[85px] text-right">Resulting</TableHead>
                  <TableHead className="min-w-[140px]">Reason</TableHead>
                  <TableHead className="w-[140px] text-center">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingAdjustments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isAdmin ? 9 : 8} className="h-32 text-center text-muted-foreground">
                      <CheckCircle2 className="h-7 w-7 text-emerald-500 mx-auto mb-1.5 opacity-80" />
                      No pending stock adjustments requiring approval.
                    </TableCell>
                  </TableRow>
                ) : (
                  pendingAdjustments.map((adj) => {
                    const liveMed = medicines.find((m) => m.id === adj.medicineId);
                    const liveStock = liveMed ? Number(liveMed.stock) || 0 : adj.previousStock;
                    const isStale = liveStock !== adj.previousStock;
                    const isExcess = adj.adjustmentType === "excess";
                    const isSelected = selectedPendingIds.includes(adj.id);
                    const resultingStock = liveStock + adj.adjustmentQty;

                    return (
                      <TableRow key={adj.id} className="text-xs hover:bg-muted/30">
                        {isAdmin && (
                          <TableCell className="text-center px-1">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedPendingIds((prev) => [...prev, adj.id]);
                                } else {
                                  setSelectedPendingIds((prev) => prev.filter((id) => id !== adj.id));
                                }
                              }}
                            />
                          </TableCell>
                        )}
                        <TableCell className="font-mono text-[11px] font-medium text-foreground">
                          {adj.adjustmentNo}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-[11px]">
                          <div>{new Date(adj.requestedAt).toLocaleDateString("en-IN")}</div>
                          <div className="text-[10px] text-muted-foreground/80">{adj.requestedByName}</div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">{adj.medicineName}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            Batch: {adj.batch} {adj.expiry ? `· Exp: ${adj.expiry}` : ""}
                          </div>
                        </TableCell>
                        <TableCell className="text-center font-mono">
                          <div className="tabular-nums">
                            Was: {adj.previousStock} → Live: <strong>{liveStock}</strong>
                          </div>
                          {isStale && (
                            <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-700 border-amber-300 mt-0.5">
                              ⚠️ Stale: Stock Changed
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {isExcess ? (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 font-mono text-[11px]">
                              +{adj.adjustmentQty} Excess
                            </Badge>
                          ) : (
                            <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border border-rose-300 font-mono text-[11px]">
                              {adj.adjustmentQty} Shortage
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono font-bold tabular-nums">
                          {resultingStock}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-[11px] max-w-[200px] truncate" title={adj.reason}>
                          {adj.reason}
                        </TableCell>
                        <TableCell className="text-center">
                          {isAdmin ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleApproveSingle(adj)}
                                disabled={isApproving}
                                className="h-7 text-xs px-2 text-emerald-700 border-emerald-200 hover:bg-emerald-50 hover:text-emerald-800"
                                title="Approve and apply to live stock"
                              >
                                <Check className="h-3 w-3 mr-1" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setRejectingAdj(adj);
                                  setRejectionReason("");
                                }}
                                disabled={isRejecting}
                                className="h-7 text-xs px-2 text-rose-700 border-rose-200 hover:bg-rose-50 hover:text-rose-800"
                                title="Reject adjustment"
                              >
                                <XCircle className="h-3 w-3 mr-1" /> Reject
                              </Button>
                            </div>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-amber-600 bg-amber-50 border-amber-200">
                              Pending Admin Review
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* ── Confirmation Modal: Submit for Approval ─────────────────────────── */}
      <Dialog open={openSubmitDialog} onOpenChange={setOpenSubmitDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-primary" /> Confirm Stock Adjustment Submission
            </DialogTitle>
            <DialogDescription>
              Review the adjustments before submitting. Records will be placed in Pending status and require Shop Admin approval before inventory stock is changed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Quick KPI stats */}
            <div className="grid grid-cols-3 gap-3 p-3 bg-muted/40 rounded-lg text-center text-xs">
              <div>
                <div className="text-muted-foreground">Adjustments</div>
                <div className="text-lg font-bold mt-0.5">{summary.totalRows}</div>
              </div>
              <div>
                <div className="text-emerald-700">Total Excess</div>
                <div className="text-lg font-bold text-emerald-600 mt-0.5">+{summary.excessUnits}</div>
              </div>
              <div>
                <div className="text-rose-700">Total Shortage</div>
                <div className="text-lg font-bold text-rose-600 mt-0.5">−{summary.shortageUnits}</div>
              </div>
            </div>

            {/* Default Reason Option */}
            <div className="space-y-1.5">
              <Label className="text-xs">Default Reason (applied to blank rows):</Label>
              <Select value={defaultReason} onValueChange={setDefaultReason}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUICK_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* List preview of items to submit */}
            <div className="max-h-60 overflow-y-auto border rounded divide-y text-xs">
              {selectedAdjustments.map(({ med, adj }) => {
                const prevStock = Number(med.stock) || 0;
                const isExcess = adj.adjustmentType === "excess";
                const resulting = isExcess ? prevStock + adj.adjustmentQty : Math.max(0, prevStock - adj.adjustmentQty);

                return (
                  <div key={med.id} className="p-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-foreground">{med.name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">
                        Batch: {med.batch || "—"} · Stock: {prevStock} → <strong>{resulting}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {isExcess ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 font-mono text-[10px]">
                          +{adj.adjustmentQty} Excess
                        </Badge>
                      ) : (
                        <Badge className="bg-rose-100 text-rose-800 border-rose-300 font-mono text-[10px]">
                          −{adj.adjustmentQty} Shortage
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenSubmitDialog(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmSubmit}
              disabled={isSubmitting}
              className="gap-1.5 bg-primary text-primary-foreground"
            >
              <Send className="h-3.5 w-3.5" />
              {isSubmitting ? "Submitting..." : `Confirm & Submit (${summary.totalRows})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Stale Stock Review Modal ─────────────────────────────────────────── */}
      <Dialog open={Boolean(staleApprovalAdj)} onOpenChange={(open) => !open && setStaleApprovalAdj(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-5 w-5" /> Stock Changed Since Submission
            </DialogTitle>
            <DialogDescription>
              The system inventory stock for this medicine changed after this request was submitted. Please review before applying.
            </DialogDescription>
          </DialogHeader>

          {staleApprovalAdj && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900 space-y-1">
                <div><strong>Medicine:</strong> {staleApprovalAdj.adj.medicineName} ({staleApprovalAdj.adj.batch})</div>
                <div><strong>Submission Stock:</strong> {staleApprovalAdj.adj.previousStock} units</div>
                <div><strong>Current Live Stock:</strong> <span className="font-bold underline">{staleApprovalAdj.liveStock}</span> units</div>
                <div><strong>Adjustment:</strong> {staleApprovalAdj.adj.adjustmentType === "excess" ? `+${staleApprovalAdj.adj.adjustmentQty}` : `−${staleApprovalAdj.adj.adjustmentQty}`} units</div>
                <div className="pt-1 text-[13px] font-bold">
                  New Resulting Stock will be: {staleApprovalAdj.liveStock + staleApprovalAdj.adj.adjustmentQty} units
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStaleApprovalAdj(null)}
              disabled={isApproving}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmStaleApproval}
              disabled={isApproving}
              className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
            >
              <Check className="h-3.5 w-3.5" />
              {isApproving ? "Applying..." : "Confirm & Update Live Stock"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Rejection Reason Modal ──────────────────────────────────────────── */}
      <Dialog open={Boolean(rejectingAdj)} onOpenChange={(open) => !open && setRejectingAdj(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <XCircle className="h-5 w-5" /> Reject Stock Adjustment
            </DialogTitle>
            <DialogDescription>
              Provide a reason for rejecting adjustment {rejectingAdj?.adjustmentNo} for {rejectingAdj?.medicineName}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <Label className="text-xs">Rejection Reason</Label>
            <Input
              placeholder="e.g., Physical count re-verified; discrepancy resolved"
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="text-xs"
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRejectingAdj(null)}
              disabled={isRejecting}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleRejectSingle}
              disabled={isRejecting}
            >
              {isRejecting ? "Rejecting..." : "Confirm Rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}