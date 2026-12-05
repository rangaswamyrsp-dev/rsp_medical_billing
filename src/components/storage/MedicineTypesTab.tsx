import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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
  Plus, Pencil, Trash2, Search, Tag, ShieldCheck, Pill, Layers, Eye, AlertCircle,
} from "lucide-react";
import type { Medicine } from "@/data/medicines";
import type { StorageRule } from "@/lib/storage-service";
import {
  type TenantMedicineType,
  MEDICINE_TYPE_CATEGORIES,
  getMedicineTypeUsage,
  validateTenantMedicineTypeInput,
} from "@/lib/medicine-types-service";
import { toast } from "sonner";

interface MedicineTypesTabProps {
  types: TenantMedicineType[];
  medicines: Medicine[];
  rules: StorageRule[];
  onCreateType: (input: { name: string; category: string; description?: string }) => Promise<{ error: string | null }>;
  onUpdateType: (id: string, patch: { name?: string; category?: string; description?: string; is_active?: boolean }) => Promise<{ error: string | null }>;
  onDeleteType: (id: string) => Promise<{ error: string | null }>;
}

export function MedicineTypesTab({
  types,
  medicines,
  rules,
  onCreateType,
  onUpdateType,
  onDeleteType,
}: MedicineTypesTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "custom" | "in_use">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  const [formOpen, setFormOpen] = useState(false);
  const [editingType, setEditingType] = useState<TenantMedicineType | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [categoryInput, setCategoryInput] = useState("General Products");
  const [descriptionInput, setDescriptionInput] = useState("");
  const [saving, setSaving] = useState(false);

  const [usageModalType, setUsageModalType] = useState<TenantMedicineType | null>(null);

  const enrichedTypes = useMemo(() => {
    return types.map((t) => ({
      ...t,
      usage: getMedicineTypeUsage(t.name, medicines, rules),
    }));
  }, [types, medicines, rules]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(MEDICINE_TYPE_CATEGORIES);
    types.forEach((t) => {
      if (t.category?.trim()) set.add(t.category.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [types]);

  const stats = useMemo(() => {
    const total = types.length;
    const active = types.filter((t) => t.is_active).length;
    const inactive = total - active;
    const custom = types.filter((t) => !t.is_default).length;
    return { total, active, inactive, custom };
  }, [types]);

  const filteredTypes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedTypes.filter((t) => {
      if (statusFilter === "active" && !t.is_active) return false;
      if (statusFilter === "inactive" && t.is_active) return false;
      if (statusFilter === "custom" && t.is_default) return false;
      if (statusFilter === "in_use" && !t.usage.inUse) return false;
      if (categoryFilter !== "ALL" && t.category !== categoryFilter) return false;
      if (q) {
        const matchesText =
          t.name.toLowerCase().includes(q) ||
          (t.category || "").toLowerCase().includes(q) ||
          (t.description || "").toLowerCase().includes(q);
        if (!matchesText) return false;
      }
      return true;
    });
  }, [enrichedTypes, searchQuery, statusFilter, categoryFilter]);

  const openAdd = () => {
    setEditingType(null);
    setNameInput("");
    setCategoryInput("General Products");
    setDescriptionInput("");
    setFormOpen(true);
  };

  const openEdit = (t: TenantMedicineType) => {
    setEditingType(t);
    setNameInput(t.name);
    setCategoryInput(t.category || "General Products");
    setDescriptionInput(t.description || "");
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (saving) return;

    if (!editingType || !editingType.is_default) {
      const check = validateTenantMedicineTypeInput(nameInput, types, editingType?.id);
      if (!check.valid) {
        toast.error(check.error || "Invalid medicine type name.");
        return;
      }
    }

    setSaving(true);
    try {
      if (editingType) {
        const patch: { name?: string; category?: string; description?: string } = {
          category: categoryInput,
          description: descriptionInput,
        };
        if (!editingType.is_default) {
          patch.name = nameInput.trim();
        }
        const { error } = await onUpdateType(editingType.id, patch);
        if (error) {
          toast.error(error);
          return;
        }
        toast.success(`Updated medicine type "${editingType.is_default ? editingType.name : nameInput.trim()}".`);
      } else {
        const { error } = await onCreateType({
          name: nameInput.trim(),
          category: categoryInput,
          description: descriptionInput,
        });
        if (error) {
          toast.error(error);
          return;
        }
        toast.success(`Added custom medicine type "${nameInput.trim()}".`);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (t: TenantMedicineType) => {
    const nextState = !t.is_active;
    const { error } = await onUpdateType(t.id, { is_active: nextState });
    if (error) {
      toast.error(error);
      return;
    }
    toast.success(
      nextState
        ? `Enabled "${t.name}" for new rack rules.`
        : `Disabled "${t.name}". Existing medicines & rules referencing it remain intact.`
    );
  };

  const handleDelete = async (t: TenantMedicineType & { usage: ReturnType<typeof getMedicineTypeUsage> }) => {
    if (t.is_default) {
      toast.error(`"${t.name}" is a predefined default type and cannot be deleted. Disable it instead.`);
      return;
    }
    if (t.usage.inUse) {
      toast.error(
        `Cannot delete "${t.name}": referenced by ${t.usage.medicineCount} medicine(s) and ${t.usage.ruleCount} rule(s). Disable it instead.`
      );
      return;
    }
    const { error } = await onDeleteType(t.id);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success(`Deleted unused custom type "${t.name}".`);
  };

  const inspectedUsage = useMemo(() => {
    if (!usageModalType) return null;
    return getMedicineTypeUsage(usageModalType.name, medicines, rules);
  }, [usageModalType, medicines, rules]);

  return (
    <div className="space-y-4 mt-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="shadow-xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Types</div>
            <div className="text-xl font-bold tabular-nums mt-0.5">{stats.total}</div>
          </CardContent>
        </Card>
        <Card className="shadow-xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">Active Types</div>
            <div className="text-xl font-bold tabular-nums text-emerald-600 mt-0.5">{stats.active}</div>
          </CardContent>
        </Card>
        <Card className="shadow-xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">Custom Shop Types</div>
            <div className="text-xl font-bold tabular-nums text-blue-600 mt-0.5">{stats.custom}</div>
          </CardContent>
        </Card>
        <Card className="shadow-xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">Disabled / Archived</div>
            <div className="text-xl font-bold tabular-nums text-amber-600 mt-0.5">{stats.inactive}</div>
          </CardContent>
        </Card>
      </div>

      {/* Header + Toolbar */}
      <Card className="shadow-xs">
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Tag className="h-4 w-4 text-primary" /> Medicine Target Types
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Configure shop-specific target types for rack rules. In-use or predefined types cannot be deleted — disable them to archive safely.
            </CardDescription>
          </div>
          <Button size="sm" onClick={openAdd} className="shrink-0 shadow-xs">
            <Plus className="h-4 w-4 mr-1.5" /> Add Custom Type
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search medicine types, categories, or descriptions..."
                className="pl-8 h-9 text-xs"
              />
            </div>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
              <SelectTrigger className="w-full md:w-44 h-9 text-xs">
                <SelectValue placeholder="Filter Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active Only</SelectItem>
                <SelectItem value="inactive">Disabled / Archived</SelectItem>
                <SelectItem value="custom">Custom Types Only</SelectItem>
                <SelectItem value="in_use">In Use Only</SelectItem>
              </SelectContent>
            </Select>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full md:w-48 h-9 text-xs">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                {availableCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block border rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow className="text-[11px] uppercase tracking-wider">
                  <TableHead>Medicine Type</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-center">Medicines</TableHead>
                  <TableHead>Rack Rules</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTypes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">
                      No medicine types match your current search or filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredTypes.map((t) => (
                    <TableRow key={t.id} className={!t.is_active ? "opacity-65 bg-muted/20" : undefined}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-foreground">{t.name}</span>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              t.is_default
                                ? "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-300"
                                : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300"
                            }`}
                          >
                            {t.is_default ? "Default" : "Custom"}
                          </Badge>
                        </div>
                        {t.description && (
                          <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{t.description}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[11px] font-medium">
                          {t.category || "General Products"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        <button
                          type="button"
                          onClick={() => setUsageModalType(t)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-muted/60 hover:bg-muted text-foreground transition-colors"
                          title="View medicines and rules using this type"
                        >
                          <Pill className="h-3 w-3 text-primary" />
                          <span className="tabular-nums">{t.usage.medicineCount}</span>
                        </button>
                      </TableCell>
                      <TableCell>
                        {t.usage.ruleCount === 0 ? (
                          <span className="text-xs text-muted-foreground">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {t.usage.rules.slice(0, 2).map((r) => (
                              <Badge key={r.id} variant="outline" className="text-[10px]">
                                <Layers className="h-2.5 w-2.5 mr-1 text-muted-foreground" />
                                {r.name}
                              </Badge>
                            ))}
                            {t.usage.ruleCount > 2 && (
                              <Badge variant="outline" className="text-[10px]">
                                +{t.usage.ruleCount - 2} more
                              </Badge>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="inline-flex items-center gap-2">
                          <Switch
                            checked={t.is_active}
                            onCheckedChange={() => handleToggleActive(t)}
                            aria-label={`Toggle ${t.name}`}
                          />
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              t.is_active
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                                : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
                            }`}
                          >
                            {t.is_active ? "Active" : "Disabled"}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => setUsageModalType(t)}
                            title="View associated medicines & rules"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEdit(t)}
                            title="Edit type"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={`h-7 w-7 ${
                              t.is_default || t.usage.inUse
                                ? "text-muted-foreground/40 cursor-not-allowed"
                                : "text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            }`}
                            onClick={() => handleDelete(t)}
                            title={
                              t.is_default
                                ? "Predefined type cannot be deleted (disable instead)"
                                : t.usage.inUse
                                  ? "Type is in use by medicines or rules (disable instead)"
                                  : "Delete unused custom type"
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile & Tablet Card View */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
            {filteredTypes.length === 0 ? (
              <div className="col-span-full text-center py-8 text-xs text-muted-foreground border rounded-lg">
                No medicine types match your current search or filters.
              </div>
            ) : (
              filteredTypes.map((t) => (
                <Card key={t.id} className={`shadow-2xs ${!t.is_active ? "opacity-65" : ""}`}>
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm">{t.name}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {t.is_default ? "Default" : "Custom"}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{t.category}</div>
                      </div>
                      <Switch
                        checked={t.is_active}
                        onCheckedChange={() => handleToggleActive(t)}
                        aria-label={`Toggle ${t.name}`}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1 border-t">
                      <button
                        type="button"
                        onClick={() => setUsageModalType(t)}
                        className="text-primary font-medium hover:underline"
                      >
                        {t.usage.medicineCount} med(s) • {t.usage.ruleCount} rule(s)
                      </button>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(t)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={`h-7 w-7 ${
                            t.is_default || t.usage.inUse ? "text-muted-foreground/40" : "text-rose-600"
                          }`}
                          onClick={() => handleDelete(t)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Add / Edit Medicine Type Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Tag className="h-4 w-4 text-primary" />
              {editingType ? `Edit Type: ${editingType.name}` : "Add Custom Medicine Type"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {editingType?.is_default
                ? "Predefined default types keep their core name; you can customize their category or notes."
                : "Create or update a shop-specific medicine target type for use in Rack Management rules."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Type Name *</Label>
              <Input
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                disabled={Boolean(editingType?.is_default)}
                placeholder="e.g. Surgical Gloves, Respules, Herbal"
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Category</Label>
              <Select value={categoryInput} onValueChange={setCategoryInput}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Description (Optional)</Label>
              <Input
                value={descriptionInput}
                onChange={(e) => setDescriptionInput(e.target.value)}
                placeholder="Notes on storage or packaging format"
                className="h-9 text-xs"
              />
            </div>

            {editingType?.is_default && (
              <div className="flex items-start gap-2 rounded-md bg-muted/50 p-2.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <span>Predefined types are protected across upgrades. Use the Active switch to disable without breaking existing medicines.</span>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : editingType ? "Save Changes" : "Add Type"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Usage Inspector Dialog (Medicines & Rules using this Type) */}
      <Dialog open={Boolean(usageModalType)} onOpenChange={(open) => !open && setUsageModalType(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Pill className="h-4 w-4 text-primary" />
              Usage for "{usageModalType?.name}"
            </DialogTitle>
            <DialogDescription className="text-xs">
              Associated inventory medicines and storage rules in this store.
            </DialogDescription>
          </DialogHeader>

          {inspectedUsage && (
            <div className="space-y-4 py-1">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Storage Rules ({inspectedUsage.ruleCount})
                </h4>
                {inspectedUsage.ruleCount === 0 ? (
                  <p className="text-xs text-muted-foreground">No rack rules target this type yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {inspectedUsage.rules.map((r) => (
                      <Badge key={r.id} variant="outline" className="text-xs">
                        {r.name} (Priority {r.priority})
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Medicines ({inspectedUsage.medicineCount})
                </h4>
                {inspectedUsage.medicineCount === 0 ? (
                  <p className="text-xs text-muted-foreground">No medicines currently use this type.</p>
                ) : (
                  <div className="border rounded-md divide-y max-h-60 overflow-y-auto">
                    {inspectedUsage.medicines.slice(0, 50).map((m) => (
                      <div key={m.id} className="px-3 py-2 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-foreground">{m.name}</div>
                          <div className="text-[11px] text-muted-foreground">
                            Batch: {m.batch} {m.code ? `• ${m.code}` : ""}
                          </div>
                        </div>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {m.rack || m.box_no ? [m.rack, m.box_no].filter(Boolean).join(" / ") : "Unassigned"}
                        </Badge>
                      </div>
                    ))}
                    {inspectedUsage.medicineCount > 50 && (
                      <div className="px-3 py-2 text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Showing first 50 of {inspectedUsage.medicineCount} medicines.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setUsageModalType(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
