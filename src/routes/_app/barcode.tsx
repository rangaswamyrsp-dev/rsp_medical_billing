import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  ScanBarcode, Printer, Search, Settings2, Sliders, CheckSquare,
  Square, Eye, RotateCcw, Sparkles, QrCode, Layers,
} from "lucide-react";
import { actions, useStore, type Medicine } from "@/lib/store";
import { useTenant } from "@/lib/tenant";
import { code128Layout } from "@/lib/code128";
import {
  LABEL_PRESETS,
  DEFAULT_BARCODE_LABEL_SETTINGS,
  type BarcodeLabelSettings,
  type LabelPresetKey,
  printBarcodeLabels,
  resolveLabelContent,
  saveBarcodeSettings,
} from "@/lib/barcode-settings";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { parsePackInfo } from "@/lib/medicine-units";
import { filterSearchMedicines } from "@/lib/barcode-scanner";
import { sb_searchMedicines } from "@/lib/medicines-supabase";

export const Route = createFileRoute("/_app/barcode")({
  head: () => ({
    meta: [
      { title: "Barcode & QR Labels · RSP Billing Software" },
      { name: "description", content: "Generate and print scannable Code 128 and QR code labels for medicines." },
    ],
  }),
  component: BarcodePage,
});

function BarcodeSVG({
  code,
  height = 44,
  fillHeight = false,
}: {
  code: string;
  height?: number;
  fillHeight?: boolean;
}) {
  const { mods, unit, quietWidth } = useMemo(() => code128Layout(code, 260), [code]);
  let x = quietWidth;
  return (
    <svg
      viewBox={`0 0 260 ${height}`}
      width="100%"
      height={fillHeight ? "100%" : height}
      preserveAspectRatio={fillHeight ? "none" : "xMidYMid meet"}
      xmlns="http://www.w3.org/2000/svg"
      shapeRendering="crispEdges"
      className={fillHeight ? "block w-full h-full" : undefined}
    >
      <rect x={0} y={0} width={260} height={height} fill="#ffffff" />
      {mods.map((m, i) => {
        const w = m.w * unit;
        const rect = m.solid ? <rect key={i} x={x} y={0} width={w} height={height} fill="#000000" /> : null;
        x += w;
        return rect;
      })}
    </svg>
  );
}

function BarcodePage() {
  const meds = useStore((s) => s.medicines);
  const printer = useStore((s) => s.printer);
  const tenant = useTenant();

  // Settings state (initialized from store printer.labelSettings)
  const [settings, setSettings] = useState<BarcodeLabelSettings>(() => {
    return printer.labelSettings || DEFAULT_BARCODE_LABEL_SETTINGS;
  });

  // Settings modal open
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Search & Filters
  const [q, setQ] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "in_stock" | "low_stock">("all");

  // Selection & Per-item quantities
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [itemQuantities, setItemQuantities] = useState<Record<string, number>>({});
  const [defaultCopies, setDefaultCopies] = useState<number>(1);

  // Keep settings synced with store if printer changes
  useEffect(() => {
    if (printer.labelSettings) {
      setSettings(printer.labelSettings);
    }
  }, [printer.labelSettings]);

  // Debounced Supabase fallback search for large inventories
  useEffect(() => {
    const raw = q.trim();
    if (raw.length < 2 || !tenant?.id) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { medicines: remoteMeds } = await sb_searchMedicines(tenant.id, raw);
        if (active && remoteMeds && remoteMeds.length > 0) {
          actions.mergeMedicines(remoteMeds);
        }
      } catch {}
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, tenant?.id]);

  // Filtered list using unified exact Medicine ID + partial Name/Batch/MFR search
  const filteredMeds = useMemo(() => {
    const textMatched = q.trim() ? filterSearchMedicines(meds, q) : meds;
    return textMatched.filter((m) => {
      if (stockFilter === "in_stock") return (m.stock ?? 0) > 0;
      if (stockFilter === "low_stock") return (m.stock ?? 0) <= 10;
      return true;
    });
  }, [meds, q, stockFilter]);

  // Update a single setting
  function updateSetting<K extends keyof BarcodeLabelSettings>(
    key: K,
    val: BarcodeLabelSettings[K]
  ) {
    setSettings((prev) => {
      const next = { ...prev, [key]: val };
      saveBarcodeSettings(next);
      actions.updatePrinter({ labelSettings: next });
      return next;
    });
  }

  // Handle preset change
  function applyPreset(presetKey: LabelPresetKey) {
    const meta = LABEL_PRESETS.find((p) => p.key === presetKey);
    if (!meta) return;

    setSettings((prev) => {
      const next: BarcodeLabelSettings = {
        ...prev,
        preset: presetKey,
        widthMm: meta.widthMm,
        heightMm: meta.heightMm,
        columns: meta.columns,
        gapMm: meta.gapMm,
        marginMm: meta.marginMm,
      };
      saveBarcodeSettings(next);
      actions.updatePrinter({ labelSettings: next });
      return next;
    });
  }

  // Selection helpers
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAll = () => {
    setSelectedIds(filteredMeds.map((m) => m.id));
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  // Set copies equal to each medicine's pack quantity (ignoring extra loose units)
  const matchCurrentStock = () => {
    if (selectedIds.length === 0) {
      toast.info("Select medicines first to match pack quantity");
      return;
    }
    const newQtys: Record<string, number> = { ...itemQuantities };
    selectedIds.forEach((id) => {
      const m = meds.find((x) => x.id === id);
      if (!m) return;
      const pInfo = parsePackInfo(m);
      const stockUnits = Math.max(0, Number(m.stock) || 0);
      const packs = pInfo.packSize > 1 ? Math.floor(stockUnits / pInfo.packSize) : stockUnits;
      newQtys[id] = packs;
    });
    setItemQuantities(newQtys);
    toast.success("Updated label copies to match pack quantities (excluding extra loose units)");
  };

  // Set uniform copies for all selected
  const applyDefaultCopies = (qty: number) => {
    setDefaultCopies(qty);
    const newQtys: Record<string, number> = { ...itemQuantities };
    selectedIds.forEach((id) => {
      newQtys[id] = qty;
    });
    setItemQuantities(newQtys);
  };

  // Execute print
  const handlePrint = () => {
    if (selectedIds.length === 0) {
      return toast.error("Please select at least one product to print labels");
    }

    const itemsToPrint = selectedIds
      .map((id) => {
        const medicine = meds.find((m) => m.id === id);
        if (!medicine) return null;
        const qty = itemQuantities[id] ?? defaultCopies;
        if (qty <= 0) return null;
        return { medicine, qty };
      })
      .filter(Boolean) as { medicine: Medicine; qty: number }[];

    if (itemsToPrint.length === 0) {
      return toast.error("Selected medicines have 0 pack copies to print");
    }

    const result = printBarcodeLabels(
      itemsToPrint,
      settings,
      printer.storeName || "RSP Medical",
      tenant.id || "T001"
    );

    if (result.error) {
      toast.error(result.error);
    } else {
      const totalLabels = itemsToPrint.reduce((s, it) => s + it.qty, 0);
      toast.success(`Preparing ${totalLabels} labels for printing…`);
    }
  };

  // Execute individual single-medicine print
  const handlePrintSingle = (medicine: Medicine) => {
    const qty = Math.max(1, itemQuantities[medicine.id] ?? defaultCopies);
    const result = printBarcodeLabels(
      [{ medicine, qty }],
      settings,
      printer.storeName || "RSP Medical",
      tenant.id || "T001"
    );
    if (result.error) {
      toast.error(result.error);
    } else {
      toast.success(`Printing ${qty} label${qty > 1 ? "s" : ""} for ${medicine.name} (${medicine.code || medicine.id})`);
    }
  };

  // Sample medicine for live preview
  const sampleMed: Medicine = meds[0] || {
    id: "M001",
    name: "ACARDIS",
    batch: "BATCH001",
    expiry: "2027-12",
    mrp: 106.87,
    stock: 120,
    company: "Cipla",
    pack: "10 Tab",
    code: "ACA0002",
  };

  const selectedPresetMeta = LABEL_PRESETS.find((p) => p.key === settings.preset);

  return (
    <div className="p-4 lg:p-6 space-y-5">
      {/* ── Top Header ──────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ScanBarcode className="h-6 w-6 text-primary" /> Barcode & QR Label Printing
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure label dimensions, customize printed fields, and print scannable Code 128 or QR labels on thermal rolls or A4 sticker sheets.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            className="gap-1.5 shadow-sm"
          >
            <Sliders className="h-4 w-4 text-primary" />
            <span>Label Settings</span>
            <Badge variant="secondary" className="text-[10px] ml-1 px-1.5 py-0">
              {settings.widthMm}×{settings.heightMm}mm
            </Badge>
          </Button>

          <Button
            size="sm"
            onClick={handlePrint}
            disabled={selectedIds.length === 0}
            className="gap-1.5 shadow-sm"
          >
            <Printer className="h-4 w-4" />
            <span>Print Labels</span>
            {selectedIds.length > 0 && (
              <Badge variant="outline" className="bg-primary-foreground/20 text-primary-foreground border-transparent text-[11px] ml-1">
                {selectedIds.reduce((sum, id) => sum + Math.max(0, itemQuantities[id] ?? defaultCopies), 0)}
              </Badge>
            )}
          </Button>
        </div>
      </div>

      {/* ── Active Preset Summary Strip ── */}
      <div className="bg-muted/40 border rounded-lg px-4 py-2.5 flex items-center justify-between flex-wrap gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">Current Format:</span>
          <Badge variant="outline" className="bg-background font-mono font-medium">
            {selectedPresetMeta?.name || `${settings.widthMm}×${settings.heightMm}mm`}
          </Badge>
          <span className="text-muted-foreground">•</span>
          <span className="text-muted-foreground">
            Type: <strong className="text-foreground uppercase">{settings.barcodeType}</strong>
          </span>
          <span className="text-muted-foreground">•</span>
          <span className="text-muted-foreground">
            Columns: <strong className="text-foreground">{settings.columns}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="text-primary hover:underline font-medium flex items-center gap-1"
        >
          Change layout or fields →
        </button>
      </div>

      {/* ── Controls & Filter Bar ── */}
      <Card className="p-4 space-y-3 shadow-sm border">
        <div className="flex items-center gap-3 flex-wrap">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9 h-9 text-sm"
              placeholder="Search by medicine name, batch, company, code…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          {/* Stock Filter */}
          <Select
            value={stockFilter}
            onValueChange={(v: any) => setStockFilter(v)}
          >
            <SelectTrigger className="w-36 h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Medicines</SelectItem>
              <SelectItem value="in_stock">In Stock Only</SelectItem>
              <SelectItem value="low_stock">Low Stock (≤10)</SelectItem>
            </SelectContent>
          </Select>

          {/* Default copies */}
          <div className="flex items-center gap-1.5">
            <Label className="text-xs text-muted-foreground whitespace-nowrap">Copies:</Label>
            <Input
              type="number"
              min={1}
              value={defaultCopies}
              onChange={(e) => applyDefaultCopies(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 h-9 text-center text-sm font-semibold"
            />
          </div>

          {/* Bulk actions */}
          <div className="flex items-center gap-1.5 ml-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={selectAll}
              className="h-9 text-xs gap-1"
            >
              <CheckSquare className="h-3.5 w-3.5" /> Select All ({filteredMeds.length})
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={clearSelection}
              disabled={selectedIds.length === 0}
              className="h-9 text-xs gap-1"
            >
              <Square className="h-3.5 w-3.5" /> Clear
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={matchCurrentStock}
              disabled={selectedIds.length === 0}
              className="h-9 text-xs gap-1"
              title="Set print copies to match pack quantity (excluding extra loose units)"
            >
              <Layers className="h-3.5 w-3.5" /> Match Qty (Packs)
            </Button>
          </div>
        </div>

        {/* Selected counter banner */}
        <div className="text-xs text-muted-foreground flex items-center justify-between pt-1 border-t">
          <div>
            Selected: <strong className="text-primary">{selectedIds.length}</strong> of {filteredMeds.length} items
          </div>
          <div>
            Total labels to print:{" "}
            <strong className="text-foreground font-semibold">
              {selectedIds.reduce((sum, id) => sum + Math.max(0, itemQuantities[id] ?? defaultCopies), 0)}
            </strong>
          </div>
        </div>
      </Card>

      {/* ── Medicines Cards Grid ── */}
      {filteredMeds.length === 0 ? (
        <Card className="p-12 text-center text-sm text-muted-foreground">
          <ScanBarcode className="h-10 w-10 mx-auto mb-2 opacity-30" />
          No medicines match your search. Adjust filters or add stock in Inventory.
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filteredMeds.map((m) => {
            const active = selectedIds.includes(m.id);
            const code = m.code || m.id;
            const currentQty = itemQuantities[m.id] ?? defaultCopies;
            const pInfo = parsePackInfo(m);
            const stockUnits = Math.max(0, Number(m.stock) || 0);
            const packs = pInfo.packSize > 1 ? Math.floor(stockUnits / pInfo.packSize) : stockUnits;
            const extra = pInfo.packSize > 1 ? stockUnits % pInfo.packSize : 0;

            return (
              <Card
                key={m.id}
                className={cn(
                  "p-3.5 flex flex-col justify-between transition-all border relative",
                  active
                    ? "ring-2 ring-primary border-primary bg-primary/5"
                    : "hover:bg-muted/30"
                )}
              >
                {/* Checkbox & Header */}
                <div
                  className="cursor-pointer"
                  onClick={() => toggleSelect(m.id)}
                >
                  <div className="flex items-start justify-between gap-1 mb-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate max-w-[80%]">
                      {settings.customStoreName.trim() || printer.storeName || "RSP Medical"}
                    </div>
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleSelect(m.id)}
                      className="h-4 w-4 rounded text-primary border-gray-300 cursor-pointer"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>

                  <div className="font-semibold text-xs leading-snug line-clamp-2 text-foreground min-h-[2rem]">
                    {m.name}
                  </div>
                </div>

                {/* Graphic Code Preview */}
                <div
                  className="my-2 bg-white rounded p-1.5 border border-muted cursor-pointer flex items-center justify-center min-h-[46px]"
                  onClick={() => toggleSelect(m.id)}
                >
                  {settings.barcodeType === "qr" ? (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                      <QrCode className="h-9 w-9 text-slate-900" />
                      <div className="text-[10px] leading-tight">
                        <div className="font-bold text-slate-800">{code}</div>
                        <div>QR Matrix</div>
                      </div>
                    </div>
                  ) : (
                    <BarcodeSVG code={code} height={36} />
                  )}
                </div>

                {/* Info & Quantity */}
                <div className="space-y-1.5 pt-1 border-t text-[11px]">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="font-mono">{code}</span>
                    <span className="font-bold text-foreground">₹{Number(m.mrp).toFixed(2)}</span>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{m.batch ? `B:${m.batch}` : "—"}</span>
                    <span>
                      Qty: <strong className="text-foreground">{packs}</strong>
                      {extra > 0 && (
                        <span className="text-[9px] text-emerald-600 font-bold ml-0.5">+{extra}</span>
                      )}
                    </span>
                  </div>

                  {/* Quantity Per Item & Individual Print */}
                  <div className="flex items-center justify-between pt-1 gap-1.5">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-muted-foreground">Copies:</span>
                      <Input
                        type="number"
                        min={0}
                        value={currentQty}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const v = Math.max(0, parseInt(e.target.value, 10) || 0);
                          setItemQuantities((prev) => ({ ...prev, [m.id]: v }));
                          if (!active) {
                            setSelectedIds((prev) => [...prev, m.id]);
                          }
                        }}
                        className="h-7 w-14 text-center text-xs font-semibold px-1"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[11px] gap-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePrintSingle(m);
                      }}
                      title={`Print label(s) for ${m.name} (${code})`}
                    >
                      <Printer className="h-3 w-3" /> Print
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Label Settings & Live Preview Dialog ─────────────────────────────── */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Sliders className="h-5 w-5 text-primary" /> Barcode & QR Label Printing Settings
            </DialogTitle>
            <DialogDescription>
              Select your label roll or A4 sticker sheet format and customize visible elements.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            {/* Left: Configuration Form */}
            <div className="space-y-4">
              {/* Preset Selector */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">1. Standard Label Sheet / Roll Preset</Label>
                <Select
                  value={settings.preset}
                  onValueChange={(v: LabelPresetKey) => applyPreset(v)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LABEL_PRESETS.map((p) => (
                      <SelectItem key={p.key} value={p.key}>
                        <div className="text-left">
                          <div className="font-medium text-xs">{p.name}</div>
                          <div className="text-[10px] text-muted-foreground">{p.description}</div>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Barcode Type */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">2. Barcode Format</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateSetting("barcodeType", "code128")}
                    className={cn(
                      "p-2.5 rounded-lg border text-left flex items-center gap-2 transition-colors",
                      settings.barcodeType === "code128"
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "hover:bg-muted"
                    )}
                  >
                    <ScanBarcode className="h-4 w-4" />
                    <div>
                      <div className="text-xs">Code 128 (1D)</div>
                      <div className="text-[10px] text-muted-foreground font-normal">Standard laser/camera scanner</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateSetting("barcodeType", "qr")}
                    className={cn(
                      "p-2.5 rounded-lg border text-left flex items-center gap-2 transition-colors",
                      settings.barcodeType === "qr"
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "hover:bg-muted"
                    )}
                  >
                    <QrCode className="h-4 w-4" />
                    <div>
                      <div className="text-xs">QR Code (2D)</div>
                      <div className="text-[10px] text-muted-foreground font-normal">Scannable by phone & 2D scanner</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Dimensions Customization */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">3. Dimensions & Layout (mm)</Label>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <span className="text-[10px] text-muted-foreground">Width (mm)</span>
                    <Input
                      type="number"
                      value={settings.widthMm}
                      onChange={(e) => updateSetting("widthMm", Math.max(20, Number(e.target.value) || 20))}
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground">Height (mm)</span>
                    <Input
                      type="number"
                      value={settings.heightMm}
                      onChange={(e) => updateSetting("heightMm", Math.max(15, Number(e.target.value) || 15))}
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground">Columns</span>
                    <Input
                      type="number"
                      min={1}
                      max={8}
                      value={settings.columns}
                      onChange={(e) => updateSetting("columns", Math.max(1, Number(e.target.value) || 1))}
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                </div>
              </div>

              {/* Custom Store Header & Font Size */}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 space-y-1.5">
                  <Label className="text-xs font-semibold">4. Medical Store Name</Label>
                  <Input
                    placeholder={printer.storeName || "RSP Medical Store"}
                    value={settings.customStoreName}
                    onChange={(e) => updateSetting("customStoreName", e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Text Size</Label>
                  <Select
                    value={settings.fontSize}
                    onValueChange={(v: "sm" | "md" | "lg") => updateSetting("fontSize", v)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sm">Compact</SelectItem>
                      <SelectItem value="md">Standard</SelectItem>
                      <SelectItem value="lg">Large</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Content Toggles — all 8 dynamic elements (Medicine ID mandatory) */}
              <div className="space-y-2 pt-1 border-t">
                <Label className="text-xs font-semibold">5. Elements to Print</Label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>Medical Store Name</span>
                    <Switch
                      checked={settings.showStoreName}
                      onCheckedChange={(v) => updateSetting("showStoreName", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border bg-muted/30 cursor-not-allowed" title="Medicine ID is mandatory for barcode identification">
                    <span className="flex items-center gap-1">
                      <span>Medicine ID</span>
                      <Badge variant="outline" className="text-[9px] px-1 py-0">Required</Badge>
                    </span>
                    <Switch checked={true} disabled />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>Medicine Name</span>
                    <Switch
                      checked={settings.showMedicineName}
                      onCheckedChange={(v) => updateSetting("showMedicineName", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>Batch Number</span>
                    <Switch
                      checked={settings.showBatch}
                      onCheckedChange={(v) => updateSetting("showBatch", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>Expiry Date</span>
                    <Switch
                      checked={settings.showExpiry}
                      onCheckedChange={(v) => updateSetting("showExpiry", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>MRP (₹)</span>
                    <Switch
                      checked={settings.showMrp}
                      onCheckedChange={(v) => updateSetting("showMrp", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>Pack Size</span>
                    <Switch
                      checked={settings.showPacking}
                      onCheckedChange={(v) => updateSetting("showPacking", v)}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded border hover:bg-muted/40 cursor-pointer">
                    <span>GST (%)</span>
                    <Switch
                      checked={settings.showGst}
                      onCheckedChange={(v) => updateSetting("showGst", v)}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  CODE128 encodes ONLY the Medicine ID. Disabled elements collapse cleanly so the barcode expands to fill remaining space.
                </p>
              </div>
            </div>

            {/* Right: Live 1:1 Label Preview matching actual print output */}
            {(() => {
              const previewContent = resolveLabelContent(
                sampleMed,
                { ...settings, showCodeText: true },
                printer.storeName || "RSP MEDICAL",
              );
              // Proportional mm-to-px scale (exact aspect ratio of widthMm × heightMm)
              const pxPerMm = Math.min(270 / Math.max(20, settings.widthMm), 165 / Math.max(15, settings.heightMm));
              const ptToPreviewPx = (pt: number) => `${(pt * 0.352778 * pxPerMm).toFixed(2)}px`;
              const padVPx = `${(Math.max(0.5, Math.min(1.5, settings.heightMm <= 18 ? 0.5 : (settings.marginMm || 1))) * pxPerMm).toFixed(1)}px`;
              const padHPx = `${(Math.max(0.8, Math.min(2.0, settings.widthMm <= 30 ? 0.8 : (settings.marginMm || 1.2))) * pxPerMm).toFixed(1)}px`;

              return (
                <div className="flex flex-col items-center justify-center p-4 bg-muted/30 border rounded-xl">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                    <Eye className="h-4 w-4 text-primary" /> Live 1:1 Label Preview
                  </div>

                  {/* Visual Label Box — exact proportional scale & 3-section dynamic flex layout */}
                  <div
                    className="bg-white text-black shadow-lg border border-gray-300 overflow-hidden transition-all flex flex-col items-center justify-between text-center"
                    style={{
                      width: `${(settings.widthMm * pxPerMm).toFixed(1)}px`,
                      height: `${(settings.heightMm * pxPerMm).toFixed(1)}px`,
                      padding: `${padVPx} ${padHPx}`,
                      gap: `${(0.3 * pxPerMm).toFixed(1)}px`,
                    }}
                  >
                    {/* TOP SECTION */}
                    {previewContent.hasTopSection && (
                      <div className="w-full flex flex-col items-center shrink-0" style={{ gap: `${(0.15 * pxPerMm).toFixed(1)}px` }}>
                        {previewContent.storeName && (
                          <div
                            className="w-full font-bold uppercase truncate leading-[1.08]"
                            style={{ fontSize: ptToPreviewPx(previewContent.storeFontPt), letterSpacing: "0.25px" }}
                            title={previewContent.storeName}
                          >
                            {previewContent.storeName}
                          </div>
                        )}
                        {previewContent.topMetaText && (
                          <div
                            className="w-full font-medium truncate leading-[1.08] text-gray-800"
                            style={{ fontSize: ptToPreviewPx(previewContent.metaFontPt) }}
                          >
                            {previewContent.topMetaText}
                          </div>
                        )}
                      </div>
                    )}

                    {/* MIDDLE SECTION: Large barcode expanding dynamically */}
                    <div className="w-full flex-1 min-h-0 flex items-center justify-center bg-white">
                      {settings.barcodeType === "qr" ? (
                        <QrCode className="h-full max-h-14 w-auto text-black" />
                      ) : (
                        <BarcodeSVG code={previewContent.medicineCode} height={64} fillHeight />
                      )}
                    </div>

                    {/* BOTTOM SECTION: Mandatory Medicine ID + optional Name & MRP/Pack/GST */}
                    <div className="w-full flex flex-col items-center shrink-0" style={{ gap: `${(0.15 * pxPerMm).toFixed(1)}px` }}>
                      <div
                        className="w-full font-mono font-bold truncate leading-[1.08]"
                        style={{ fontSize: ptToPreviewPx(previewContent.codeFontPt), letterSpacing: "0.5px" }}
                      >
                        {previewContent.medicineCode}
                      </div>
                      {previewContent.medicineName && (
                        <div
                          className="w-full font-bold uppercase truncate leading-[1.08]"
                          style={{ fontSize: ptToPreviewPx(previewContent.nameFontPt) }}
                          title={previewContent.medicineName}
                        >
                          {previewContent.medicineName}
                        </div>
                      )}
                      {previewContent.bottomMetaText && (
                        <div
                          className="w-full font-semibold truncate leading-[1.08] text-gray-900"
                          style={{ fontSize: ptToPreviewPx(previewContent.metaFontPt) }}
                        >
                          {previewContent.bottomMetaText}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-[11px] text-muted-foreground mt-4 text-center">
                    Dimensions: <strong>{settings.widthMm}mm × {settings.heightMm}mm</strong> ({settings.columns} across)
                  </div>
                </div>
              );
            })()}
          </div>

          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const def = DEFAULT_BARCODE_LABEL_SETTINGS;
                setSettings(def);
                saveBarcodeSettings(def);
                actions.updatePrinter({ labelSettings: def });
                toast.info("Reset to default 50×25mm retail roll");
              }}
            >
              Reset Defaults
            </Button>
            <Button size="sm" onClick={() => setSettingsOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
