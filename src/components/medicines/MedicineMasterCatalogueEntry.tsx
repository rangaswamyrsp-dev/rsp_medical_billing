import React, { useState, useEffect, useMemo, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Search,
  X,
  Pill,
  Loader2,
  Eye,
  EyeOff,
  Sparkles,
  Plus,
  Image as ImageIcon,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ShoppingCart,
  RotateCcw,
} from "lucide-react";
import type { CatalogueMedicine } from "@/lib/catalogue-supabase";
import {
  type ShopDataEntrySettings,
  searchCatalogueSmart,
  resolveCatalogueMrp,
  computeMedicineEntryStock,
  checkDuplicateBatch,
  validateMedicineEntrySettings,
  addOpeningStockMedicine,
} from "@/lib/data-entry-supabase";
import { actions, type Supplier } from "@/lib/store";
import { deduplicateSuppliers } from "@/lib/suppliers-supabase";
import { calculatePurchaseLine } from "@/lib/purchase-calc";
import { parseNumericPack, isDosageFormKeyword } from "@/lib/medicine-units";
import { ExpiryMonthYearPicker } from "./ExpiryMonthYearPicker";
import { AddSupplierDialog } from "./AddSupplierDialog";
import type { Medicine } from "@/data/medicines";
import { toast } from "sonner";

interface MedicineMasterCatalogueEntryProps {
  tenantId: string;
  actor?: { id: string; name: string };
  settings: ShopDataEntrySettings;
  suppliers: Supplier[];
  existingMedicines: Medicine[];
  onMedicineAdded?: (med: Medicine) => void;
}

/**
 * Highlights only matching query text with a clean yellow background.
 */
export function highlightSearchMatch(text: string, rawQuery: string): React.ReactNode {
  if (!text) return text;
  const cleanQ = rawQuery.trim();
  if (!cleanQ) return text;

  const lowerText = text.toLowerCase();
  const lowerQ = cleanQ.toLowerCase();

  const exactIdx = lowerText.indexOf(lowerQ);
  if (exactIdx !== -1) {
    return (
      <>
        {text.slice(0, exactIdx)}
        <mark className="bg-yellow-200 text-slate-950 font-semibold px-0.5 rounded-xs">
          {text.slice(exactIdx, exactIdx + cleanQ.length)}
        </mark>
        {text.slice(exactIdx + cleanQ.length)}
      </>
    );
  }

  const tokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2);
  for (const tok of tokens) {
    const tIdx = lowerText.indexOf(tok.toLowerCase());
    if (tIdx !== -1) {
      return (
        <>
          {text.slice(0, tIdx)}
          <mark className="bg-yellow-200 text-slate-950 font-semibold px-0.5 rounded-xs">
            {text.slice(tIdx, tIdx + tok.length)}
          </mark>
          {text.slice(tIdx + tok.length)}
        </>
      );
    }
  }

  return text;
}

function CatalogueThumbnail({
  src,
  alt,
  size = "sm",
}: {
  src?: string | null;
  alt: string;
  size?: "sm" | "md";
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cls =
    size === "md"
      ? "h-11 w-11 rounded-lg border bg-white object-contain shrink-0"
      : "h-9 w-9 rounded-lg border bg-white object-contain shrink-0";

  if (!src || failed) {
    return (
      <div
        className={`${size === "md" ? "h-11 w-11" : "h-9 w-9"
          } rounded-lg border bg-slate-50 text-emerald-600 flex items-center justify-center shrink-0`}
      >
        <Pill className={size === "md" ? "h-5 w-5" : "h-4 w-4"} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={cls}
    />
  );
}

export function MedicineMasterCatalogueEntry({
  tenantId,
  actor,
  settings,
  suppliers,
  existingMedicines,
  onMedicineAdded,
}: MedicineMasterCatalogueEntryProps) {
  // ── Top Persistent Purchase Details Header State ────────────────────────────
  const [purchaseSupplierId, setPurchaseSupplierId] = useState("");
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [addSupplierOpen, setAddSupplierOpen] = useState(false);
  const [localCreatedSuppliers, setLocalCreatedSuppliers] = useState<Supplier[]>([]);
  const [purchaseInvoiceNo, setPurchaseInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [activePurchaseId, setActivePurchaseId] = useState<string | null>(null);
  const [activePurchaseItemsCount, setActivePurchaseItemsCount] = useState(0);

  // Dynamically load active tenant suppliers on mount / tenant change
  useEffect(() => {
    const cleanTid = tenantId?.trim();
    if (!cleanTid) return;
    let active = true;
    setLoadingSuppliers(true);
    Promise.resolve(actions.syncSuppliers(cleanTid))
      .catch(() => [])
      .finally(() => {
        if (active) setLoadingSuppliers(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const uniqueSuppliers = useMemo(
    () => deduplicateSuppliers([...suppliers, ...localCreatedSuppliers]),
    [suppliers, localCreatedSuppliers]
  );

  const selectedSupplier = useMemo(
    () => uniqueSuppliers.find((s) => s.id === purchaseSupplierId) || null,
    [uniqueSuppliers, purchaseSupplierId]
  );

  // ── Smart Catalogue Search State ───────────────────────────────────────────
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<CatalogueMedicine[]>([]);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [bestMatchType, setBestMatchType] = useState<"exact" | "prefix" | "partial" | "fuzzy" | null>(null);
  const [bestMatchReason, setBestMatchReason] = useState<"Exact Match" | "Best Match" | "Did you mean?" | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  // ── Selected Medicine & Entry Section State ────────────────────────────────
  const [selectedMed, setSelectedMed] = useState<CatalogueMedicine | null>(null);
  const [isSectionVisible, setIsSectionVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const searchSeqRef = useRef(0);
  const suggestionListRef = useRef<HTMLDivElement | null>(null);

  // Entry form state (populated on click/Enter selection; never modifies global catalogue)
  const [name, setName] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [composition, setComposition] = useState("");
  const [strength, setStrength] = useState("");
  const [dosageForm, setDosageForm] = useState("");
  const [medicineType, setMedicineType] = useState("");
  const [packSize, setPackSize] = useState("");
  const [packUnit, setPackUnit] = useState("");
  const [hsn, setHsn] = useState("30049099");
  const [gst, setGst] = useState("5");
  const [batch, setBatch] = useState("");
  const [expiry, setExpiry] = useState(""); // Canonical YYYY-MM
  const [purchaseRate, setPurchaseRate] = useState("");
  const [mrp, setMrp] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [extraQty, setExtraQty] = useState("0");
  const [imageLink, setImageLink] = useState("");
  const [customCategory, setCustomCategory] = useState("Branded");

  // Reset activePurchaseId only when user starts a different invoice/supplier/date
  const handlePurchaseSupplierSelect = (nextVal: string) => {
    if (nextVal === "__add_new__") {
      setAddSupplierOpen(true);
      return;
    }
    setPurchaseSupplierId(nextVal);
    setActivePurchaseId(null);
    setActivePurchaseItemsCount(0);
  };

  const handleSupplierCreated = async (newSupplier: Supplier) => {
    setLocalCreatedSuppliers((prev) =>
      deduplicateSuppliers([newSupplier, ...prev])
    );
    setPurchaseSupplierId(newSupplier.id);
    setActivePurchaseId(null);
    setActivePurchaseItemsCount(0);
    if (tenantId?.trim()) {
      setLoadingSuppliers(true);
      try {
        await actions.syncSuppliers(tenantId.trim());
      } finally {
        setLoadingSuppliers(false);
      }
    }
  };

  const handlePurchaseInvoiceChange = (nextVal: string) => {
    setPurchaseInvoiceNo(nextVal);
    setActivePurchaseId(null);
    setActivePurchaseItemsCount(0);
  };

  const handlePurchaseDateChange = (nextVal: string) => {
    setPurchaseDate(nextVal);
    setActivePurchaseId(null);
    setActivePurchaseItemsCount(0);
  };

  const handleStartNewPurchase = () => {
    setPurchaseSupplierId("");
    setPurchaseInvoiceNo("");
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setActivePurchaseId(null);
    setActivePurchaseItemsCount(0);
  };

  // Debounced smart catalogue search (280ms) with stale-response protection
  useEffect(() => {
    const q = catalogueQuery.trim();
    const requestSeq = ++searchSeqRef.current;

    if (!q) {
      setResults([]);
      setSuggestion(null);
      setBestMatchType(null);
      setBestMatchReason(null);
      setHasSearched(false);
      setShowResults(false);
      setHighlightedIndex(-1);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchCatalogueSmart(q, 20);
        if (searchSeqRef.current !== requestSeq) return;
        setResults(res.results);
        setSuggestion(res.suggestion);
        setBestMatchType(res.bestMatchType);
        setBestMatchReason(res.bestMatchReason);
        setHasSearched(true);
        setShowResults(true);
        setHighlightedIndex(res.results.length > 0 ? 0 : -1);
      } finally {
        if (searchSeqRef.current === requestSeq) {
          setSearching(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
    };
  }, [catalogueQuery]);

  // Keep highlighted option visible when using ArrowUp/ArrowDown
  useEffect(() => {
    if (highlightedIndex < 0 || !suggestionListRef.current) return;
    const activeEl = suggestionListRef.current.querySelector(
      `[data-suggestion-idx="${highlightedIndex}"]`
    ) as HTMLElement | null;
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex]);

  const handleSelectCatalogueMedicine = (med: CatalogueMedicine) => {
    const catalogueMrp = resolveCatalogueMrp(med);
    setSelectedMed(med);
    setIsSectionVisible(true);

    setName(med.brand_name || "");
    setManufacturer(med.manufacturer || med.marketing_company || med.company_name || "");
    setComposition(med.drug_composition || "");
    setStrength(med.strength || "");
    setDosageForm(med.dosage_form || "");
    setMedicineType(med.types || med.dosage_form || "");
    const parsedCatPack = parseNumericPack(med.pack_size, { allowLegacyCompound: true });
    setPackSize(parsedCatPack !== undefined ? String(parsedCatPack) : "");
    const cleanCatUnit = (med.pack_unit || "").trim();
    setPackUnit(cleanCatUnit && !isDosageFormKeyword(cleanCatUnit) ? cleanCatUnit : (med.strength || ""));
    setHsn("30049099");
    setGst("5");
    setBatch("");
    setExpiry("");
    // Prefill Shop MRP from actual catalogue mrp_inr when valid; empty when missing (never fabricate!)
    setMrp(catalogueMrp !== null ? catalogueMrp.toFixed(2) : "");
    setPurchaseRate("");
    setQuantity("1");
    setExtraQty("0");
    setImageLink(med.image_link || "");
    const catLower = (med.ethical_generic_classification || med.types || "").toLowerCase();
    setCustomCategory(
      catLower.includes("generic") ? "Generic" : catLower.includes("local") ? "Local" : "Branded"
    );

    setShowResults(false);
    setHighlightedIndex(-1);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (showResults) {
        e.preventDefault();
        setShowResults(false);
        setHighlightedIndex(-1);
      }
      return;
    }

    if (!showResults || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlightedIndex >= 0 && results[highlightedIndex]) {
        handleSelectCatalogueMedicine(results[highlightedIndex]);
      }
    }
  };

  const handleClearSelection = () => {
    setSelectedMed(null);
    setIsSectionVisible(false);
  };

  // Stock unit calculation: Total Stock Units = (Qty Packs * PackSize) + Extra Units
  const stockBreakdown = useMemo(() => {
    const qtyNum = Number(quantity) || 0;
    const extraNum = settings.show_extra_qty ? Number(extraQty) || 0 : 0;
    return computeMedicineEntryStock(
      qtyNum,
      packSize || selectedMed?.pack_size || "10's",
      extraNum,
      dosageForm || medicineType || selectedMed?.dosage_form || selectedMed?.types
    );
  }, [quantity, extraQty, packSize, dosageForm, medicineType, selectedMed, settings.show_extra_qty]);

  const duplicateBatch = useMemo(() => {
    return checkDuplicateBatch(existingMedicines, name, batch);
  }, [existingMedicines, name, batch]);

  const catalogueMrpValue = useMemo(() => resolveCatalogueMrp(selectedMed), [selectedMed]);

  const handleAddMedicineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMed) return;

    // Validate top Purchase Details
    if (settings.show_supplier && settings.require_supplier && !selectedSupplier) {
      toast.error("Please select a Supplier in Purchase Details.");
      return;
    }
    const invoiceRequired =
      settings.show_invoice_no &&
      (settings.require_invoice_no || Boolean(selectedSupplier));
    if (invoiceRequired && !purchaseInvoiceNo.trim()) {
      toast.error("Please enter Invoice Number in Purchase Details.");
      return;
    }

    const mrpEditableVisible = settings.show_mrp && settings.edit_mrp;
    const expiryEditableVisible = settings.show_expiry && settings.edit_expiry;

    if (expiryEditableVisible && settings.require_expiry && !expiry.trim()) {
      toast.error("Please select Expiry Month and Year.");
      return;
    }

    const effectiveMrpForValidation = mrpEditableVisible
      ? mrp
      : catalogueMrpValue !== null
        ? String(catalogueMrpValue)
        : "";

    const effectiveExpiryForValidation = expiryEditableVisible
      ? expiry.trim()
      : `${new Date().getFullYear() + 2}-12`;

    const validationErr = validateMedicineEntrySettings(settings, {
      name,
      manufacturer,
      composition,
      strength,
      dosageForm,
      medicineType,
      packSize,
      packUnit,
      hsn,
      gst,
      supplier: selectedSupplier?.name || "",
      invoiceNo: purchaseInvoiceNo,
      batch,
      expiry: effectiveExpiryForValidation,
      purchaseRate,
      mrp: effectiveMrpForValidation,
      quantity,
      extraQty,
      imageLink,
    });
    if (validationErr) {
      toast.error(validationErr);
      return;
    }

    if (duplicateBatch) {
      toast.error(`Batch "${batch.trim()}" already exists for "${name.trim()}".`);
      return;
    }

    const mrpNum = mrpEditableVisible
      ? Number(mrp) || 0
      : catalogueMrpValue !== null
        ? catalogueMrpValue
        : 0;
    if (settings.show_mrp && settings.require_mrp && mrpNum <= 0) {
      toast.error("MRP is unavailable in catalogue. Enable MRP editing in Settings to enter shop MRP.");
      return;
    }

    const pRateNum =
      settings.show_cost && settings.edit_cost ? Number(purchaseRate) || 0 : 0;
    const gstNum = settings.show_gst ? Number(gst) || 0 : 5;

    const effectiveBatch =
      settings.show_batch && settings.edit_batch
        ? batch.trim() || `OP-${Date.now().toString().slice(-6)}`
        : `OP-${Date.now().toString().slice(-6)}`;

    const matchedSupplier = selectedSupplier;
    const resolvedSupplierName = matchedSupplier
      ? matchedSupplier.name
      : "Opening Stock";

    const packsQty = Math.max(1, Math.floor(Number(quantity) || 1));
    const looseExtra = settings.show_extra_qty ? Math.max(0, Math.floor(Number(extraQty) || 0)) : 0;
    const finalTotalUnits =
      stockBreakdown.totalUnits > 0
        ? stockBreakdown.totalUnits
        : packsQty * stockBreakdown.packSize + looseExtra;

    setSubmitting(true);
    try {
      // 1. Save batch into Shop Inventory (`public.medicines`) — never modifies global catalogue!
      const res = await addOpeningStockMedicine(
        tenantId,
        {
          catalogue_id: selectedMed.medicine_id,
          name: name.trim(),
          manufacturer: manufacturer.trim(),
          drug_composition: composition.trim(),
          strength: strength.trim(),
          type: (medicineType || dosageForm || "").trim(),
          category: customCategory,
          hsn: hsn.trim() || undefined,
          pack: packSize.trim() ? parseInt(packSize.replace(/[^0-9]/g, ""), 10) || undefined : undefined,
          pack_unit: packUnit.trim() || undefined,
          supplier: resolvedSupplierName,
          supplierId: matchedSupplier ? matchedSupplier.id : undefined,
          invoiceNo: purchaseInvoiceNo.trim() || undefined,
          batch: effectiveBatch,
          expiry: effectiveExpiryForValidation,
          cost: pRateNum,
          mrp: mrpNum,
          stock: packsQty,
          extra_qty: looseExtra,
          totalUnits: finalTotalUnits,
          gst: gstNum,
          skipAutoStorage: true,
        },
        actor
      );

      if (!res.success || !res.medicine) {
        toast.error(res.error || "Failed to add medicine to inventory.");
        return;
      }

      const createdMed = res.medicine;

      // 2. Record under shared Purchase Header (`public.purchases` + `public.purchase_items`)
      // whenever an Invoice Number or Registered Supplier is specified, without double-adding stock!
      if (purchaseInvoiceNo.trim() || matchedSupplier) {
        const effectiveInv = purchaseInvoiceNo.trim() || `OP-${purchaseDate}`;
        const lineCalc = calculatePurchaseLine({
          name: createdMed.name,
          batch: createdMed.batch,
          expiry: createdMed.expiry,
          stockUnits: createdMed.stock,
          rate: pRateNum,
          gst: gstNum,
          mrp: mrpNum,
          pack: createdMed.pack,
          packSize: stockBreakdown.packSize,
          unit: createdMed.units || "",
        });

        const purchaseRes = await actions.upsertPurchaseItemFromMedicineMaster(
          {
            purchaseId: activePurchaseId,
            date: purchaseDate || new Date().toISOString().slice(0, 10),
            supplier: resolvedSupplierName,
            supplierId: matchedSupplier?.id,
            invoiceNo: effectiveInv,
            lineTotal: lineCalc.lineTotal,
            item: {
              name: createdMed.name,
              batch: createdMed.batch,
              qty: createdMed.stock,
              extraQty: looseExtra,
              packSize: stockBreakdown.packSize,
              rate: pRateNum,
              gst: gstNum,
              mrp: mrpNum,
              expiry: createdMed.expiry,
              pack: createdMed.pack,
              units: createdMed.units,
              medicineId: createdMed.id,
              code: createdMed.code,
            },
          },
          actor
        );

        if (purchaseRes?.purchase) {
          setActivePurchaseId(purchaseRes.purchase.id);
          setActivePurchaseItemsCount(purchaseRes.purchase.items?.length || activePurchaseItemsCount + 1);
        }
        if (purchaseRes?.error) {
          toast.warning(`Medicine saved to inventory, but purchase record warning: ${purchaseRes.error}`);
        }
      }

      toast.success(
        `Added ${createdMed.name} (${packsQty} packs${looseExtra > 0 ? ` + ${looseExtra} extra` : ""
        } = ${createdMed.stock} total units)${createdMed.code ? ` · ID: ${createdMed.code}` : ""
        }`
      );

      onMedicineAdded?.(createdMed);
      // Clear selected medicine & collapse entry form; keep Supplier, Invoice & Purchase Date intact!
      setSelectedMed(null);
      setIsSectionVisible(false);
      setCatalogueQuery("");
      setResults([]);
      setShowResults(false);
      setHighlightedIndex(-1);
    } finally {
      setSubmitting(false);
    }
  };

  // Visibility helper: strictly Show ON && Editable ON
  const showField = (showFlag: boolean, editFlag: boolean) => Boolean(showFlag && editFlag);

  const hasAnyEditableField =
    showField(settings.show_name, settings.edit_name) ||
    showField(settings.show_manufacturer, settings.edit_manufacturer) ||
    showField(settings.show_composition, settings.edit_composition) ||
    showField(settings.show_strength, settings.edit_strength) ||
    showField(settings.show_dosage_form, settings.edit_dosage_form) ||
    showField(settings.show_type, settings.edit_type) ||
    showField(settings.show_pack, settings.edit_pack) ||
    showField(settings.show_pack_unit, settings.edit_pack_unit) ||
    showField(settings.show_hsn, settings.edit_hsn) ||
    showField(settings.show_gst, settings.edit_gst) ||
    showField(settings.show_batch, settings.edit_batch) ||
    showField(settings.show_expiry, settings.edit_expiry) ||
    showField(settings.show_cost, settings.edit_cost) ||
    showField(settings.show_mrp, settings.edit_mrp) ||
    showField(settings.show_quantity, settings.edit_quantity) ||
    showField(settings.show_extra_qty, settings.edit_extra_qty) ||
    showField(settings.show_image, settings.edit_image);

  const displayMfr =
    selectedMed?.manufacturer ||
    selectedMed?.marketing_company ||
    selectedMed?.company_name ||
    null;

  return (
    <div className="space-y-3">
      {/* ── SECTION A: PURCHASE DETAILS HEADER (Matches Reference Screenshot) ── */}
      <Card className="p-3.5 border shadow-2xs bg-card">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3.5">
          {/* Heading & Status */}
          <div className="flex items-start gap-2.5 lg:w-64 shrink-0">
            <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-900">
              <ShoppingCart className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-sm font-bold text-foreground">Purchase Details</h2>
                {activePurchaseId && activePurchaseItemsCount > 0 && (
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                    {activePurchaseItemsCount} item{activePurchaseItemsCount === 1 ? "" : "s"} saved
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                All medicines will be added under this supplier &amp; invoice
              </p>
            </div>
          </div>

          {/* Horizontal Supplier, Invoice Number, Purchase Date Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-0">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <Label className="text-[11px] font-semibold text-foreground">
                  Supplier <span className="text-rose-500">*</span>
                </Label>
                {loadingSuppliers && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" /> Loading...
                  </span>
                )}
              </div>
              <select
                aria-label="Supplier"
                value={purchaseSupplierId}
                onChange={(e) => handlePurchaseSupplierSelect(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {loadingSuppliers ? (
                  <option value="">Loading suppliers...</option>
                ) : uniqueSuppliers.length === 0 ? (
                  <option value="">No suppliers found</option>
                ) : (
                  <option value="">Select Supplier...</option>
                )}
                {uniqueSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.gstin ? ` (${s.gstin})` : ""}
                  </option>
                ))}
                <option value="__add_new__" className="font-semibold text-blue-600">
                  + Add New Supplier
                </option>
              </select>
            </div>

            {settings.show_invoice_no && (
              <div className="space-y-1 min-w-0">
                <Label className="text-[11px] font-semibold text-foreground">
                  Invoice Number{" "}
                  {(settings.require_invoice_no || Boolean(selectedSupplier)) && (
                    <span className="text-rose-500">*</span>
                  )}
                </Label>
                <Input
                  aria-label="Invoice Number"
                  value={purchaseInvoiceNo}
                  onChange={(e) => handlePurchaseInvoiceChange(e.target.value)}
                  placeholder="e.g. INV-2026-001"
                  className="h-9 text-xs bg-background"
                />
              </div>
            )}

            <div className="space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <Label className="text-[11px] font-semibold text-foreground">
                  Purchase Date <span className="text-rose-500">*</span>
                </Label>
                {activePurchaseId && (
                  <button
                    type="button"
                    onClick={handleStartNewPurchase}
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-600 hover:underline"
                    title="Reset fields to start a new purchase invoice"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> New Purchase
                  </button>
                )}
              </div>
              <Input
                type="date"
                aria-label="Purchase Date"
                value={purchaseDate}
                onChange={(e) => handlePurchaseDateChange(e.target.value)}
                className="h-9 text-xs bg-background"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* ── SECTION B: MEDICINE CATALOGUE SEARCH BAR & SUGGESTIONS ── */}
      <Card className="p-3 border border-emerald-500/30 bg-card shadow-2xs space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600 pointer-events-none" />
            <Input
              role="combobox"
              aria-expanded={showResults}
              aria-autocomplete="list"
              aria-controls="medicine-catalogue-suggestions"
              aria-label="Search Medicine Catalogue"
              className="w-full pl-9 pr-9 h-10 text-xs sm:text-sm rounded-lg border-emerald-500/40 focus-visible:ring-emerald-500/30 bg-background"
              placeholder="Search Medicine Catalogue (name, composition, manufacturer, strength, dosage form, Medicine ID)..."
              value={catalogueQuery}
              onChange={(e) => setCatalogueQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => {
                if (results.length > 0) setShowResults(true);
              }}
            />
            {searching ? (
              <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : catalogueQuery ? (
              <button
                type="button"
                aria-label="Clear catalogue search"
                onClick={() => {
                  setCatalogueQuery("");
                  setResults([]);
                  setSuggestion(null);
                  setShowResults(false);
                  setHighlightedIndex(-1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {(hasSearched || results.length > 0) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowResults((prev) => !prev)}
              className="h-10 sm:h-9 text-xs gap-1.5 shrink-0 w-full sm:w-auto"
            >
              {showResults ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" /> Hide Suggestions ({results.length})
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" /> Show Suggestions ({results.length})
                </>
              )}
            </Button>
          )}
        </div>

        {/* Spelling Correction Hint */}
        {suggestion && showResults && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <Sparkles className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>Did you mean:</span>
            <button
              type="button"
              onClick={() => setCatalogueQuery(suggestion)}
              className="font-semibold underline underline-offset-2 text-amber-800 hover:text-amber-950"
            >
              {suggestion}
            </button>
            <span className="text-[11px] text-amber-700/90">
              (Closest suggestions shown below — click a row to select)
            </span>
          </div>
        )}

        {/* Clickable & Touch-Friendly Suggestion Rows (NO Select button) */}
        {showResults && (
          <div
            id="medicine-catalogue-suggestions"
            ref={suggestionListRef}
            role="listbox"
            className="border rounded-lg divide-y max-h-80 overflow-y-auto bg-background overscroll-contain"
          >
            {results.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                No catalogue medicines matched &ldquo;{catalogueQuery.trim()}&rdquo;. Check spelling or use <strong>+ Add Medicine</strong> to add manually.
              </div>
            ) : (
              results.map((item, idx) => {
                const isBestRow = idx === 0 && bestMatchReason !== null;
                const isKeyboardHighlighted = idx === highlightedIndex;
                const itemMrp = resolveCatalogueMrp(item);
                const mfrDisplay = item.manufacturer || item.marketing_company || item.company_name;

                return (
                  <button
                    key={item.medicine_id || `${item.brand_name}-${item.strength}-${item.pack_size}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isKeyboardHighlighted}
                    data-suggestion-idx={idx}
                    onClick={() => handleSelectCatalogueMedicine(item)}
                    className={`w-full text-left px-3 py-2.5 min-h-[52px] flex items-start justify-between gap-2.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isKeyboardHighlighted
                      ? "bg-blue-50/90 dark:bg-blue-950/40"
                      : "hover:bg-muted/50 active:bg-muted"
                      } ${isBestRow
                        ? bestMatchType === "fuzzy"
                          ? "border-l-4 border-l-amber-500"
                          : "border-l-4 border-l-blue-600"
                        : ""
                      }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <CatalogueThumbnail src={item.image_link} alt={item.brand_name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-semibold text-foreground break-words">
                            {highlightSearchMatch(item.brand_name, catalogueQuery)}
                          </span>

                          {isBestRow && (
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-1.5 py-0 font-semibold ${bestMatchType === "fuzzy"
                                ? "border-amber-300 bg-amber-50 text-amber-800"
                                : "border-blue-300 bg-blue-50 text-blue-700"
                                }`}
                            >
                              {bestMatchReason}
                            </Badge>
                          )}

                          {item.strength && (
                            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                              {highlightSearchMatch(item.strength, catalogueQuery)}
                            </Badge>
                          )}

                          {item.dosage_form && (
                            <span className="text-[11px] text-muted-foreground">
                              {highlightSearchMatch(item.dosage_form, catalogueQuery)}
                            </span>
                          )}

                          {item.medicine_id && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              #{highlightSearchMatch(item.medicine_id, catalogueQuery)}
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {mfrDisplay && (
                            <span className="truncate max-w-full">
                              MFR: {highlightSearchMatch(mfrDisplay, catalogueQuery)}
                            </span>
                          )}
                          {item.drug_composition && (
                            <span className="truncate max-w-full">
                              · {highlightSearchMatch(item.drug_composition, catalogueQuery)}
                            </span>
                          )}
                          {item.pack_size && (
                            <span>
                              · Pack: {item.pack_size}
                              {item.pack_unit ? ` (${item.pack_unit})` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {itemMrp !== null && (
                      <div className="text-right shrink-0 pl-2">
                        <span className="text-[10px] uppercase text-muted-foreground block">
                          Cat. MRP
                        </span>
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          ₹{itemMrp.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </Card>

      {/* ── SECTION C: SELECTED MEDICINE SUMMARY (Compact Suggestion Style) & ENTRY FORM ── */}
      {selectedMed && !isSectionVisible && (
        <Card className="px-3.5 py-2.5 border border-blue-200 bg-blue-50/40 dark:bg-blue-950/20 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <Pill className="h-4 w-4 text-blue-600 shrink-0" />
            <span className="font-semibold text-foreground truncate">
              {selectedMed.brand_name}
            </span>
            {selectedMed.strength && (
              <span className="text-muted-foreground">· {selectedMed.strength}</span>
            )}
            <span className="text-muted-foreground hidden sm:inline">
              (Medicine Entry Section hidden)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsSectionVisible(true)}
              className="h-7.5 text-xs gap-1 bg-background"
            >
              <ChevronDown className="h-3.5 w-3.5" /> Show Section
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearSelection}
              className="h-7.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Clear
            </Button>
          </div>
        </Card>
      )}

      {selectedMed && isSectionVisible && (
        <Card className="border border-blue-200/80 bg-card shadow-2xs">
          {/* ── Compact Suggestion-Style Selected Medicine Header (NO 6 large boxes, NO Location Pending) ── */}
          <div className="px-3.5 py-3 border-b bg-slate-50/60 dark:bg-slate-900/30">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <CatalogueThumbnail
                  src={imageLink || selectedMed.image_link}
                  alt={selectedMed.brand_name}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-sm sm:text-base font-bold text-foreground break-words">
                      {selectedMed.brand_name}
                    </h2>
                    {selectedMed.strength && (
                      <Badge variant="secondary" className="text-[11px] font-semibold px-1.5 py-0">
                        {selectedMed.strength}
                      </Badge>
                    )}
                    {selectedMed.dosage_form && (
                      <Badge variant="outline" className="text-[11px] bg-background px-1.5 py-0">
                        {selectedMed.dosage_form}
                      </Badge>
                    )}
                    {selectedMed.types && selectedMed.types !== selectedMed.dosage_form && (
                      <span className="text-[11px] text-muted-foreground">
                        {selectedMed.types}
                      </span>
                    )}
                    {selectedMed.ethical_generic_classification && (
                      <Badge
                        className={`text-[10px] font-semibold px-1.5 py-0 ${selectedMed.ethical_generic_classification
                          .toLowerCase()
                          .includes("generic")
                          ? "bg-amber-100 text-amber-800 hover:bg-amber-100"
                          : "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                          }`}
                      >
                        {selectedMed.ethical_generic_classification}
                      </Badge>
                    )}
                    {selectedMed.medicine_id && (
                      <span className="text-[10px] font-mono text-muted-foreground">
                        #{selectedMed.medicine_id}
                      </span>
                    )}
                  </div>

                  {/* Line 2: Compact inline catalogue metadata + Catalogue MRP */}
                  <div className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {displayMfr && (
                      <span>
                        <strong className="font-medium text-foreground/80">MFR:</strong>{" "}
                        {displayMfr}
                      </span>
                    )}
                    {selectedMed.drug_composition && (
                      <span>· {selectedMed.drug_composition}</span>
                    )}
                    {selectedMed.pack_size && (
                      <span>
                        · <strong className="font-medium text-foreground/80">Pack:</strong>{" "}
                        {selectedMed.pack_size}
                        {selectedMed.pack_unit ? ` (${selectedMed.pack_unit})` : ""}
                      </span>
                    )}
                    {!selectedMed.pack_size && selectedMed.pack_unit && (
                      <span>
                        · <strong className="font-medium text-foreground/80">Pack Unit:</strong>{" "}
                        {selectedMed.pack_unit}
                      </span>
                    )}
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      · Catalogue MRP:{" "}
                      {catalogueMrpValue !== null
                        ? `₹${catalogueMrpValue.toFixed(2)}`
                        : "Unavailable"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsSectionVisible(false)}
                  className="h-8 text-xs gap-1 bg-background"
                >
                  <ChevronUp className="h-3.5 w-3.5" /> Hide Section
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearSelection}
                  className="h-8 text-xs gap-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" /> Change Medicine
                </Button>
              </div>
            </div>
          </div>

          {/* ── Editable Entry Form (ONLY Show=ON && Editable=ON fields render here) ── */}
          <form onSubmit={handleAddMedicineSubmit} className="p-3.5 sm:p-4 space-y-3.5">
            {hasAnyEditableField ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {showField(settings.show_name, settings.edit_name) && (
                  <EditableInputField
                    label="Medicine Name"
                    required={settings.require_name}
                    value={name}
                    onChange={setName}
                    placeholder="Medicine brand name"
                  />
                )}

                {showField(settings.show_manufacturer, settings.edit_manufacturer) && (
                  <EditableInputField
                    label="Manufacturer"
                    required={settings.require_manufacturer}
                    value={manufacturer}
                    onChange={setManufacturer}
                    placeholder="e.g. Cipla"
                  />
                )}

                {showField(settings.show_composition, settings.edit_composition) && (
                  <EditableInputField
                    label="Composition"
                    required={settings.require_composition}
                    value={composition}
                    onChange={setComposition}
                    placeholder="Generic composition"
                  />
                )}

                {showField(settings.show_strength, settings.edit_strength) && (
                  <EditableInputField
                    label="Strength"
                    required={settings.require_strength}
                    value={strength}
                    onChange={setStrength}
                    placeholder="e.g. 650 mg"
                  />
                )}

                {showField(settings.show_dosage_form, settings.edit_dosage_form) && (
                  <EditableInputField
                    label="Dosage Form"
                    required={settings.require_dosage_form}
                    value={dosageForm}
                    onChange={setDosageForm}
                    placeholder="Tablet, Syrup, Capsule..."
                  />
                )}

                {showField(settings.show_type, settings.edit_type) && (
                  <EditableInputField
                    label="Medicine Type"
                    required={settings.require_type}
                    value={medicineType}
                    onChange={setMedicineType}
                    placeholder="Tablet, Syrup..."
                  />
                )}

                {showField(settings.show_pack, settings.edit_pack) && (
                  <EditableInputField
                    label="Pack"
                    required={settings.require_pack}
                    type="number"
                    min="1"
                    step="1"
                    value={packSize}
                    onChange={(v) => setPackSize(v.replace(/[^0-9]/g, ""))}
                    placeholder="1, 10, 20, 100"
                  />
                )}

                {showField(settings.show_pack_unit, settings.edit_pack_unit) && (
                  <EditableInputField
                    label="Unit"
                    required={settings.require_pack_unit}
                    value={packUnit}
                    onChange={setPackUnit}
                    placeholder="500mg, 15g, 10ml, 100ml, 1L"
                  />
                )}

                {showField(settings.show_hsn, settings.edit_hsn) && (
                  <EditableInputField
                    label="HSN Code"
                    required={settings.require_hsn}
                    value={hsn}
                    onChange={setHsn}
                    placeholder="30049099"
                  />
                )}

                {showField(settings.show_gst, settings.edit_gst) && (
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">
                      GST (%)
                      {settings.require_gst && <span className="text-rose-500 ml-0.5">*</span>}
                    </Label>
                    <select
                      aria-label="GST (%)"
                      value={gst}
                      onChange={(e) => setGst(e.target.value)}
                      className="flex h-9 sm:h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="0">0%</option>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                    </select>
                  </div>
                )}

                {showField(settings.show_cost, settings.edit_cost) && (
                  <EditableInputField
                    label="Purchase Rate (₹)"
                    required={settings.require_cost}
                    type="number"
                    step="0.01"
                    min="0"
                    value={purchaseRate}
                    onChange={setPurchaseRate}
                    placeholder="e.g. 32.50"
                  />
                )}

                {showField(settings.show_mrp, settings.edit_mrp) && (
                  <EditableInputField
                    label="MRP (₹)"
                    required={settings.require_mrp}
                    type="number"
                    step="0.01"
                    min="0"
                    value={mrp}
                    onChange={setMrp}
                    placeholder={
                      catalogueMrpValue !== null ? catalogueMrpValue.toFixed(2) : "Enter shop MRP"
                    }
                  />
                )}

                {showField(settings.show_batch, settings.edit_batch) && (
                  <EditableInputField
                    label="Batch Number"
                    required={settings.require_batch}
                    value={batch}
                    onChange={setBatch}
                    placeholder="e.g. TEL4T5012"
                  />
                )}

                {showField(settings.show_quantity, settings.edit_quantity) && (
                  <EditableInputField
                    label="Quantity (Packs)"
                    required={settings.require_quantity}
                    type="number"
                    min="1"
                    step="1"
                    value={quantity}
                    onChange={setQuantity}
                    placeholder="1"
                  />
                )}

                {showField(settings.show_extra_qty, settings.edit_extra_qty) && (
                  <EditableInputField
                    label="Extra Quantity (Units)"
                    required={settings.require_extra_qty}
                    type="number"
                    min="0"
                    step="1"
                    value={extraQty}
                    onChange={setExtraQty}
                    placeholder="0"
                  />
                )}

                {showField(settings.show_expiry, settings.edit_expiry) && (
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold">
                      Expiry Date
                      {settings.require_expiry && <span className="text-rose-500 ml-0.5">*</span>}
                    </Label>
                    <ExpiryMonthYearPicker
                      value={expiry}
                      onChange={setExpiry}
                      ariaLabel="Expiry Date"
                    />
                  </div>
                )}

                {showField(settings.show_image, settings.edit_image) && (
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold flex items-center gap-1">
                      <ImageIcon className="h-3 w-3 text-muted-foreground" />
                      Medicine Image URL
                      {settings.require_image && <span className="text-rose-500 ml-0.5">*</span>}
                    </Label>
                    <Input
                      value={imageLink}
                      onChange={(e) => setImageLink(e.target.value)}
                      placeholder="https://..."
                      className="h-9 sm:h-8 text-xs bg-background"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-md border border-dashed text-xs text-muted-foreground">
                No editable fields are currently enabled in Settings. Enable at least one field in Settings to edit entry values.
              </div>
            )}

            {/* Duplicate Batch Alert */}
            {duplicateBatch && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Batch &ldquo;{batch.trim()}&rdquo; already exists for &ldquo;{name.trim()}&rdquo;. Enter a new batch number or update it from Stock Adjustment.
                </span>
              </div>
            )}

            {/* Quantity Breakdown & Submit Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="text-muted-foreground">
                  Quantity:{" "}
                  <strong className="text-foreground tabular-nums">
                    {stockBreakdown.qtyPacks}
                  </strong>{" "}
                  Packs
                </span>
                {settings.show_extra_qty && (
                  <span className="text-muted-foreground">
                    Extra Quantity:{" "}
                    <strong className="text-foreground tabular-nums">
                      {stockBreakdown.extraUnits}
                    </strong>{" "}
                    Units
                  </span>
                )}
                <Badge className="bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 hover:bg-emerald-600/20 font-semibold text-xs">
                  Total Stock Units: {stockBreakdown.totalUnits} ({stockBreakdown.unitLabel})
                </Badge>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearSelection}
                  disabled={submitting}
                  className="h-9 sm:h-8.5 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting || duplicateBatch}
                  className="h-9 sm:h-8.5 px-4 text-xs font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Adding...
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" /> Add Medicine
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}
      <AddSupplierDialog
        open={addSupplierOpen}
        onOpenChange={setAddSupplierOpen}
        tenantId={tenantId}
        existingSuppliers={uniqueSuppliers}
        onSupplierCreated={handleSupplierCreated}
      />
    </div>
  );
}

function EditableInputField({
  label,
  value,
  onChange,
  required,
  type = "text",
  step,
  min,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  required?: boolean;
  type?: string;
  step?: string;
  min?: string;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] font-semibold">
        {label}
        {required && <span className="text-rose-500 ml-0.5">*</span>}
      </Label>
      <Input
        type={type}
        step={step}
        min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 sm:h-8 text-xs bg-background"
      />
    </div>
  );
}
