import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Boxes, Layers, Plus, Pencil, Trash2, ArrowUpDown, Check, ShieldAlert,
  Search, Filter, MoveRight, History, PackageCheck, AlertCircle, Info, Lock,
  ChevronRight, RefreshCw, BarChart2, CheckCircle2, XCircle, LayoutGrid, Tag
} from "lucide-react";
import { actions, useStore } from "@/lib/store";
import { MedicineTypesTab } from "@/components/storage/MedicineTypesTab";
import { normalizeMedicineTypeName } from "@/lib/medicine-types-service";
import { useTenant } from "@/lib/tenant";
import type { Medicine } from "@/data/medicines";
import {
  type StorageRule,
  type StorageMovement,
  type StorageMode,
  type CapacityMode,
  type BrandedGenericFilter,
  type ReservedPlacement,
  type RackLayout,
  type BoxPosition,
  calculateStorageOverview,
  formatRackCodeFromRule,
  formatBoxCodeFromRule,
  formatStorageLocation,
  sb_fetchStorageMovements,
} from "@/lib/storage-service";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/rack-management")({
  head: () => ({ meta: [{ title: "Rack Management & Smart Storage · RSP MediBill" }] }),
  component: RackManagementPage,
});

export default function RackManagementPage() {
  const tenant = useTenant();
  const currentTenantId = tenant.id || "T001";

  const medicines = useStore((s) => s.medicines);
  const rules = useStore((s) => s.storageRules || []);
  const tenantMedicineTypes = useStore((s) => s.tenantMedicineTypes || []);

  const [activeTab, setActiveTab] = useState<"overview" | "rules" | "racks" | "types" | "history">("overview");
  const [movements, setMovements] = useState<StorageMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);

  // Filters for Overview & Racks
  const [searchQuery, setSearchQuery] = useState("");
  const [assigningAll, setAssigningAll] = useState(false);

  const handleReorganizeAtoZ = async () => {
    setAssigningAll(true);
    try {
      const { count, error } = await actions.reorganizeStorageAtoZ();
      if (error) toast.error(`Failed to reorganize: ${error}`);
      else toast.success(`Arranged ${count} medicines in A-Z order (19 per rack, leaving 2 empty boxes/rack)!`);
    } finally {
      setAssigningAll(false);
    }
  };

  const handleAutoAssignAll = async () => {
    // direct execution without blocking native alert dialog
    setAssigningAll(true);
    try {
      const { count, error } = await actions.autoAssignAllUnassignedMedicines();
      if (error) {
        toast.error(`Auto-assignment error: ${error}`);
      } else {
        toast.success(`Successfully assigned Rack & Box locations to ${count} medicines!`);
      }
    } finally {
      setAssigningAll(false);
    }
  };
  const [selectedTypeFilter, setSelectedTypeFilter] = useState("ALL");
  const [selectedStorageModeFilter, setSelectedStorageModeFilter] = useState("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");

  // Add / Edit Rule Dialog State
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<StorageRule | null>(null);
  const [reservedBoxInput, setReservedBoxInput] = useState<string>("21, 23, 24");
  const [ruleForm, setRuleForm] = useState<Partial<StorageRule>>({
    name: "",
    description: "",
    priority: 1,
    status: "active",
    storage_mode: "rack_box",
    medicine_types: ["Tablet", "Tablets"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "R",
    starting_rack_number: 1,
    rack_count: 5,
    allow_additional_racks: true,
    rack_pad: 2,
    box_prefix: "B",
    starting_box_number: 1,
    box_pad: 3,
    usable_boxes_per_rack: 20,
    total_boxes: 50,
    box_numbering_strategy: "per_rack",
    capacity_mode: "items_count",
    capacity_limit: 6,
    reserved_positions_enabled: true,
    reserved_positions_per_rack: 1,
    reserved_placement: "end",
    reserved_box_numbers: [21],
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  });

  // Box Content Inspector Dialog
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectingBox, setInspectingBox] = useState<{
    rackCode: string;
    boxCode?: string;
    medicines: Medicine[];
    isReserved?: boolean;
    ruleName?: string;
  } | null>(null);

  // Move Stock Dialog
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [movingMedicine, setMovingMedicine] = useState<Medicine | null>(null);
  const [targetRack, setTargetRack] = useState("");
  const [targetBox, setTargetBox] = useState("");
  const [moveQuantity, setMoveQuantity] = useState(1);
  const [moveReason, setMoveReason] = useState("Stock reorganization");

  // Selected Rack for visual preview
  const [selectedRackCode, setSelectedRackCode] = useState<string>("");

  useEffect(() => {
    actions.syncMedicines(currentTenantId);
    actions.syncStorageRules(currentTenantId);
    actions.syncTenantMedicineTypes(currentTenantId);
    loadMovementHistory();
  }, [currentTenantId]);

  const loadMovementHistory = async () => {
    setLoadingMovements(true);
    try {
      const list = await sb_fetchStorageMovements(currentTenantId);
      setMovements(list);
    } finally {
      setLoadingMovements(false);
    }
  };

  // Distinct database attributes & centralized active tenant medicine types for rule selector
  const distinctTypes = useMemo(() => {
    const map = new Map<string, string>();
    tenantMedicineTypes.forEach((t) => {
      if (t.is_active && t.name.trim()) {
        map.set(normalizeMedicineTypeName(t.name), t.name.trim());
      }
    });
    medicines.forEach((m) => {
      const t = (m.type || "").trim();
      if (t && !map.has(normalizeMedicineTypeName(t))) {
        map.set(normalizeMedicineTypeName(t), t);
      }
    });
    (ruleForm.medicine_types || []).forEach((t) => {
      const clean = (t || "").trim();
      if (clean && clean !== "ALL" && !map.has(normalizeMedicineTypeName(clean))) {
        map.set(normalizeMedicineTypeName(clean), clean);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [tenantMedicineTypes, medicines, ruleForm.medicine_types]);

  const distinctCompanies = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      if (m.company && m.company.trim()) set.add(m.company.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  const distinctCategories = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      const cat = (m.category || m.generic || "").trim();
      if (cat) set.add(cat);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [medicines]);

  // Storage Overview calculations
  const { stats, rackLayouts } = useMemo(() => {
    return calculateStorageOverview(rules, medicines);
  }, [rules, medicines]);

  // Set default selected rack when layouts change
  useEffect(() => {
    if (rackLayouts.length > 0 && !selectedRackCode) {
      setSelectedRackCode(rackLayouts[0].rackCode);
    }
  }, [rackLayouts, selectedRackCode]);

  // Current visual rack layout
  const currentRackLayout = useMemo(() => {
    return rackLayouts.find((r) => r.rackCode === selectedRackCode) || rackLayouts[0];
  }, [rackLayouts, selectedRackCode]);

  // Filtered Racks List
  const filteredRackLayouts = useMemo(() => {
    return rackLayouts.filter((r) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const match = r.rackCode.toLowerCase().includes(q) || (r.ruleName || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      if (selectedStorageModeFilter !== "ALL") {
        const normMode = (r.storageMode === "box_wise" || r.storageMode === "rack_box") ? "rack_box" : r.storageMode;
        if (normMode !== selectedStorageModeFilter) return false;
      }
      if (selectedStatusFilter === "occupied" && r.occupiedCount === 0) return false;
      if (selectedStatusFilter === "available" && r.availableCount === 0) return false;
      return true;
    });
  }, [rackLayouts, searchQuery, selectedStorageModeFilter, selectedStatusFilter]);

  // Open Add Rule
  const handleOpenAddRule = () => {
    setEditingRule(null);
    setRuleForm({
      name: `Rule ${rules.length + 1}`,
      description: "",
      priority: rules.length + 1,
      status: "active",
      storage_mode: "rack_box",
      medicine_types: ["Tablet"],
      companies: ["ALL"],
      manufacturers: ["ALL"],
      categories: ["ALL"],
      classification: "all",
      rack_prefix: "R",
      starting_rack_number: 1,
      rack_count: 5,
      allow_additional_racks: true,
      rack_pad: 2,
      box_prefix: "B",
      starting_box_number: 1,
      box_pad: 3,
      usable_boxes_per_rack: 20,
      total_boxes: 50,
      ending_box_number: 50,
      box_numbering_strategy: "per_rack",
      capacity_mode: "items_count",
      capacity_limit: 6,
      reserved_positions_enabled: true,
      reserved_positions_per_rack: 1,
      reserved_placement: "end",
      reserved_box_numbers: [21],
      auto_assignment_enabled: true,
      manual_override_enabled: true,
    });
    setReservedBoxInput("21");
    setRuleModalOpen(true);
  };

  // Open Edit Rule
  const handleOpenEditRule = (rule: StorageRule) => {
    const mode = rule.storage_mode === "box_wise" ? "rack_box" : rule.storage_mode;
    const startBox = rule.starting_box_number || 1;
    const totalBox = rule.total_boxes || rule.usable_boxes_per_rack || 50;
    const endBox = rule.ending_box_number || (startBox + totalBox - 1);
    setEditingRule(rule);
    setRuleForm({
      ...rule,
      storage_mode: mode,
      starting_box_number: startBox,
      total_boxes: totalBox,
      ending_box_number: endBox,
      box_numbering_strategy: rule.box_numbering_strategy || "per_rack",
      capacity_limit: rule.capacity_limit || 6,
    });
    setReservedBoxInput((rule.reserved_box_numbers || []).join(", "));
    setRuleModalOpen(true);
  };

  // Save Rule
  const handleSaveRule = async () => {
    if (!ruleForm.name?.trim()) {
      return toast.error("Please provide a descriptive rule name.");
    }

    const mode = ruleForm.storage_mode || "rack_box";

    if ((mode === "rack_box" || mode === "rack_only") && (ruleForm.rack_count || 0) <= 0) {
      return toast.error("Number of racks must be greater than zero.");
    }
    if (mode === "rack_box" && (ruleForm.usable_boxes_per_rack || 0) <= 0) {
      return toast.error("Usable boxes per rack must be greater than zero in Rack + Box mode.");
    }
    if (mode === "box_only" && (ruleForm.total_boxes || ruleForm.usable_boxes_per_rack || 0) <= 0) {
      return toast.error("Total boxes must be greater than zero in Box Only mode.");
    }

    // Parse comma-separated reserved box numbers e.g. "21, 23, 24"
    const parsedReserved = (reservedBoxInput || "")
      .split(",")
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n) && n > 0);

    const ruleToSave: StorageRule = {
      id: editingRule ? editingRule.id : "RULE-" + Date.now().toString(36),
      tenant_id: currentTenantId,
      name: ruleForm.name.trim(),
      description: ruleForm.description?.trim() || "",
      priority: Number(ruleForm.priority) || 1,
      status: ruleForm.status || "active",
      storage_mode: mode,
      medicine_types: ruleForm.medicine_types && ruleForm.medicine_types.length > 0 ? ruleForm.medicine_types : ["ALL"],
      companies: ruleForm.companies && ruleForm.companies.length > 0 ? ruleForm.companies : ["ALL"],
      manufacturers: ruleForm.manufacturers && ruleForm.manufacturers.length > 0 ? ruleForm.manufacturers : ["ALL"],
      categories: ruleForm.categories && ruleForm.categories.length > 0 ? ruleForm.categories : ["ALL"],
      classification: ruleForm.classification || "all",
      rack_prefix: ruleForm.rack_prefix?.trim() || "R",
      starting_rack_number: Number(ruleForm.starting_rack_number) || 1,
      rack_count: Number(ruleForm.rack_count) || 5,
      allow_additional_racks: Boolean(ruleForm.allow_additional_racks),
      rack_pad: Number(ruleForm.rack_pad) || 2,
      box_prefix: ruleForm.box_prefix !== undefined ? ruleForm.box_prefix.trim() : "B",
      starting_box_number: Number(ruleForm.starting_box_number) || 1,
      box_pad: Number(ruleForm.box_pad) || (ruleForm.box_prefix?.startsWith("Box") ? 1 : 3),
      usable_boxes_per_rack: Number(ruleForm.usable_boxes_per_rack) || (mode === "box_only" ? (Number(ruleForm.total_boxes) || 50) : 20),
      total_boxes: Number(ruleForm.total_boxes) || Number(ruleForm.usable_boxes_per_rack) || 50,
      ending_box_number: Number(ruleForm.ending_box_number) || ((Number(ruleForm.starting_box_number) || 1) + (Number(ruleForm.total_boxes) || Number(ruleForm.usable_boxes_per_rack) || 50) - 1),
      box_numbering_strategy: ruleForm.box_numbering_strategy || (mode === "box_only" ? "sequential" : "per_rack"),
      capacity_mode: ruleForm.capacity_mode || "items_count",
      capacity_limit: Number(ruleForm.capacity_limit) || 6,
      reserved_positions_enabled: Boolean(ruleForm.reserved_positions_enabled),
      reserved_positions_per_rack: Number(ruleForm.reserved_positions_per_rack) || (parsedReserved.length > 0 ? parsedReserved.length : 0),
      reserved_placement: ruleForm.reserved_placement || "end",
      reserved_box_numbers: parsedReserved,
      auto_assignment_enabled: Boolean(ruleForm.auto_assignment_enabled),
      manual_override_enabled: Boolean(ruleForm.manual_override_enabled),
    };

    const { error } = await actions.saveStorageRule(ruleToSave);
    if (error) {
      toast.error(`Failed to save rule: ${error}`);
    } else {
      toast.success(editingRule ? "Storage rule updated successfully" : "New storage rule created successfully");
      setRuleModalOpen(false);
    }
  };

  // Delete Rule
  const handleDeleteRule = async (ruleId: string, ruleName: string) => {
    if (!confirm(`Are you sure you want to delete rule "${ruleName}"? Existing medicine assignments will remain intact.`)) return;
    const { error } = await actions.deleteStorageRule(ruleId);
    if (error) toast.error(`Failed to delete rule: ${error}`);
    else toast.success("Storage rule deleted");
  };

  // Toggle Rule Status
  const handleToggleRuleStatus = async (rule: StorageRule) => {
    const updated: StorageRule = {
      ...rule,
      status: rule.status === "active" ? "inactive" : "active",
    };
    await actions.saveStorageRule(updated);
    toast.success(`Rule "${rule.name}" marked as ${updated.status}`);
  };

  // Move Rule Priority Up / Down
  const handleMovePriority = async (rule: StorageRule, direction: "up" | "down") => {
    const sorted = [...rules].sort((a, b) => a.priority - b.priority);
    const idx = sorted.findIndex((r) => r.id === rule.id);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;

    const currentRule = sorted[idx];
    const otherRule = sorted[targetIdx];

    const tempPriority = currentRule.priority;
    currentRule.priority = otherRule.priority;
    otherRule.priority = tempPriority;

    await actions.saveStorageRule(currentRule);
    await actions.saveStorageRule(otherRule);
    toast.success("Rule priority reordered");
  };

  // Open Move Stock Modal
  const handleOpenMoveModal = (med: Medicine) => {
    setMovingMedicine(med);
    setTargetRack(med.rack || (rackLayouts[0]?.rackCode || "R01"));
    setTargetBox(med.box_no || "B001");
    setMoveQuantity(Number(med.stock) || 1);
    setMoveReason("Reorganized for quick dispensary access");
    setMoveModalOpen(true);
  };

  // Execute Stock Movement
  const handleExecuteMove = async () => {
    if (!movingMedicine) return;
    if (!targetRack.trim()) return toast.error("Target Rack is required.");

    const { error } = await actions.moveMedicineLocation(
      movingMedicine.id,
      targetRack.trim().toUpperCase(),
      targetBox.trim().toUpperCase(),
      {
        quantity: moveQuantity,
        movedBy: tenant.name || "Pharmacist",
        reason: moveReason,
      }
    );

    if (error) {
      toast.error(`Failed to move stock: ${error}`);
    } else {
      toast.success(`Moved ${movingMedicine.name} to Rack ${targetRack}${targetBox ? `, Box ${targetBox}` : ""}`);
      setMoveModalOpen(false);
      setInspectorOpen(false);
      loadMovementHistory();
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Boxes className="h-7 w-7 text-primary" /> Rack Management & Smart Storage
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure shop-specific racks, box-wise or rack-only modes, multi-type rules, and automatic dispensary numbering.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => { actions.syncMedicines(currentTenantId); actions.syncStorageRules(currentTenantId); loadMovementHistory(); }}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
          {stats.unassignedMedicinesCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleAutoAssignAll}
              disabled={assigningAll}
              className="bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200 shadow-xs"
            >
              <Boxes className={`h-4 w-4 mr-1.5 text-amber-600 ${assigningAll ? "animate-spin" : ""}`} />
              {assigningAll ? "Assigning..." : `Auto-Assign (${stats.unassignedMedicinesCount} Unassigned)`}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={handleReorganizeAtoZ}
            disabled={assigningAll}
            className="border-primary/40 text-primary hover:bg-primary/5 shadow-xs"
          >
            <ArrowUpDown className="h-4 w-4 mr-1.5" /> Arrange A → Z Order
          </Button>
          <Button size="sm" onClick={handleOpenAddRule} className="shadow-sm">
            <Plus className="h-4 w-4 mr-1.5" /> Add Rack Rule
          </Button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
        <TabsList className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 w-full md:w-auto h-auto p-1 bg-muted/60">
          <TabsTrigger value="overview" className="flex items-center gap-1.5 py-2">
            <BarChart2 className="h-4 w-4" /> Storage Overview
          </TabsTrigger>
          <TabsTrigger value="rules" className="flex items-center gap-1.5 py-2">
            <Layers className="h-4 w-4" /> Rack Rules ({rules.length})
          </TabsTrigger>
          <TabsTrigger value="racks" className="flex items-center gap-1.5 py-2">
            <LayoutGrid className="h-4 w-4" /> Physical Racks ({rackLayouts.length})
          </TabsTrigger>
          <TabsTrigger value="types" className="flex items-center gap-1.5 py-2">
            <Tag className="h-4 w-4" /> Target Types ({tenantMedicineTypes.filter((t) => t.is_active).length})
          </TabsTrigger>
          <TabsTrigger value="history" className="flex items-center gap-1.5 py-2">
            <History className="h-4 w-4" /> Movement History ({movements.length})
          </TabsTrigger>
        </TabsList>

        {/* ── 1. STORAGE OVERVIEW TAB ────────────────────────────────────────── */}
        <TabsContent value="overview" className="space-y-6 mt-4">
          {/* Top Metrics Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Card className="p-4 shadow-sm border-l-4 border-l-primary">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Racks</div>
              <div className="text-2xl font-bold mt-1 text-foreground tabular-nums">{stats.totalRacks}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{stats.totalActiveRules} active rules</div>
            </Card>
            <Card className="p-4 shadow-sm border-l-4 border-l-blue-500">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Usable Boxes</div>
              <div className="text-2xl font-bold mt-1 text-blue-600 tabular-nums">{stats.totalUsableBoxes}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{stats.totalReservedPositions} reserved pos</div>
            </Card>
            <Card className="p-4 shadow-sm border-l-4 border-l-emerald-500">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Available Boxes</div>
              <div className="text-2xl font-bold mt-1 text-emerald-600 tabular-nums">{stats.availableBoxes}</div>
              <div className="text-[11px] text-emerald-700 mt-0.5">Ready for assignment</div>
            </Card>
            <Card className="p-4 shadow-sm border-l-4 border-l-amber-500">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Occupied Boxes</div>
              <div className="text-2xl font-bold mt-1 text-amber-600 tabular-nums">{stats.occupiedBoxes}</div>
              <div className="text-[11px] text-amber-700 mt-0.5">{stats.fullBoxes} at max capacity</div>
            </Card>
            <Card className="p-4 shadow-sm border-l-4 border-l-indigo-500">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Assigned Stock</div>
              <div className="text-2xl font-bold mt-1 text-indigo-600 tabular-nums">{stats.assignedMedicinesCount}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center justify-between">
                <span>{stats.unassignedMedicinesCount} unassigned</span>
                {stats.unassignedMedicinesCount > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoAssignAll}
                    disabled={assigningAll}
                    className="text-primary hover:underline font-semibold text-[10px]"
                  >
                    Assign now →
                  </button>
                )}
              </div>
            </Card>
            <Card className="p-4 shadow-sm border-l-4 border-l-purple-500">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Storage Util.</div>
              <div className="text-2xl font-bold mt-1 text-purple-600 tabular-nums">{stats.storageUtilizationPercent}%</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">Capacity utilized</div>
            </Card>
          </div>

          {/* Live Visual Rack Layout Preview */}
          <Card className="shadow-sm">
            <CardHeader className="pb-3 flex flex-col md:flex-row md:items-center justify-between gap-2 border-b">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <LayoutGrid className="h-5 w-5 text-primary" /> Visual Rack & Box Grid
                </CardTitle>
                <CardDescription>
                  Select a rack to inspect individual boxes, capacity occupancy, and reserved empty positions.
                </CardDescription>
              </div>

              {/* Rack Selector Badges */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
                {rackLayouts.map((r) => (
                  <Button
                    key={r.rackCode}
                    size="sm"
                    variant={r.rackCode === selectedRackCode ? "default" : "outline"}
                    className="h-8 px-3 text-xs font-semibold"
                    onClick={() => setSelectedRackCode(r.rackCode)}
                  >
                    {r.rackCode}
                    <Badge variant="secondary" className="ml-1.5 text-[10px] px-1 py-0 h-4">
                      {r.storageMode === "rack_only" ? "Shelf" : `${r.occupiedCount}/${r.usableBoxesCount}`}
                    </Badge>
                  </Button>
                ))}
              </div>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              {currentRackLayout ? (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-muted/40 p-3 rounded-lg text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-sm text-foreground">{currentRackLayout.rackCode}</span>
                      <Badge variant="outline" className="font-semibold">
                        {currentRackLayout.storageMode === "box_wise" ? "Box-wise Storage" : "Rack-only Shelf"}
                      </Badge>
                      {currentRackLayout.ruleName && (
                        <span className="text-muted-foreground">Rule: <strong className="text-foreground">{currentRackLayout.ruleName}</strong></span>
                      )}
                    </div>
                    {/* Legend */}
                    <div className="flex items-center gap-3 flex-wrap text-[11px]">
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500 inline-block"></span> Available</span>
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-blue-500 inline-block"></span> Occupied</span>
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500 inline-block"></span> Full</span>
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300 dark:bg-slate-700 inline-block"></span> Reserved Position</span>
                    </div>
                  </div>

                  {currentRackLayout.storageMode === "rack_only" ? (
                    // Rack-only Shelf view
                    <div className="border border-dashed border-border rounded-xl p-6 text-center space-y-3 bg-muted/20">
                      <div className="h-12 w-12 rounded-full bg-primary/10 text-primary mx-auto grid place-items-center">
                        <Boxes className="h-6 w-6" />
                      </div>
                      <div>
                        <h3 className="font-bold text-base text-foreground">Rack-only Shelf ({currentRackLayout.rackCode})</h3>
                        <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                          This rack stores items directly on the shelf without sub-boxes. Currently holding {currentRackLayout.medicines.length} assigned medicine products.
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setInspectingBox({
                            rackCode: currentRackLayout.rackCode,
                            medicines: currentRackLayout.medicines,
                            ruleName: currentRackLayout.ruleName,
                          });
                          setInspectorOpen(true);
                        }}
                      >
                        Inspect All Shelf Items ({currentRackLayout.medicines.length})
                      </Button>
                    </div>
                  ) : (
                    // Box-wise Grid view
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 gap-2.5">
                      {currentRackLayout.boxes.map((box) => {
                        let bgStyle = "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-950 dark:bg-emerald-950/20 dark:border-emerald-800 dark:text-emerald-300";
                        if (box.isReserved) {
                          bgStyle = "bg-slate-100 border-slate-300 text-slate-500 dark:bg-slate-800/40 dark:border-slate-700 dark:text-slate-400 cursor-not-allowed";
                        } else if (box.status === "full") {
                          bgStyle = "bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950 dark:bg-amber-950/20 dark:border-amber-800 dark:text-amber-300";
                        } else if (box.status === "occupied") {
                          bgStyle = "bg-blue-50 hover:bg-blue-100 border-blue-300 text-blue-950 dark:bg-blue-950/20 dark:border-blue-800 dark:text-blue-300";
                        }

                        return (
                          <div
                            key={box.positionNumber}
                            onClick={() => {
                              setInspectingBox({
                                rackCode: currentRackLayout.rackCode,
                                boxCode: box.boxCode,
                                medicines: box.medicines,
                                isReserved: box.isReserved,
                                ruleName: currentRackLayout.ruleName,
                              });
                              setInspectorOpen(true);
                            }}
                            className={`p-3 rounded-lg border text-center transition-all cursor-pointer flex flex-col justify-between h-24 select-none shadow-xs ${bgStyle}`}
                          >
                            <div className="flex items-center justify-between text-[11px] font-semibold opacity-75">
                              <span>Pos {box.positionNumber}</span>
                              {box.isReserved && <Lock className="h-3 w-3" />}
                            </div>

                            <div className="font-bold text-sm tracking-tight">
                              {box.isReserved ? "Reserved" : box.boxCode}
                            </div>

                            <div className="text-[11px] font-medium truncate">
                              {box.isReserved ? (
                                <span className="italic">Empty pos</span>
                              ) : box.distinctItemsCount > 0 ? (
                                <span>{box.distinctItemsCount} item{box.distinctItemsCount > 1 ? "s" : ""}</span>
                              ) : (
                                <span className="opacity-75">Empty</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="py-8 text-center text-muted-foreground text-sm">No rack layout available. Create a rack rule first.</div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── 2. RACK RULES TAB ─────────────────────────────────────────────── */}
        <TabsContent value="rules" className="space-y-4 mt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-foreground">Storage Rules Configuration</h2>
              <p className="text-xs text-muted-foreground">
                Rules are evaluated from highest priority (1) downwards. Tablets, Syrups, Capsules and other types can each have distinct storage configurations.
              </p>
            </div>
            <Button size="sm" onClick={handleOpenAddRule}>
              <Plus className="h-4 w-4 mr-1.5" /> Add Rule
            </Button>
          </div>

          <div className="space-y-3">
            {rules.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground text-sm">
                No storage rules configured yet. Click "Add Rule" to set up your first rule.
              </Card>
            ) : (
              rules.map((r, idx) => (
                <Card key={r.id} className="p-4 shadow-sm hover:border-primary/40 transition-all">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Left: Info */}
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="secondary" className="font-mono text-xs font-bold">
                          Priority {r.priority || idx + 1}
                        </Badge>
                        <h3 className="font-bold text-base text-foreground">{r.name}</h3>
                        <Badge variant={r.status === "active" ? "default" : "outline"} className={r.status === "active" ? "bg-emerald-600 hover:bg-emerald-600" : ""}>
                          {r.status === "active" ? "Active" : "Inactive"}
                        </Badge>
                        <Badge variant="outline" className="border-blue-300 text-blue-700 dark:text-blue-300">
                          {r.storage_mode === "rack_only" ? "Rack Only" : r.storage_mode === "box_only" ? "Box Only" : "Rack + Box"}
                        </Badge>
                      </div>

                      {r.description && <p className="text-xs text-muted-foreground">{r.description}</p>}

                      {/* Criteria Summary Badges */}
                      <div className="flex items-center gap-2 flex-wrap text-xs pt-1">
                        <span className="text-muted-foreground font-medium">Target Types:</span>
                        {r.medicine_types.map((t) => (
                          <Badge key={t} variant="secondary" className="text-[11px] px-1.5 py-0">
                            {t}
                          </Badge>
                        ))}

                        {r.storage_mode !== "box_only" && (
                          <>
                            <span className="text-muted-foreground font-medium ml-2">Rack Spec:</span>
                            <span className="font-semibold text-foreground">
                              {r.rack_count} Racks ({r.rack_prefix}{String(r.starting_rack_number).padStart(r.rack_pad, "0")}...)
                            </span>
                          </>
                        )}

                        {r.storage_mode === "box_only" && (
                          <>
                            <span className="text-muted-foreground font-medium ml-2">Boxes:</span>
                            <span className="font-semibold text-foreground">{r.total_boxes || r.usable_boxes_per_rack || 50} sequential</span>
                            {r.reserved_positions_enabled && (r.reserved_box_numbers?.length || 0) > 0 && (
                              <span className="text-amber-600 font-medium">({r.reserved_box_numbers?.length} reserved: {r.reserved_box_numbers?.join(", ")})</span>
                            )}
                          </>
                        )}

                        {(r.storage_mode === "rack_box" || r.storage_mode === "box_wise") && (
                          <>
                            <span className="text-muted-foreground font-medium ml-2">Boxes/Rack:</span>
                            <span className="font-semibold text-foreground">{r.usable_boxes_per_rack} usable</span>
                            {r.reserved_positions_enabled && (
                              <span className="text-muted-foreground">({r.reserved_box_numbers?.length || r.reserved_positions_per_rack} reserved)</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex items-center gap-1.5 self-end lg:self-center">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground"
                        title="Move Priority Up"
                        disabled={idx === 0}
                        onClick={() => handleMovePriority(r, "up")}
                      >
                        <ArrowUpDown className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => handleToggleRuleStatus(r)}
                      >
                        {r.status === "active" ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => handleOpenEditRule(r)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive hover:bg-destructive/10"
                        title="Delete Rule"
                        onClick={() => handleDeleteRule(r.id, r.name)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* ── 3. PHYSICAL RACKS TAB ─────────────────────────────────────────── */}
        <TabsContent value="racks" className="space-y-4 mt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                placeholder="Search rack code or rule..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 h-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Select value={selectedStorageModeFilter} onValueChange={setSelectedStorageModeFilter}>
                <SelectTrigger className="h-9 text-xs w-36">
                  <SelectValue placeholder="Storage Mode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Modes</SelectItem>
                  <SelectItem value="rack_box">Rack + Box</SelectItem>
                  <SelectItem value="box_only">Box Only</SelectItem>
                  <SelectItem value="rack_only">Rack Only</SelectItem>
                </SelectContent>
              </Select>

              <Select value={selectedStatusFilter} onValueChange={setSelectedStatusFilter}>
                <SelectTrigger className="h-9 text-xs w-36">
                  <SelectValue placeholder="Occupancy" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Status</SelectItem>
                  <SelectItem value="occupied">Has Stock</SelectItem>
                  <SelectItem value="available">Has Free Space</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="border rounded-lg overflow-hidden bg-card shadow-sm">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 text-[11px] font-semibold text-muted-foreground uppercase">
                  <TableHead className="w-24">Rack Code</TableHead>
                  <TableHead>Associated Rule</TableHead>
                  <TableHead>Storage Mode</TableHead>
                  <TableHead className="text-center">Usable Boxes</TableHead>
                  <TableHead className="text-center">Occupied</TableHead>
                  <TableHead className="text-center">Available</TableHead>
                  <TableHead className="text-center">Reserved Pos</TableHead>
                  <TableHead className="text-right">Total Medicines</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRackLayouts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground text-xs">
                      No matching racks found.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRackLayouts.map((r) => (
                    <TableRow key={r.rackCode} className="text-xs hover:bg-muted/30">
                      <TableCell className="font-bold font-mono text-foreground text-sm">{r.rackCode}</TableCell>
                      <TableCell className="font-medium text-foreground">{r.ruleName || "Standard Rule"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {r.storageMode === "rack_only" ? "Rack Only" : r.storageMode === "box_only" ? "Box Only" : "Rack + Box"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center tabular-nums">{r.storageMode === "rack_only" ? "-" : r.usableBoxesCount}</TableCell>
                      <TableCell className="text-center tabular-nums font-semibold text-amber-600">{r.occupiedCount}</TableCell>
                      <TableCell className="text-center tabular-nums font-semibold text-emerald-600">{r.availableCount}</TableCell>
                      <TableCell className="text-center tabular-nums text-muted-foreground">{r.reservedCount || "-"}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums text-foreground">{r.medicines.length}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => {
                            setSelectedRackCode(r.rackCode);
                            setActiveTab("overview");
                          }}
                        >
                          View Grid <ChevronRight className="h-3.5 w-3.5 ml-1" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* ── 4. MEDICINE TARGET TYPES TAB ──────────────────────────────────── */}
        <TabsContent value="types">
          <MedicineTypesTab
            types={tenantMedicineTypes}
            medicines={medicines}
            rules={rules}
            onCreateType={(input) => actions.addTenantMedicineType(input)}
            onUpdateType={(id, patch) => actions.updateTenantMedicineType(id, patch)}
            onDeleteType={(id) => actions.deleteTenantMedicineType(id)}
          />
        </TabsContent>

        {/* ── 5. MOVEMENT HISTORY TAB ───────────────────────────────────────── */}
        <TabsContent value="history" className="space-y-4 mt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-foreground">Storage Relocation Audit Trail</h2>
              <p className="text-xs text-muted-foreground">Every physical stock movement is tracked transactionally with batch and user details.</p>
            </div>
            <Button size="sm" variant="outline" onClick={loadMovementHistory} disabled={loadingMovements}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loadingMovements ? "animate-spin" : ""}`} /> Refresh Log
            </Button>
          </div>

          <div className="border rounded-lg overflow-hidden bg-card shadow-sm">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 text-[11px] font-semibold text-muted-foreground uppercase">
                  <TableHead className="w-40">Date & Time</TableHead>
                  <TableHead>Medicine Name</TableHead>
                  <TableHead>Batch</TableHead>
                  <TableHead className="text-center">From Location</TableHead>
                  <TableHead className="text-center">To Location</TableHead>
                  <TableHead className="text-center">Quantity</TableHead>
                  <TableHead>Moved By</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground text-xs">
                      No stock movements recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  movements.map((m) => (
                    <TableRow key={m.id} className="text-xs">
                      <TableCell className="font-mono text-muted-foreground">
                        {new Date(m.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}
                      </TableCell>
                      <TableCell className="font-bold text-foreground">{m.medicine_name}</TableCell>
                      <TableCell className="font-mono text-xs">{m.batch || "-"}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline" className="font-mono bg-muted/40">
                          {m.from_rack ? `R:${m.from_rack}` : "-"}{m.from_box ? ` B:${m.from_box}` : ""}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="default" className="font-mono bg-primary">
                          {m.to_rack ? `R:${m.to_rack}` : "-"}{m.to_box ? ` B:${m.to_box}` : ""}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center font-bold tabular-nums">{m.quantity ?? "-"}</TableCell>
                      <TableCell>{m.moved_by || "Staff"}</TableCell>
                      <TableCell className="text-muted-foreground italic">{m.reason || "Reorganization"}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* ── ADD / EDIT RULE DIALOG ─────────────────────────────────────────── */}
      <Dialog open={ruleModalOpen} onOpenChange={setRuleModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Boxes className="h-5 w-5 text-primary" />
              {editingRule ? `Edit Rule: ${editingRule.name}` : "Create New Storage Rule"}
            </DialogTitle>
            <DialogDescription>
              Configure rack capacity, box numbering, and multi-criteria filters for specific medicine types.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Rule Name & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Rule Name *</Label>
                <Input
                  value={ruleForm.name || ""}
                  onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  placeholder="e.g. Tablets Box Storage"
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Priority (1 = Highest)</Label>
                <Input
                  type="number"
                  min={1}
                  value={ruleForm.priority || 1}
                  onChange={(e) => setRuleForm({ ...ruleForm, priority: Number(e.target.value) })}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Description / Notes</Label>
              <Input
                value={ruleForm.description || ""}
                onChange={(e) => setRuleForm({ ...ruleForm, description: e.target.value })}
                placeholder="Optional purpose of this storage rule"
                className="h-9 text-xs"
              />
            </div>

            {/* Storage Mode: Rack + Box vs Box Only vs Rack Only */}
            <div className="space-y-1.5 p-3 rounded-lg border bg-muted/20">
              <Label className="text-xs font-bold text-foreground">Storage Mode *</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div
                  onClick={() => setRuleForm({ ...ruleForm, storage_mode: "rack_box" })}
                  className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise" ? "border-primary bg-primary/5 shadow-xs" : "border-border bg-card hover:bg-muted/40"}`}
                >
                  <div className="font-bold text-foreground flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-primary" /> Rack + Box
                    </span>
                    {(ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise") && <Check className="h-4 w-4 text-primary" />}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">
                    Assigns both rack and box (e.g. <strong>R01 / B001</strong>). Ideal for tablets and ampoules.
                  </p>
                </div>

                <div
                  onClick={() => setRuleForm({ ...ruleForm, storage_mode: "box_only" })}
                  className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${ruleForm.storage_mode === "box_only" ? "border-primary bg-primary/5 shadow-xs" : "border-border bg-card hover:bg-muted/40"}`}
                >
                  <div className="font-bold text-foreground flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <Boxes className="h-4 w-4 text-primary" /> Box Only
                    </span>
                    {ruleForm.storage_mode === "box_only" && <Check className="h-4 w-4 text-primary" />}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">
                    Assigns only box number (e.g. <strong>Box-21</strong>). Rack is not required. Matches Anam reference.
                  </p>
                </div>

                <div
                  onClick={() => setRuleForm({ ...ruleForm, storage_mode: "rack_only" })}
                  className={`p-3 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${ruleForm.storage_mode === "rack_only" ? "border-primary bg-primary/5 shadow-xs" : "border-border bg-card hover:bg-muted/40"}`}
                >
                  <div className="font-bold text-foreground flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <LayoutGrid className="h-4 w-4 text-primary" /> Rack Only
                    </span>
                    {ruleForm.storage_mode === "rack_only" && <Check className="h-4 w-4 text-primary" />}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">
                    Assigns only rack shelf (e.g. <strong>R-SYR01</strong>). Box is not required. Best for syrups & bottles.
                  </p>
                </div>
              </div>
            </div>

            {/* Target Medicine Types Multi-Select */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Target Medicine Types *</Label>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRuleForm({ ...ruleForm, medicine_types: ["Tablet", "Tablets", "TAB"] })}
                    className="text-primary hover:underline"
                  >
                    Tablets
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setRuleForm({ ...ruleForm, medicine_types: ["Capsule", "Capsules", "CAP"] })}
                    className="text-primary hover:underline"
                  >
                    Capsules
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setRuleForm({ ...ruleForm, medicine_types: ["Syrup", "Liquid", "Suspension"] })}
                    className="text-primary hover:underline"
                  >
                    Syrups
                  </button>
                  <span>•</span>
                  <button
                    type="button"
                    onClick={() => setRuleForm({ ...ruleForm, medicine_types: ["ALL"] })}
                    className="text-primary hover:underline"
                  >
                    All Types
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 p-2 rounded-lg border bg-card min-h-[44px]">
                {distinctTypes.map((type) => {
                  const isSelected = ruleForm.medicine_types?.includes("ALL") || ruleForm.medicine_types?.includes(type);
                  return (
                    <Badge
                      key={type}
                      variant={isSelected ? "default" : "outline"}
                      onClick={() => {
                        let list = [...(ruleForm.medicine_types || [])];
                        if (list.includes("ALL")) list = [];
                        if (list.includes(type)) {
                          list = list.filter((t) => t !== type);
                        } else {
                          list.push(type);
                        }
                        if (list.length === 0) list = ["ALL"];
                        setRuleForm({ ...ruleForm, medicine_types: list });
                      }}
                      className="cursor-pointer select-none text-xs"
                    >
                      {type}
                    </Badge>
                  );
                })}
              </div>
            </div>

            {/* Advanced Filters: Classification, Company, Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Branded / Generic Filter</Label>
                <Select
                  value={ruleForm.classification || "all"}
                  onValueChange={(v) => setRuleForm({ ...ruleForm, classification: v as any })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Both Branded & Generic</SelectItem>
                    <SelectItem value="branded">Branded Only</SelectItem>
                    <SelectItem value="generic">Generic Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Company / Brand Filter</Label>
                <Select
                  value={ruleForm.companies?.[0] || "ALL"}
                  onValueChange={(v) => setRuleForm({ ...ruleForm, companies: [v] })}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Companies</SelectItem>
                    {distinctCompanies.slice(0, 30).map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* ── Rack Configuration (Only for Rack + Box and Rack Only) ── */}
            {(ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise" || ruleForm.storage_mode === "rack_only") && (
              <div className="space-y-2 p-3 rounded-lg border bg-muted/10">
                <div className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-primary" /> Rack / Shelf Configuration
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Rack Prefix</Label>
                    <Input
                      value={ruleForm.rack_prefix || "R"}
                      onChange={(e) => setRuleForm({ ...ruleForm, rack_prefix: e.target.value.toUpperCase() })}
                      placeholder="e.g. R, R-SYR"
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Starting Rack No.</Label>
                    <Input
                      type="number"
                      min={1}
                      value={ruleForm.starting_rack_number || 1}
                      onChange={(e) => setRuleForm({ ...ruleForm, starting_rack_number: Number(e.target.value) })}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Number of Racks</Label>
                    <Input
                      type="number"
                      min={1}
                      value={ruleForm.rack_count || 5}
                      onChange={(e) => setRuleForm({ ...ruleForm, rack_count: Number(e.target.value) })}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Rack Padding</Label>
                    <Input
                      type="number"
                      min={1}
                      max={4}
                      value={ruleForm.rack_pad || 2}
                      onChange={(e) => setRuleForm({ ...ruleForm, rack_pad: Number(e.target.value) })}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ── Box Configuration (Only for Rack + Box and Box Only) ── */}
            {(ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise" || ruleForm.storage_mode === "box_only") && (
              <div className="space-y-3 p-3 rounded-lg border bg-blue-50/50 dark:bg-blue-950/10 border-blue-200 dark:border-blue-900">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-foreground flex items-center gap-1.5">
                    <PackageCheck className="h-4 w-4 text-blue-600" /> Box Numbering & Capacity Configuration
                  </h4>
                  {/* Preset quick buttons */}
                  <div className="flex items-center gap-1.5 text-[11px] flex-wrap">
                    <span className="text-muted-foreground font-medium">Presets:</span>
                    <button
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, box_prefix: "B-", box_pad: 3 })}
                      className="text-primary hover:underline font-mono bg-primary/10 px-1.5 py-0.5 rounded text-[11px] font-semibold"
                      title="Matches Anam reference labels: B-001, B-002 ... B-149"
                    >
                      B-001 (B- / 3 digits)
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, box_prefix: "Box-", box_pad: 1 })}
                      className="text-primary hover:underline font-mono"
                    >
                      Box-1
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, box_prefix: "B", box_pad: 3 })}
                      className="text-primary hover:underline font-mono"
                    >
                      B001
                    </button>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, box_prefix: "", box_pad: 1 })}
                      className="text-primary hover:underline font-mono"
                    >
                      No Prefix
                    </button>
                  </div>
                </div>

                {ruleForm.storage_mode === "box_only" ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Box Prefix</Label>
                      <Input
                        value={ruleForm.box_prefix !== undefined ? ruleForm.box_prefix : "B-"}
                        onChange={(e) => setRuleForm({ ...ruleForm, box_prefix: e.target.value })}
                        placeholder="e.g. B- or Box-"
                        className="h-9 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Starting Box No.</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.starting_box_number || 1}
                        onChange={(e) => {
                          const start = Math.max(1, Number(e.target.value) || 1);
                          const total = ruleForm.total_boxes || 50;
                          setRuleForm({
                            ...ruleForm,
                            starting_box_number: start,
                            ending_box_number: start + total - 1,
                          });
                        }}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Ending Box No.</Label>
                      <Input
                        type="number"
                        min={ruleForm.starting_box_number || 1}
                        value={
                          ruleForm.ending_box_number ||
                          (ruleForm.starting_box_number || 1) + (ruleForm.total_boxes || 50) - 1
                        }
                        onChange={(e) => {
                          const end = Number(e.target.value) || 1;
                          const start = ruleForm.starting_box_number || 1;
                          const newTotal = Math.max(1, end - start + 1);
                          setRuleForm({
                            ...ruleForm,
                            ending_box_number: end,
                            total_boxes: newTotal,
                            usable_boxes_per_rack: newTotal,
                          });
                        }}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Total Number of Boxes</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.total_boxes || 50}
                        onChange={(e) => {
                          const total = Math.max(1, Number(e.target.value) || 1);
                          const start = ruleForm.starting_box_number || 1;
                          setRuleForm({
                            ...ruleForm,
                            total_boxes: total,
                            usable_boxes_per_rack: total,
                            ending_box_number: start + total - 1,
                          });
                        }}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1 col-span-2 sm:col-span-1">
                      <Label className="text-xs font-semibold">Digits Padding</Label>
                      <Select
                        value={String(ruleForm.box_pad || (ruleForm.box_prefix?.startsWith("Box") ? 1 : 3))}
                        onValueChange={(v) => setRuleForm({ ...ruleForm, box_pad: Number(v) })}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">1 (e.g. 1, 2, 21)</SelectItem>
                          <SelectItem value="2">2 (e.g. 01, 02, 21)</SelectItem>
                          <SelectItem value="3">3 (e.g. 001, 021, 149)</SelectItem>
                          <SelectItem value="4">4 (e.g. 0001, 0021)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Box Prefix</Label>
                      <Input
                        value={ruleForm.box_prefix !== undefined ? ruleForm.box_prefix : "B"}
                        onChange={(e) => setRuleForm({ ...ruleForm, box_prefix: e.target.value })}
                        placeholder="e.g. Box- or B"
                        className="h-9 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Starting Box No.</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.starting_box_number || 1}
                        onChange={(e) => setRuleForm({ ...ruleForm, starting_box_number: Number(e.target.value) })}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Usable Boxes / Rack</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.usable_boxes_per_rack || 20}
                        onChange={(e) => setRuleForm({ ...ruleForm, usable_boxes_per_rack: Number(e.target.value) })}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Digits Padding</Label>
                      <Select
                        value={String(ruleForm.box_pad || (ruleForm.box_prefix?.startsWith("Box") ? 1 : 3))}
                        onValueChange={(v) => setRuleForm({ ...ruleForm, box_pad: Number(v) })}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">1 (e.g. 1, 2, 21)</SelectItem>
                          <SelectItem value="2">2 (e.g. 01, 02, 21)</SelectItem>
                          <SelectItem value="3">3 (e.g. 001, 021)</SelectItem>
                          <SelectItem value="4">4 (e.g. 0001, 0021)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {/* Additional Strategy for Rack + Box mode */}
                {(ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise") && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Box Numbering Strategy across Racks</Label>
                      <Select
                        value={ruleForm.box_numbering_strategy || "per_rack"}
                        onValueChange={(v) => setRuleForm({ ...ruleForm, box_numbering_strategy: v as any })}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="per_rack">Reset for each rack (R01-B001, R02-B001)</SelectItem>
                          <SelectItem value="sequential">Sequential across all racks (R01-Box-1..20, R02-Box-21..40)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Max Distinct Items / Box</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.capacity_limit || 6}
                        onChange={(e) => setRuleForm({ ...ruleForm, capacity_limit: Number(e.target.value) })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                )}

                {ruleForm.storage_mode === "box_only" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Max Distinct Items / Box</Label>
                      <Input
                        type="number"
                        min={1}
                        value={ruleForm.capacity_limit || 6}
                        onChange={(e) => setRuleForm({ ...ruleForm, capacity_limit: Number(e.target.value) })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                )}

                {/* Reserved Empty Position Settings */}
                <div className="pt-2 border-t border-blue-200/60 dark:border-blue-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-xs font-bold text-foreground">Reserved Empty Box Positions</Label>
                      <p className="text-[11px] text-muted-foreground">Keep designated box numbers vacant for physical separation. These are never auto-assigned.</p>
                    </div>
                    <Switch
                      checked={Boolean(ruleForm.reserved_positions_enabled)}
                      onCheckedChange={(checked) => setRuleForm({ ...ruleForm, reserved_positions_enabled: checked })}
                    />
                  </div>

                  {ruleForm.reserved_positions_enabled && (
                    <div className="space-y-2 pt-1 bg-background/60 p-2.5 rounded-lg border border-blue-200 dark:border-blue-900/80">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-semibold">Exact Box Numbers to Keep Empty</Label>
                          <span className="text-[10px] text-muted-foreground font-mono">e.g. 21, 23, 24</span>
                        </div>
                        <Input
                          value={reservedBoxInput}
                          onChange={(e) => setReservedBoxInput(e.target.value)}
                          placeholder="e.g. 21, 23, 24"
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Enter comma-separated box numbers that should remain permanently vacant.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── LIVE PREVIEW OF GENERATED STORAGE LAYOUT ── */}
            <div className="p-3 rounded-lg border bg-muted/40 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold flex items-center gap-1.5 text-foreground">
                  <LayoutGrid className="h-4 w-4 text-primary" /> Live Storage Numbering Preview
                </span>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {ruleForm.storage_mode === "rack_only" ? "Rack Only" : ruleForm.storage_mode === "box_only" ? "Box Only" : "Rack + Box"}
                </Badge>
              </div>

              <div className="text-xs space-y-1.5">
                {ruleForm.storage_mode === "rack_only" && (
                  <div>
                    <span className="text-muted-foreground font-medium">Shelves generated: </span>
                    <span className="font-mono font-semibold text-foreground">
                      {Array.from({ length: Math.min(4, ruleForm.rack_count || 1) }, (_, i) =>
                        formatRackCodeFromRule(ruleForm, (ruleForm.starting_rack_number || 1) + i)
                      ).join(", ")}
                      {(ruleForm.rack_count || 1) > 4 ? ` ... (${ruleForm.rack_count} shelves total)` : ""}
                    </span>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Direct shelf storage. Items are assigned to shelf without requiring a box number.
                    </div>
                  </div>
                )}

                {ruleForm.storage_mode === "box_only" && (
                  <>
                    <div>
                      <span className="text-muted-foreground font-medium">Sequential Boxes: </span>
                      <span className="font-mono font-semibold text-foreground">
                        {Array.from({ length: Math.min(5, ruleForm.total_boxes || 50) }, (_, i) =>
                          formatBoxCodeFromRule(ruleForm, (ruleForm.starting_box_number || 1) + i)
                        ).join(", ")}
                        {" ... up to "}
                        {formatBoxCodeFromRule(
                          ruleForm,
                          ruleForm.ending_box_number ||
                            (ruleForm.starting_box_number || 1) + (ruleForm.total_boxes || 50) - 1
                        )}
                        {` (${ruleForm.total_boxes || 50} boxes total)`}
                      </span>
                    </div>
                    {ruleForm.reserved_positions_enabled && reservedBoxInput.trim() && (
                      <div className="text-amber-700 dark:text-amber-400">
                        <span className="font-medium">Reserved Empty Separation Boxes: </span>
                        <span className="font-mono font-bold">
                          {reservedBoxInput.split(",").map((s) => s.trim()).filter(Boolean).map((n) => formatBoxCodeFromRule(ruleForm, parseInt(n, 10) || 1)).join(", ")}
                        </span>
                        <span className="text-[10px] ml-1.5 bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded font-sans font-medium">Locked & Excluded from Auto-assignment</span>
                      </div>
                    )}
                    <div className="text-[11px] text-muted-foreground">
                      Capacity limit: <strong>{ruleForm.capacity_limit || 6} items per box</strong>
                    </div>
                  </>
                )}

                {(ruleForm.storage_mode === "rack_box" || ruleForm.storage_mode === "box_wise") && (
                  <>
                    <div>
                      <span className="text-muted-foreground font-medium">Sample Rack Locations: </span>
                      <span className="font-mono font-semibold text-foreground">
                        {(() => {
                          const r1 = formatRackCodeFromRule(ruleForm, ruleForm.starting_rack_number || 1);
                          const b1 = formatBoxCodeFromRule(ruleForm, ruleForm.starting_box_number || 1);
                          const bEnd = formatBoxCodeFromRule(ruleForm, (ruleForm.starting_box_number || 1) + (ruleForm.usable_boxes_per_rack || 20) - 1);
                          return `${r1} - ${b1} to ${r1} - ${bEnd}`;
                        })()}
                      </span>
                    </div>
                    {ruleForm.box_numbering_strategy === "sequential" && (
                      <div className="text-muted-foreground text-[11px]">
                        Sequential numbering across racks (e.g. Next rack continues from box {(ruleForm.starting_box_number || 1) + (ruleForm.usable_boxes_per_rack || 20)}).
                      </div>
                    )}
                    {ruleForm.reserved_positions_enabled && reservedBoxInput.trim() && (
                      <div className="text-amber-700 dark:text-amber-400">
                        <span className="font-medium">Reserved Empty Boxes: </span>
                        <span className="font-mono font-bold">
                          {reservedBoxInput.split(",").map((s) => s.trim()).filter(Boolean).map((n) => formatBoxCodeFromRule(ruleForm, parseInt(n, 10) || 1)).join(", ")}
                        </span>
                      </div>
                    )}
                    <div className="text-[11px] text-muted-foreground">
                      Capacity limit: <strong>{ruleForm.capacity_limit || 6} items per box</strong>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Automation Toggles */}
            <div className="flex items-center justify-between p-3 rounded-lg border bg-card">
              <div>
                <Label className="text-xs font-bold text-foreground">Automatic Storage Assignment</Label>
                <p className="text-[11px] text-muted-foreground">Auto-assign the next free box/rack when adding eligible medicines.</p>
              </div>
              <Switch
                checked={Boolean(ruleForm.auto_assignment_enabled)}
                onCheckedChange={(checked) => setRuleForm({ ...ruleForm, auto_assignment_enabled: checked })}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRuleModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveRule}>
              Save Storage Rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── BOX CONTENT INSPECTOR DIALOG ──────────────────────────────────── */}
      <Dialog open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackageCheck className="h-5 w-5 text-primary" />
              Location Details: Rack {inspectingBox?.rackCode}
              {inspectingBox?.boxCode ? ` - Box ${inspectingBox.boxCode}` : ""}
            </DialogTitle>
            <DialogDescription>
              {inspectingBox?.isReserved
                ? "This position is designated as a Reserved Empty Position and cannot receive stock."
                : `Stored stock items (${inspectingBox?.medicines.length || 0} batches)`}
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3 max-h-96 overflow-y-auto">
            {inspectingBox?.isReserved ? (
              <div className="p-6 text-center text-muted-foreground space-y-2 bg-muted/20 rounded-lg border border-dashed">
                <Lock className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold">Reserved Physical Spacer</p>
                <p className="text-xs">Kept empty per your rack configuration to maintain physical clearance between sections.</p>
              </div>
            ) : inspectingBox?.medicines.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-xs bg-muted/10 rounded-lg">
                This box is currently available and empty.
              </div>
            ) : (
              inspectingBox?.medicines.map((m) => (
                <div key={m.id} className="p-3 rounded-lg border bg-card flex items-center justify-between gap-3 text-xs shadow-xs">
                  <div className="space-y-0.5">
                    <div className="font-bold text-foreground text-sm">{m.name}</div>
                    <div className="text-muted-foreground flex items-center gap-2 flex-wrap">
                      <span>Batch: <strong className="font-mono text-foreground">{m.batch}</strong></span>
                      <span>•</span>
                      <span>Expiry: <strong className="text-foreground">{m.expiry}</strong></span>
                      <span>•</span>
                      <span>Stock: <strong className="text-foreground">{m.stock} units</strong></span>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleOpenMoveModal(m)}>
                    <MoveRight className="h-3.5 w-3.5 mr-1" /> Move
                  </Button>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setInspectorOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── MOVE STOCK MODAL ──────────────────────────────────────────────── */}
      <Dialog open={moveModalOpen} onOpenChange={setMoveModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MoveRight className="h-5 w-5 text-primary" /> Relocate Medicine Stock
            </DialogTitle>
            <DialogDescription>
              Safely update physical rack and box location without altering price, GST, or batch data.
            </DialogDescription>
          </DialogHeader>

          {movingMedicine && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 rounded-lg bg-muted/40 space-y-1">
                <div className="font-bold text-foreground text-sm">{movingMedicine.name}</div>
                <div className="text-muted-foreground flex items-center gap-2">
                  <span>Batch: <strong className="font-mono text-foreground">{movingMedicine.batch}</strong></span>
                  <span>•</span>
                  <span>Current: <Badge variant="outline" className="font-mono text-[10px]">R:{movingMedicine.rack || "-"}{movingMedicine.box_no ? ` B:${movingMedicine.box_no}` : ""}</Badge></span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Target Rack *</Label>
                  <Input
                    value={targetRack}
                    onChange={(e) => setTargetRack(e.target.value.toUpperCase())}
                    placeholder="e.g. R01"
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Target Box (Optional)</Label>
                  <Input
                    value={targetBox}
                    onChange={(e) => setTargetBox(e.target.value.toUpperCase())}
                    placeholder="e.g. B001"
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Reason for Movement</Label>
                <Input
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                  placeholder="e.g. Reorganized by fast-moving items"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setMoveModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleExecuteMove}>
              Confirm Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
