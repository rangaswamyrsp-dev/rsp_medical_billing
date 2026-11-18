import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Search,
  Plus,
  Trash2,
  Loader2,
  Factory,
  FileText,
  FlaskConical,
  Scale,
  RotateCcw,
} from "lucide-react";
import {
  fetchMasterCompanies,
  createMasterCompany,
  deleteMasterCompany,
  fetchMasterMedicineTypes,
  createMasterMedicineType,
  deleteMasterMedicineType,
  fetchMasterDosageForms,
  createMasterDosageForm,
  deleteMasterDosageForm,
  fetchMasterStrengthUnits,
  createMasterStrengthUnit,
  deleteMasterStrengthUnit,
} from "@/lib/master-data-supabase";
import { toast } from "sonner";

export type MasterCategory = "company" | "type" | "dosage" | "strength";

interface MasterDataManagementTabProps {
  category: MasterCategory;
}

export function MasterDataManagementTab({ category }: MasterDataManagementTabProps) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  // Add Modal State
  const [openAddModal, setOpenAddModal] = useState(false);
  const [formData, setFormData] = useState({ name: "", extra: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Delete State
  const [deletingItem, setDeletingItem] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const config = useMemo(() => {
    switch (category) {
      case "company":
        return {
          title: "Company Master",
          subtitle: "Master database of pharmaceutical manufacturers and marketing companies.",
          icon: Factory,
          extraLabel: "Code / Country",
          extraPlaceholder: "e.g. SUN / India",
          fetchFn: fetchMasterCompanies,
          createFn: (d: any) => createMasterCompany({ name: d.name, code: d.extra }),
          deleteFn: deleteMasterCompany,
        };
      case "type":
        return {
          title: "Medicine Types",
          subtitle: "Master catalogue categories (Tablet, Capsule, Syrup, Injection, etc.).",
          icon: FileText,
          extraLabel: "Description",
          extraPlaceholder: "e.g. Solid dosage form",
          fetchFn: fetchMasterMedicineTypes,
          createFn: (d: any) => createMasterMedicineType({ name: d.name, description: d.extra }),
          deleteFn: deleteMasterMedicineType,
        };
      case "dosage":
        return {
          title: "Dosage Forms",
          subtitle: "Master formulation types (Film Coated, Hard Gelatin, Suspension, etc.).",
          icon: FlaskConical,
          extraLabel: "Formulation Code",
          extraPlaceholder: "e.g. FCT, HGOC",
          fetchFn: fetchMasterDosageForms,
          createFn: (d: any) => createMasterDosageForm({ name: d.name, code: d.extra }),
          deleteFn: deleteMasterDosageForm,
        };
      case "strength":
        return {
          title: "Strength Units",
          subtitle: "Master measurement units for active ingredients (mg, ml, % w/v, etc.).",
          icon: Scale,
          extraLabel: "Symbol / Abbreviation",
          extraPlaceholder: "e.g. mg, ml, % w/v",
          fetchFn: fetchMasterStrengthUnits,
          createFn: (d: any) => createMasterStrengthUnit({ name: d.name, symbol: d.extra }),
          deleteFn: deleteMasterStrengthUnit,
        };
    }
  }, [category]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await config.fetchFn();
      setItems(data);
    } catch (err: any) {
      toast.error(`Failed to load ${config.title}: ${err?.message || String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [config]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredItems = useMemo(() => {
    if (!search.trim()) return items;
    const s = search.toLowerCase();
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(s) ||
        (item.code && item.code.toLowerCase().includes(s)) ||
        (item.symbol && item.symbol.toLowerCase().includes(s)) ||
        (item.description && item.description.toLowerCase().includes(s))
    );
  }, [items, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("Name is required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await config.createFn(formData);
      if (res.success) {
        toast.success(`Added ${formData.name} to ${config.title}.`);
        setFormData({ name: "", extra: "" });
        setOpenAddModal(false);
        loadData();
      } else {
        toast.error(res.error || "Failed to create entry.");
      }
    } catch (err: any) {
      toast.error(`Error: ${err?.message || String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      const res = await config.deleteFn(deletingItem.id);
      if (res.success) {
        toast.success(`Removed ${deletingItem.name}.`);
        setDeletingItem(null);
        loadData();
      } else {
        toast.error(res.error || "Failed to delete.");
      }
    } catch (err: any) {
      toast.error(`Delete error: ${err?.message || String(err)}`);
    } finally {
      setIsDeleting(false);
    }
  };

  const Icon = config.icon;

  return (
    <div className="space-y-4 select-none pb-12">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shadow-xs">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              {config.title}
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 border border-blue-200">
                Master Data
              </span>
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">{config.subtitle}</p>
          </div>
        </div>

        <Button
          onClick={() => {
            setFormData({ name: "", extra: "" });
            setOpenAddModal(true);
          }}
          className="text-xs font-semibold h-9 px-4 gap-1.5 bg-[#1E60F2] hover:bg-[#1550d4] text-white shadow-xs"
        >
          <Plus className="h-4 w-4" /> Add New Entry
        </Button>
      </div>

      {/* ── Search & Metrics Toolbar ────────────────────────────────────────── */}
      <Card className="p-3 bg-white border border-slate-200/80 shadow-xs rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={`Search ${config.title.toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-slate-50 border-slate-200"
          />
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span>
            Total Entries: <strong className="text-slate-900 font-bold">{items.length}</strong>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="h-8 px-2.5 text-xs text-slate-700 gap-1 border-slate-200"
          >
            <RotateCcw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </Card>

      {/* ── Table ─────────────────────────────────────────────────────────── */}
      <Card className="bg-white border border-slate-200/80 shadow-xs rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="text-xs">
            <TableHeader className="bg-slate-50/75 border-b border-slate-200">
              <TableRow>
                <TableHead className="w-12 text-center font-bold text-slate-800">#</TableHead>
                <TableHead className="font-bold text-slate-800">Name</TableHead>
                <TableHead className="font-bold text-slate-800">{config.extraLabel}</TableHead>
                <TableHead className="font-bold text-slate-800 text-right pr-4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100">
              {loading ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                      <span>Loading master records...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-32 text-center text-muted-foreground">
                    No entries found matching "{search}".
                  </TableCell>
                </TableRow>
              ) : (
                filteredItems.map((item, idx) => (
                  <TableRow key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2 text-center text-slate-500 font-medium tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2 font-bold text-slate-900">{item.name}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {item.code || item.symbol || item.description || item.country || "-"}
                    </td>
                    <td className="px-3 py-2 text-right pr-4">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setDeletingItem(item)}
                        className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                        title="Delete entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* ── Add New Entry Modal ────────────────────────────────────────────── */}
      <Dialog open={openAddModal} onOpenChange={setOpenAddModal}>
        <DialogContent className="max-w-md p-6">
          <form onSubmit={handleCreate}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Icon className="h-5 w-5 text-blue-600" />
                Add to {config.title}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-1">
                Enter details to create a new master record. This record will immediately be available in catalogue filters and medicine forms.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3.5 my-4 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Name <span className="text-rose-500">*</span>
                </label>
                <Input
                  required
                  placeholder={`e.g. ${category === "company" ? "Cipla Ltd" : category === "type" ? "Capsule" : category === "dosage" ? "Hard Gelatin Capsule" : "Milligram"}`}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {config.extraLabel}
                </label>
                <Input
                  placeholder={config.extraPlaceholder}
                  value={formData.extra}
                  onChange={(e) => setFormData({ ...formData, extra: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpenAddModal(false)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="bg-[#1E60F2] hover:bg-[#1550d4] text-white text-xs gap-1.5"
              >
                {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Master Entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ──────────────────────────────────────── */}
      <Dialog open={!!deletingItem} onOpenChange={(v) => !v && setDeletingItem(null)}>
        <DialogContent className="max-w-md p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-600 flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              Confirm Removal
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              Are you sure you want to remove <strong className="text-slate-900">{deletingItem?.name}</strong> from {config.title}?
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="mt-4 gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              disabled={isDeleting}
              onClick={() => setDeletingItem(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isDeleting}
              onClick={handleDelete}
              className="bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5"
            >
              {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
              Remove Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
