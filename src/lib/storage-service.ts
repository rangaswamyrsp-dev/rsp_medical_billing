// ── Storage Service & Smart Rack Management Engine (RSP MediBill) ───────────
//
// Supports independent storage rules per medicine type (Tablets, Syrups, Capsules,
// Injections, Ointments, etc.), Rack-only vs Box-wise modes, multi-criteria filters
// (Type, Company, Manufacturer, Category, Branded/Generic), reserved empty positions,
// capacity tracking (items, packs, units), live overview, and stock movement logs.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import type { Medicine } from "@/data/medicines";
import { medicineMatchesTargetType } from "@/lib/medicine-types-service";

export type StorageMode = "rack_box" | "box_wise" | "box_only" | "rack_only";
export type CapacityMode = "items_count" | "packs" | "units" | "unlimited";
export type BrandedGenericFilter = "all" | "branded" | "generic";
export type ReservedPlacement = "end" | "beginning" | "middle" | "custom";
export type BoxStatus = "available" | "occupied" | "full" | "reserved";

export function isBoxRequired(mode?: StorageMode | string): boolean {
  return mode === "rack_box" || mode === "box_wise" || mode === "box_only";
}

export function isRackRequired(mode?: StorageMode | string): boolean {
  return mode === "rack_box" || mode === "box_wise" || mode === "rack_only";
}

export function formatStorageLocation(
  m?: { rack?: string | null; box_no?: string | null; type?: string | null; [key: string]: any },
  mode?: StorageMode | string,
  rules?: StorageRule[]
): string {
  if (!m) return "-";
  const r = (m.rack || "").trim();
  let b = (m.box_no || "").trim();
  if (b.toUpperCase() === "BRANDED" || b.toUpperCase() === "GENERIC") b = "";

  // 1. If explicit mode is provided
  if (mode === "box_only") {
    return b || "-";
  }
  if (mode === "rack_only") {
    return r || "-";
  }
  if (mode === "rack_box" || mode === "box_wise") {
    if (r && b) return `${r} - ${b}`;
    if (r) return r;
    if (b) return b;
    return "-";
  }

  // 2. If storage rules are provided, look up the configured mode for this medicine
  if (rules && rules.length > 0) {
    const { rule } = findMatchingStorageRule(
      {
        ...m,
        rack: r || undefined,
        box_no: b || undefined,
        type: m.type || undefined,
      },
      rules
    );
    if (rule) {
      if (rule.storage_mode === "box_only") {
        return b || "-";
      }
      if (rule.storage_mode === "rack_only") {
        return r || "-";
      }
      if (rule.storage_mode === "rack_box" || rule.storage_mode === "box_wise") {
        if (r && b) return `${r} - ${b}`;
        if (r) return r;
        if (b) return b;
        return "-";
      }
    }
  }

  // 3. Automatic clean presentation based on populated fields without dangling hyphens
  if (!r && b) return b;
  if (r && !b) return r;
  if (r && b) return `${r} - ${b}`;
  return "-";
}

export interface StorageRule {
  id: string;
  tenant_id: string;
  name: string;
  description?: string;
  priority: number; // 1 is highest priority
  status: "active" | "inactive";
  storage_mode: StorageMode;

  // Filter criteria: AND across criteria, OR within each list
  medicine_types: string[]; // ["Tablet", "Capsule"] or ["ALL"]
  companies: string[];      // ["Sun Pharma", "Cipla"] or ["ALL"]
  manufacturers: string[];  // ["Abbott"] or ["ALL"]
  categories: string[];     // ["Antibiotic", "Analgesic"] or ["ALL"]
  classification: BrandedGenericFilter; // "all" | "branded" | "generic"

  // Rack Configuration (used if rack_box or rack_only)
  rack_prefix: string;          // e.g. "R" or "R-TAB" or "R-SYR"
  starting_rack_number: number; // e.g. 1 -> R01
  rack_count: number;           // e.g. 5
  allow_additional_racks: boolean;
  rack_pad: number;             // e.g. 2 -> R01

  // Box Configuration (used if rack_box or box_only)
  box_prefix: string;           // e.g. "B", "BOX", "Box-", or ""
  starting_box_number?: number; // e.g. 1
  box_pad: number;              // e.g. 1 (Box-1) or 3 (B001)
  usable_boxes_per_rack: number;// e.g. 20 (or total usable boxes in box_only mode)
  total_boxes?: number;         // e.g. 50 (in box_only mode)
  ending_box_number?: number;   // e.g. 149 (configurable ending box number)
  box_numbering_strategy?: "per_rack" | "sequential"; // reset per rack vs continue across racks

  // Capacity Limits
  capacity_mode: CapacityMode;
  capacity_limit: number;       // e.g. 6 items per box

  // Reserved Empty Position Configuration
  reserved_positions_enabled: boolean;
  reserved_positions_per_rack: number; // e.g. 1
  reserved_placement: ReservedPlacement; // "end" | "beginning" | "middle" | "custom"
  reserved_box_numbers?: number[];     // explicit box numbers to keep empty, e.g. [21, 23, 24]

  // Automation & Override
  auto_assignment_enabled: boolean;
  manual_override_enabled: boolean;

  created_at?: string;
  updated_at?: string;
}

export interface StorageSettings {
  tenant_id: string;
  auto_assignment_enabled: boolean;
  rack_count: number;
  usable_boxes_per_rack: number;
  reserved_positions_per_rack: number;
  rack_prefix: string;
  box_prefix: string;
  rack_pad: number;
  box_pad: number;
  numbering_strategy: "rack_box" | "sequential";
  capacity_mode: CapacityMode;
  capacity_per_box: number;
  medicine_type_rule: "tablets_only" | "all" | "selected";
  applicable_medicine_types: string[];
  created_at?: string;
  updated_at?: string;
}

export interface StorageMovement {
  id: string;
  tenant_id: string;
  medicine_id: string;
  medicine_name: string;
  batch: string;
  from_rack: string;
  from_box: string;
  to_rack: string;
  to_box: string;
  quantity?: number;
  moved_by?: string;
  reason?: string;
  created_at: string;
}

export interface BoxPosition {
  rackCode: string;
  boxCode: string;
  positionNumber: number;
  isReserved: boolean;
  status: BoxStatus;
  medicines: Medicine[];
  distinctItemsCount: number;
  totalStockUnits: number;
}

export interface RackLayout {
  rackCode: string;
  rackNumber: number;
  ruleId?: string;
  ruleName?: string;
  storageMode: StorageMode;
  boxes: BoxPosition[]; // empty if rack_only
  totalPositions: number;
  usableBoxesCount: number;
  reservedCount: number;
  occupiedCount: number;
  availableCount: number;
  medicines: Medicine[]; // all medicines stored anywhere in this rack
}

export interface StorageOverviewStats {
  totalRacks: number;
  totalUsableBoxes: number;
  totalReservedPositions: number;
  occupiedBoxes: number;
  availableBoxes: number;
  fullBoxes: number;
  totalActiveRules: number;
  assignedMedicinesCount: number;
  unassignedMedicinesCount: number;
  storageUtilizationPercent: number;
}

// ── Default Storage Rules ─────────────────────────────────────────────────────

export const DEFAULT_STORAGE_RULES: StorageRule[] = [
  {
    id: "RULE-TAB",
    tenant_id: "",
    name: "Tablets Storage (Rack + Box)",
    description: "Standard rack and box storage for tablet medications (20 boxes/rack, 6 items/box).",
    priority: 1,
    status: "active",
    storage_mode: "rack_box",
    medicine_types: ["Tablet", "Tablets", "TAB", "Tabs"],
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
    box_numbering_strategy: "per_rack",
    capacity_mode: "items_count",
    capacity_limit: 6, // 6 items per box
    reserved_positions_enabled: true,
    reserved_positions_per_rack: 1,
    reserved_placement: "end",
    reserved_box_numbers: [21],
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
  {
    id: "RULE-CAP",
    tenant_id: "",
    name: "Capsules (Box-only)",
    description: "Sequential numbered box storage (Box-1 to Box-50) with reserved empty separation boxes [21, 23, 24].",
    priority: 2,
    status: "active",
    storage_mode: "box_only",
    medicine_types: ["Capsule", "Capsules", "CAP", "Caps"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "",
    starting_rack_number: 1,
    rack_count: 1,
    allow_additional_racks: false,
    rack_pad: 1,
    box_prefix: "Box-",
    starting_box_number: 1,
    box_pad: 1,
    usable_boxes_per_rack: 50,
    total_boxes: 50,
    box_numbering_strategy: "sequential",
    capacity_mode: "items_count",
    capacity_limit: 6,
    reserved_positions_enabled: true,
    reserved_positions_per_rack: 3,
    reserved_placement: "custom",
    reserved_box_numbers: [21, 23, 24],
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
  {
    id: "RULE-SYR",
    tenant_id: "",
    name: "Syrups & Liquids (Rack-only)",
    description: "Dedicated shelf/rack-only storage for bottled syrups and liquid suspensions.",
    priority: 3,
    status: "active",
    storage_mode: "rack_only",
    medicine_types: ["Syrup", "Liquid", "Suspension"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "R-SYR",
    starting_rack_number: 1,
    rack_count: 3,
    allow_additional_racks: true,
    rack_pad: 2,
    box_prefix: "",
    starting_box_number: 1,
    box_pad: 1,
    usable_boxes_per_rack: 0,
    total_boxes: 0,
    box_numbering_strategy: "per_rack",
    capacity_mode: "unlimited",
    capacity_limit: 0,
    reserved_positions_enabled: false,
    reserved_positions_per_rack: 0,
    reserved_placement: "end",
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
  {
    id: "RULE-INJ",
    tenant_id: "",
    name: "Injections & Ampoules (Rack + Box)",
    description: "Organized storage for fragile injection ampoules and vials (15 boxes/rack, 6 items/box).",
    priority: 4,
    status: "active",
    storage_mode: "rack_box",
    medicine_types: ["Injection", "Vial", "Ampoule", "INJ"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "R-INJ",
    starting_rack_number: 1,
    rack_count: 3,
    allow_additional_racks: true,
    rack_pad: 2,
    box_prefix: "B",
    starting_box_number: 1,
    box_pad: 3,
    usable_boxes_per_rack: 15,
    box_numbering_strategy: "per_rack",
    capacity_mode: "items_count",
    capacity_limit: 6,
    reserved_positions_enabled: true,
    reserved_positions_per_rack: 1,
    reserved_placement: "end",
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
  {
    id: "RULE-GEN",
    tenant_id: "",
    name: "Creams & Ointments (Rack-only)",
    description: "Open shelf placement for topical ointments, creams, powders, and general medical supplies.",
    priority: 5,
    status: "active",
    storage_mode: "rack_only",
    medicine_types: ["Ointment", "Cream", "Powder", "Gel", "General"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "R-GEN",
    starting_rack_number: 1,
    rack_count: 2,
    allow_additional_racks: true,
    rack_pad: 2,
    box_prefix: "",
    starting_box_number: 1,
    box_pad: 1,
    usable_boxes_per_rack: 0,
    total_boxes: 0,
    box_numbering_strategy: "per_rack",
    capacity_mode: "unlimited",
    capacity_limit: 0,
    reserved_positions_enabled: false,
    reserved_positions_per_rack: 0,
    reserved_placement: "end",
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
  {
    id: "RULE-DRP",
    tenant_id: "",
    name: "Drops (Box-only)",
    description: "Dedicated box-only storage for eye, ear, and nasal drops (Box-1 to Box-35).",
    priority: 6,
    status: "active",
    storage_mode: "box_only",
    medicine_types: ["Drops", "Drop", "Eye Drop", "Ear Drop"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: "",
    starting_rack_number: 1,
    rack_count: 1,
    allow_additional_racks: false,
    rack_pad: 1,
    box_prefix: "Box-",
    starting_box_number: 1,
    box_pad: 1,
    usable_boxes_per_rack: 35,
    total_boxes: 35,
    box_numbering_strategy: "sequential",
    capacity_mode: "items_count",
    capacity_limit: 6,
    reserved_positions_enabled: false,
    reserved_positions_per_rack: 0,
    reserved_placement: "end",
    auto_assignment_enabled: true,
    manual_override_enabled: true,
  },
];

export const DEFAULT_STORAGE_SETTINGS: StorageSettings = {
  tenant_id: "",
  auto_assignment_enabled: true,
  rack_count: 5,
  usable_boxes_per_rack: 20,
  reserved_positions_per_rack: 1,
  rack_prefix: "R",
  box_prefix: "B",
  rack_pad: 2,
  box_pad: 3,
  numbering_strategy: "rack_box",
  capacity_mode: "items_count",
  capacity_per_box: 1,
  medicine_type_rule: "tablets_only",
  applicable_medicine_types: ["Tablet", "Tablets", "TAB", "Tabs"],
};

// ── Rule Matcher Engine (AND across fields, OR within lists) ──────────────────

export function matchesStorageRule(med: Partial<Medicine>, rule: StorageRule): boolean {
  if (rule.status !== "active") return false;

  // 1. Medicine Type Filter (OR within list) — uses separate medicines.type (`med.type`) cleanly
  if (rule.medicine_types && rule.medicine_types.length > 0 && !rule.medicine_types.includes("ALL")) {
    const rawType = (med.type || "").trim().toLowerCase();
    const fallbackUnit = !rawType ? (med.units || "").trim().toLowerCase() : "";
    const effectiveType = rawType || (/^\d+(\.\d+)?\s*(ml|g|gm|mg|kg|l)$/i.test(fallbackUnit) ? "" : fallbackUnit);

    const typeMatched = rule.medicine_types.some((target) => {
      const t = target.trim().toLowerCase();
      if (!t || t === "all") return true;
      if (effectiveType && medicineMatchesTargetType(effectiveType, target)) {
        return true;
      }
      // If rule targets tablets, match common strip pack labels only when no conflicting type is set
      if (t.includes("tab") || t === "tablet") {
        if (!effectiveType || /^\d+('s)?$/.test(effectiveType) || effectiveType.includes("tab") || effectiveType.includes("strip")) {
          return true;
        }
      }
      return effectiveType === t || (Boolean(effectiveType) && effectiveType.includes(t));
    });
    if (!typeMatched) return false;
  }

  // 2. Company / Brand Filter (OR within list)
  if (rule.companies && rule.companies.length > 0 && !rule.companies.includes("ALL")) {
    const rawComp = (med.company || "").trim().toLowerCase();
    const compMatched = rule.companies.some((c) => {
      const target = c.trim().toLowerCase();
      return target === "all" || rawComp === target || rawComp.includes(target);
    });
    if (!compMatched) return false;
  }

  // 3. Manufacturer Filter (OR within list)
  if (rule.manufacturers && rule.manufacturers.length > 0 && !rule.manufacturers.includes("ALL")) {
    const rawMfr = (med.company || med.supplier || "").trim().toLowerCase();
    const mfrMatched = rule.manufacturers.some((m) => {
      const target = m.trim().toLowerCase();
      return target === "all" || rawMfr === target || rawMfr.includes(target);
    });
    if (!mfrMatched) return false;
  }

  // 4. Category Filter (OR within list)
  if (rule.categories && rule.categories.length > 0 && !rule.categories.includes("ALL")) {
    const rawCat = (med.category || med.generic || "").trim().toLowerCase();
    const catMatched = rule.categories.some((c) => {
      const target = c.trim().toLowerCase();
      return target === "all" || rawCat === target || rawCat.includes(target);
    });
    if (!catMatched) return false;
  }

  // 5. Branded / Generic Classification Filter
  if (rule.classification && rule.classification !== "all") {
    const cat = (med.category || "").toLowerCase();
    const isGeneric = cat === "generic" || (med.box_no || "").toLowerCase() === "generic";
    if (rule.classification === "generic" && !isGeneric) return false;
    if (rule.classification === "branded" && isGeneric) return false;
  }

  return true;
}

// ── Find Matching Rule with Priority ──────────────────────────────────────────

export function findMatchingStorageRule(
  med: Partial<Medicine>,
  rules: StorageRule[]
): { rule: StorageRule | null; conflictingRules: StorageRule[] } {
  const activeRules = rules
    .filter((r) => r.status === "active")
    .sort((a, b) => (a.priority || 99) - (b.priority || 99));

  const matched = activeRules.filter((r) => matchesStorageRule(med, r));
  if (matched.length === 0) return { rule: null, conflictingRules: [] };

  return {
    rule: matched[0], // Highest priority
    conflictingRules: matched.length > 1 ? matched.slice(1) : [],
  };
}

// ── Legacy Compatibility / Default Fallback ───────────────────────────────────

export function isMedicineEligibleForAutoStorage(
  med: { type?: string; units?: string; pack?: number | string },
  settings: StorageSettings
): boolean {
  if (!settings.auto_assignment_enabled) return false;
  const rawType = (med.type || med.units || "").trim().toLowerCase();
  if (settings.medicine_type_rule === "all") return true;
  if (settings.medicine_type_rule === "tablets_only") {
    return rawType.includes("tab") || rawType === "tablet" || rawType === "tablets";
  }
  if (settings.medicine_type_rule === "selected") {
    const list = settings.applicable_medicine_types.map((t) => t.trim().toLowerCase());
    return list.some((t) => rawType === t || (t.includes("tab") && rawType.includes("tab")));
  }
  return false;
}

// ── Rack Layout Generator ─────────────────────────────────────────────────────

export function formatRackCodeFromRule(rule: Partial<StorageRule>, rackNum: number): string {
  const numStr = String(rackNum).padStart(rule.rack_pad || 2, "0");
  return `${rule.rack_prefix || "R"}${numStr}`;
}

export function formatBoxCodeFromRule(rule: Partial<StorageRule>, boxNum: number): string {
  const pad = Math.max(1, rule.box_pad ?? (rule.box_prefix?.startsWith("Box") ? 1 : 3));
  const numStr = String(boxNum).padStart(pad, "0");
  const prefix = rule.box_prefix !== undefined ? rule.box_prefix : "B";
  return `${prefix}${numStr}`;
}

export function generateRuleRackLayout(
  rule: StorageRule,
  medicines: Medicine[]
): RackLayout[] {
  const layouts: RackLayout[] = [];

  // Map medicines by rack and box
  const assignedByRack = new Map<string, Medicine[]>();
  const assignedByBox = new Map<string, Medicine[]>();
  const assignedBoxOnly = new Map<string, Medicine[]>();

  for (const m of medicines) {
    const rKey = (m.rack || "").trim().toUpperCase();
    const bKey = (m.box_no || "").trim().toUpperCase();
    const hasBox = Boolean(bKey && bKey !== "BRANDED" && bKey !== "GENERIC");

    if (rKey) {
      const rList = assignedByRack.get(rKey) || [];
      rList.push(m);
      assignedByRack.set(rKey, rList);
    }

    if (rKey && hasBox) {
      const compound = `${rKey}::${bKey}`;
      const bList = assignedByBox.get(compound) || [];
      bList.push(m);
      assignedByBox.set(compound, bList);
    } else if (hasBox) {
      const bList = assignedBoxOnly.get(bKey) || [];
      bList.push(m);
      assignedBoxOnly.set(bKey, bList);
    }
  }

  // 1. RACK ONLY MODE
  if (rule.storage_mode === "rack_only") {
    const startNum = rule.starting_rack_number || 1;
    const count = Math.max(1, rule.rack_count || 1);

    for (let r = 0; r < count; r++) {
      const rackNumber = startNum + r;
      const rackCode = formatRackCodeFromRule(rule, rackNumber);
      const rackMeds = assignedByRack.get(rackCode.toUpperCase()) || [];

      layouts.push({
        rackCode,
        rackNumber,
        ruleId: rule.id,
        ruleName: rule.name,
        storageMode: "rack_only",
        boxes: [],
        totalPositions: 0,
        usableBoxesCount: 0,
        reservedCount: 0,
        occupiedCount: rackMeds.length > 0 ? 1 : 0,
        availableCount: rackMeds.length > 0 ? 0 : 1,
        medicines: rackMeds,
      });
    }
    return layouts;
  }

  // 2. BOX ONLY MODE (Single virtual container showing numbered boxes e.g. Box-1 to Box-50)
  if (rule.storage_mode === "box_only") {
    const totalBoxes = Math.max(1, rule.total_boxes || rule.usable_boxes_per_rack || 50);
    const startBox = rule.starting_box_number || 1;
    const reservedNumbers = new Set<number>(rule.reserved_box_numbers || []);
    const reservedCountSetting = rule.reserved_positions_enabled
      ? (rule.reserved_positions_per_rack || 0)
      : 0;

    const boxPositions: BoxPosition[] = [];
    let rackOccupied = 0;
    let rackAvailable = 0;
    let totalReserved = 0;
    const allMedsInLayout: Medicine[] = [];

    for (let pos = 1; pos <= totalBoxes; pos++) {
      const boxIndex = startBox + pos - 1;
      let isReserved = false;

      if (rule.reserved_positions_enabled) {
        if (reservedNumbers.size > 0) {
          isReserved = reservedNumbers.has(boxIndex);
        } else if (reservedCountSetting > 0) {
          if (rule.reserved_placement === "beginning") {
            isReserved = pos <= reservedCountSetting;
          } else if (rule.reserved_placement === "end") {
            isReserved = pos > totalBoxes - reservedCountSetting;
          }
        }
      }

      const boxCode = formatBoxCodeFromRule(rule, boxIndex);

      if (isReserved) {
        totalReserved++;
        boxPositions.push({
          rackCode: "",
          boxCode,
          positionNumber: pos,
          isReserved: true,
          status: "reserved",
          medicines: [],
          distinctItemsCount: 0,
          totalStockUnits: 0,
        });
        continue;
      }

      // Check medicines stored in this box
      const boxMeds = assignedBoxOnly.get(boxCode.toUpperCase()) || assignedByBox.get(`::${boxCode.toUpperCase()}`) || [];
      allMedsInLayout.push(...boxMeds);
      const distinctCount = boxMeds.length;
      const totalUnits = boxMeds.reduce((acc, curr) => acc + (Number(curr.stock) || 0), 0);
      const capLimit = rule.capacity_limit || 6;

      let status: BoxStatus = "available";
      if (distinctCount > 0) {
        if (rule.capacity_mode === "items_count" && capLimit > 0) {
          status = distinctCount >= capLimit ? "full" : "occupied";
        } else if (rule.capacity_mode === "units" && capLimit > 0) {
          status = totalUnits >= capLimit ? "full" : "occupied";
        } else {
          status = "occupied";
        }
      }

      if (status === "available") rackAvailable++;
      else rackOccupied++;

      boxPositions.push({
        rackCode: "",
        boxCode,
        positionNumber: pos,
        isReserved: false,
        status,
        medicines: boxMeds,
        distinctItemsCount: distinctCount,
        totalStockUnits: totalUnits,
      });
    }

    layouts.push({
      rackCode: rule.name || "Box Storage",
      rackNumber: 1,
      ruleId: rule.id,
      ruleName: rule.name,
      storageMode: "box_only",
      boxes: boxPositions,
      totalPositions: totalBoxes,
      usableBoxesCount: totalBoxes - totalReserved,
      reservedCount: totalReserved,
      occupiedCount: rackOccupied,
      availableCount: rackAvailable,
      medicines: allMedsInLayout,
    });

    return layouts;
  }

  // 3. RACK + BOX MODE (or legacy "box_wise")
  const startNum = rule.starting_rack_number || 1;
  const count = Math.max(1, rule.rack_count || 1);
  const usableBoxes = Math.max(1, rule.usable_boxes_per_rack || 20);
  const reservedNumbers = new Set<number>(rule.reserved_box_numbers || []);
  const reservedCount = rule.reserved_positions_enabled
    ? Math.max(0, rule.reserved_positions_per_rack || 0)
    : 0;
  const totalPos = usableBoxes + (reservedNumbers.size > 0 ? 0 : reservedCount);

  for (let r = 0; r < count; r++) {
    const rackNumber = startNum + r;
    const rackCode = formatRackCodeFromRule(rule, rackNumber);
    const rackMeds = assignedByRack.get(rackCode.toUpperCase()) || [];
    const boxPositions: BoxPosition[] = [];

    let rackOccupied = 0;
    let rackAvailable = 0;
    let rackReserved = 0;

    for (let pos = 1; pos <= totalPos; pos++) {
      // Determine physical box index
      let boxIndex: number;
      if (rule.box_numbering_strategy === "sequential") {
        boxIndex = (rule.starting_box_number || 1) + (r * usableBoxes) + (pos - 1);
      } else {
        boxIndex = (rule.starting_box_number || 1) + (pos - 1);
      }

      let isReserved = false;
      if (rule.reserved_positions_enabled) {
        if (reservedNumbers.size > 0) {
          isReserved = reservedNumbers.has(boxIndex);
        } else if (reservedCount > 0) {
          if (rule.reserved_placement === "beginning") {
            isReserved = pos <= reservedCount;
          } else {
            isReserved = pos > usableBoxes;
          }
        }
      }

      const boxCode = formatBoxCodeFromRule(rule, boxIndex);

      if (isReserved) {
        rackReserved++;
        boxPositions.push({
          rackCode,
          boxCode,
          positionNumber: pos,
          isReserved: true,
          status: "reserved",
          medicines: [],
          distinctItemsCount: 0,
          totalStockUnits: 0,
        });
        continue;
      }

      const compoundKey = `${rackCode.toUpperCase()}::${boxCode.toUpperCase()}`;
      const boxMeds = assignedByBox.get(compoundKey) || [];
      const distinctCount = boxMeds.length;
      const totalUnits = boxMeds.reduce((acc, curr) => acc + (Number(curr.stock) || 0), 0);
      const capLimit = rule.capacity_limit || 6;

      let status: BoxStatus = "available";
      if (distinctCount > 0) {
        if (rule.capacity_mode === "items_count" && capLimit > 0) {
          status = distinctCount >= capLimit ? "full" : "occupied";
        } else if (rule.capacity_mode === "units" && capLimit > 0) {
          status = totalUnits >= capLimit ? "full" : "occupied";
        } else {
          status = "occupied";
        }
      }

      if (status === "available") rackAvailable++;
      else rackOccupied++;

      boxPositions.push({
        rackCode,
        boxCode,
        positionNumber: pos,
        isReserved: false,
        status,
        medicines: boxMeds,
        distinctItemsCount: distinctCount,
        totalStockUnits: totalUnits,
      });
    }

    layouts.push({
      rackCode,
      rackNumber,
      ruleId: rule.id,
      ruleName: rule.name,
      storageMode: rule.storage_mode,
      boxes: boxPositions,
      totalPositions: totalPos,
      usableBoxesCount: totalPos - rackReserved,
      reservedCount: rackReserved,
      occupiedCount: rackOccupied,
      availableCount: rackAvailable,
      medicines: rackMeds,
    });
  }

  return layouts;
}

// ── Overall Storage Overview Stats ────────────────────────────────────────────

export function calculateStorageOverview(
  rules: StorageRule[],
  medicines: Medicine[]
): {
  stats: StorageOverviewStats;
  rackLayouts: RackLayout[];
} {
  const activeRules = rules.filter((r) => r.status === "active");
  const allLayouts: RackLayout[] = [];

  for (const r of activeRules) {
    const rackList = generateRuleRackLayout(r, medicines);
    allLayouts.push(...rackList);
  }

  let totalUsable = 0;
  let totalReserved = 0;
  let occupied = 0;
  let available = 0;
  let full = 0;

  for (const r of allLayouts) {
    if (r.storageMode === "rack_only") {
      totalUsable += 1;
      if (r.occupiedCount > 0) occupied += 1;
      else available += 1;
    } else {
      totalUsable += r.usableBoxesCount;
      totalReserved += r.reservedCount;
      for (const b of r.boxes) {
        if (b.isReserved) continue;
        if (b.status === "available") available++;
        else if (b.status === "full") { occupied++; full++; }
        else { occupied++; }
      }
    }
  }

  let assignedCount = 0;
  let unassignedCount = 0;
  for (const m of medicines) {
    if (m.rack || (m.box_no && m.box_no !== "Branded" && m.box_no !== "Generic")) {
      assignedCount++;
    } else {
      unassignedCount++;
    }
  }

  const utilization = totalUsable > 0 ? Math.round((occupied / totalUsable) * 100) : 0;

  return {
    stats: {
      totalRacks: allLayouts.length,
      totalUsableBoxes: totalUsable,
      totalReservedPositions: totalReserved,
      occupiedBoxes: occupied,
      availableBoxes: available,
      fullBoxes: full,
      totalActiveRules: activeRules.length,
      assignedMedicinesCount: assignedCount,
      unassignedMedicinesCount: unassignedCount,
      storageUtilizationPercent: utilization,
    },
    rackLayouts: allLayouts,
  };
}

// ── Smart Automatic Location Resolver ─────────────────────────────────────────

export function resolveSmartStorageLocation(
  med: Partial<Medicine>,
  rules: StorageRule[],
  medicines: Medicine[],
  defaultSettings?: StorageSettings
): { rack: string; box_no?: string; ruleName?: string; note?: string } | null {
  let { rule } = findMatchingStorageRule(med, rules);

  if (!rule) {
    const activeRules = rules.filter((r) => r.status === "active").sort((a, b) => (a.priority || 99) - (b.priority || 99));
    if (activeRules.length > 0) {
      rule = activeRules[0];
    } else if (defaultSettings && isMedicineEligibleForAutoStorage(med, defaultSettings)) {
      return findNextAvailableStorageBox(med, defaultSettings, medicines);
    } else {
      return null;
    }
  }

  if (!rule.auto_assignment_enabled) {
    return null;
  }

  const layouts = generateRuleRackLayout(rule, medicines);

  // 1. RACK ONLY MODE
  if (rule.storage_mode === "rack_only") {
    for (const layout of layouts) {
      return {
        rack: layout.rackCode,
        box_no: "",
        ruleName: rule.name,
        note: `Assigned to shelf ${layout.rackCode} (Rack-only mode)`,
      };
    }
    if (rule.allow_additional_racks) {
      const nextNum = (rule.starting_rack_number || 1) + layouts.length;
      const nextRack = formatRackCodeFromRule(rule, nextNum);
      return {
        rack: nextRack,
        box_no: "",
        ruleName: rule.name,
        note: `Created & assigned to ${nextRack}`,
      };
    }
    return null;
  }

  // 2. BOX ONLY MODE
  if (rule.storage_mode === "box_only") {
    const capLimit = rule.capacity_limit || 6;
    for (const layout of layouts) {
      // First check existing occupied non-reserved boxes with remaining space
      if (capLimit > 1) {
        for (const box of layout.boxes) {
          if (!box.isReserved && box.status === "occupied" && box.distinctItemsCount < capLimit) {
            return { rack: "", box_no: box.boxCode, ruleName: rule.name };
          }
        }
      }
      // Then check completely available non-reserved boxes
      for (const box of layout.boxes) {
        if (!box.isReserved && box.status === "available") {
          return { rack: "", box_no: box.boxCode, ruleName: rule.name };
        }
      }
    }
    return null;
  }

  // 3. RACK + BOX MODE
  const capLimit = rule.capacity_limit || 6;
  if (capLimit > 1) {
    for (const layout of layouts) {
      for (const box of layout.boxes) {
        if (!box.isReserved && box.status === "occupied" && box.distinctItemsCount < capLimit) {
          return { rack: box.rackCode, box_no: box.boxCode, ruleName: rule.name };
        }
      }
    }
  }

  for (const layout of layouts) {
    for (const box of layout.boxes) {
      if (!box.isReserved && box.status === "available") {
        return { rack: box.rackCode, box_no: box.boxCode, ruleName: rule.name };
      }
    }
  }

  // If all boxes full and additional racks allowed
  if (rule.allow_additional_racks) {
    const nextNum = (rule.starting_rack_number || 1) + layouts.length;
    const nextRack = formatRackCodeFromRule(rule, nextNum);
    const firstBox = formatBoxCodeFromRule(rule, rule.starting_box_number || 1);
    return {
      rack: nextRack,
      box_no: firstBox,
      ruleName: rule.name,
      note: `Auto-expanded to new rack ${nextRack}`,
    };
  }

  return null;
}

// ── Legacy Single-Settings Support ────────────────────────────────────────────

export function generateStorageLayout(
  settings: StorageSettings,
  medicines: Medicine[]
): { racks: RackLayout[]; metrics: any } {
  // Synthesize a storage rule from settings
  const syntheticRule: StorageRule = {
    id: "SYNTHETIC-LEGACY",
    tenant_id: settings.tenant_id,
    name: "Standard Storage",
    priority: 1,
    status: "active",
    storage_mode: "box_wise",
    medicine_types: settings.applicable_medicine_types,
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: settings.rack_prefix || "R",
    starting_rack_number: 1,
    rack_count: settings.rack_count || 5,
    allow_additional_racks: true,
    rack_pad: settings.rack_pad || 2,
    box_prefix: settings.box_prefix || "B",
    box_pad: settings.box_pad || 3,
    usable_boxes_per_rack: settings.usable_boxes_per_rack || 20,
    capacity_mode: settings.capacity_mode,
    capacity_limit: settings.capacity_per_box,
    reserved_positions_enabled: (settings.reserved_positions_per_rack || 0) > 0,
    reserved_positions_per_rack: settings.reserved_positions_per_rack || 0,
    reserved_placement: "end",
    auto_assignment_enabled: settings.auto_assignment_enabled,
    manual_override_enabled: true,
  };

  const layouts = generateRuleRackLayout(syntheticRule, medicines);
  const { stats } = calculateStorageOverview([syntheticRule], medicines);
  return { racks: layouts, metrics: stats };
}

export function findNextAvailableStorageBox(
  med: { name?: string; type?: string; units?: string; stock?: number },
  settings: StorageSettings,
  existingMedicines: Medicine[]
): { rack: string; box_no: string } | null {
  const syntheticRule: StorageRule = {
    id: "SYNTHETIC",
    tenant_id: settings.tenant_id,
    name: "Legacy Settings",
    priority: 1,
    status: "active",
    storage_mode: "box_wise",
    medicine_types: settings.applicable_medicine_types,
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
    rack_prefix: settings.rack_prefix || "R",
    starting_rack_number: 1,
    rack_count: settings.rack_count || 5,
    allow_additional_racks: true,
    rack_pad: settings.rack_pad || 2,
    box_prefix: settings.box_prefix || "B",
    box_pad: settings.box_pad || 3,
    usable_boxes_per_rack: settings.usable_boxes_per_rack || 20,
    capacity_mode: settings.capacity_mode,
    capacity_limit: settings.capacity_per_box,
    reserved_positions_enabled: (settings.reserved_positions_per_rack || 0) > 0,
    reserved_positions_per_rack: settings.reserved_positions_per_rack || 0,
    reserved_placement: "end",
    auto_assignment_enabled: settings.auto_assignment_enabled,
    manual_override_enabled: true,
  };

  const res = resolveSmartStorageLocation(med, [syntheticRule], existingMedicines, settings);
  if (res && res.rack && res.box_no) {
    return { rack: res.rack, box_no: res.box_no };
  }
  return null;
}

// ── Supabase & Local Storage Persistence for Rules & Settings ─────────────────

const LOCAL_RULES_KEY_PREFIX = "rsp_storage_rules_";
const LOCAL_SETTINGS_KEY_PREFIX = "rsp_storage_settings_";
const LOCAL_MOVEMENTS_KEY_PREFIX = "rsp_storage_movements_";

export async function sb_fetchStorageRules(tenantId: string): Promise<StorageRule[]> {
  const fallback = DEFAULT_STORAGE_RULES.map((r) => ({ ...r, tenant_id: tenantId }));
  if (!tenantId) return fallback;

  // Local cache check
  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(`${LOCAL_RULES_KEY_PREFIX}${tenantId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
  }

  // Supabase check
  try {
    const { data, error } = await supabase
      .from("storage_rules")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("priority", { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped = data as StorageRule[];
      if (typeof window !== "undefined") {
        localStorage.setItem(`${LOCAL_RULES_KEY_PREFIX}${tenantId}`, JSON.stringify(mapped));
      }
      return mapped;
    }
  } catch (err) {
    console.warn("Storage rules fetch from Supabase fallback to default:", err);
  }

  // If first time, cache defaults locally
  if (typeof window !== "undefined") {
    localStorage.setItem(`${LOCAL_RULES_KEY_PREFIX}${tenantId}`, JSON.stringify(fallback));
  }
  return fallback;
}

export async function sb_saveStorageRule(
  tenantId: string,
  rule: StorageRule
): Promise<{ error: string | null; rule?: StorageRule }> {
  if (!tenantId) return { error: "Tenant ID required" };

  const toSave: StorageRule = {
    ...rule,
    tenant_id: tenantId,
    updated_at: new Date().toISOString(),
  };

  // Local write
  if (typeof window !== "undefined") {
    try {
      const key = `${LOCAL_RULES_KEY_PREFIX}${tenantId}`;
      const current = await sb_fetchStorageRules(tenantId);
      const idx = current.findIndex((r) => r.id === rule.id);
      if (idx >= 0) current[idx] = toSave;
      else current.push(toSave);
      current.sort((a, b) => a.priority - b.priority);
      localStorage.setItem(key, JSON.stringify(current));
    } catch {}
  }

  // Supabase write
  try {
    const { error } = await supabase
      .from("storage_rules")
      .upsert(toSave, { onConflict: "id" });

    if (error) {
      console.warn("Supabase upsert storage_rules warning:", error.message);
      // Fallback: If newer columns (e.g. reserved_box_numbers) don't exist yet on Supabase table, sanitize and save
      if (error.message?.includes("column") || error.code === "PGRST204") {
        const basePayload: any = { ...toSave };
        delete basePayload.starting_box_number;
        delete basePayload.box_numbering_strategy;
        delete basePayload.reserved_box_numbers;
        delete basePayload.total_boxes;
        delete basePayload.ending_box_number;
        await supabase.from("storage_rules").upsert(basePayload, { onConflict: "id" });
      }
    }
  } catch (err) {
    console.warn("Supabase upsert storage_rules exception:", err);
  }

  return { error: null, rule: toSave };
}

export async function sb_deleteStorageRule(
  tenantId: string,
  ruleId: string
): Promise<{ error: string | null }> {
  if (!tenantId) return { error: "Tenant ID required" };

  if (typeof window !== "undefined") {
    try {
      const key = `${LOCAL_RULES_KEY_PREFIX}${tenantId}`;
      const current = await sb_fetchStorageRules(tenantId);
      const filtered = current.filter((r) => r.id !== ruleId);
      localStorage.setItem(key, JSON.stringify(filtered));
    } catch {}
  }

  try {
    const { error } = await supabase
      .from("storage_rules")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("id", ruleId);

    if (error) console.warn("Supabase delete storage_rules warning:", error.message);
  } catch (err) {
    console.warn("Supabase delete storage_rules exception:", err);
  }

  return { error: null };
}

export async function sb_fetchStorageSettings(tenantId: string): Promise<StorageSettings> {
  const fallback = { ...DEFAULT_STORAGE_SETTINGS, tenant_id: tenantId };
  if (!tenantId) return fallback;

  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(`${LOCAL_SETTINGS_KEY_PREFIX}${tenantId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object") {
          return { ...fallback, ...parsed, tenant_id: tenantId };
        }
      }
    } catch {}
  }

  try {
    const { data, error } = await supabase
      .from("storage_settings")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!error && data) {
      const merged = { ...fallback, ...data };
      if (typeof window !== "undefined") {
        localStorage.setItem(`${LOCAL_SETTINGS_KEY_PREFIX}${tenantId}`, JSON.stringify(merged));
      }
      return merged;
    }
  } catch {}

  return fallback;
}

export async function sb_saveStorageSettings(
  tenantId: string,
  settings: Partial<StorageSettings>
): Promise<{ error: string | null; settings?: StorageSettings }> {
  if (!tenantId) return { error: "Tenant ID required" };
  const current = await sb_fetchStorageSettings(tenantId);
  const updated: StorageSettings = {
    ...current,
    ...settings,
    tenant_id: tenantId,
    updated_at: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    localStorage.setItem(`${LOCAL_SETTINGS_KEY_PREFIX}${tenantId}`, JSON.stringify(updated));
  }

  try {
    await supabase.from("storage_settings").upsert(updated, { onConflict: "tenant_id" });
  } catch {}

  return { error: null, settings: updated };
}

export async function sb_fetchStorageMovements(tenantId: string): Promise<StorageMovement[]> {
  if (!tenantId) return [];
  const localKey = `${LOCAL_MOVEMENTS_KEY_PREFIX}${tenantId}`;
  let localList: StorageMovement[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(localKey);
      if (raw) localList = JSON.parse(raw);
    } catch {}
  }

  try {
    const { data, error } = await supabase
      .from("storage_movements")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (!error && data && data.length > 0) return data as StorageMovement[];
  } catch {}

  return localList;
}

export async function sb_logStorageMovement(
  tenantId: string,
  movement: Omit<StorageMovement, "id" | "tenant_id" | "created_at">
): Promise<{ error: string | null; movement?: StorageMovement }> {
  if (!tenantId) return { error: "Tenant ID required" };

  const newRecord: StorageMovement = {
    ...movement,
    id: "MOV-" + Date.now().toString().slice(-8),
    tenant_id: tenantId,
    created_at: new Date().toISOString(),
  };

  const localKey = `${LOCAL_MOVEMENTS_KEY_PREFIX}${tenantId}`;
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(localKey);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(newRecord);
      localStorage.setItem(localKey, JSON.stringify(list.slice(0, 200)));
    } catch {}
  }

  try {
    await supabase.from("storage_movements").insert(newRecord);
  } catch {}

  return { error: null, movement: newRecord };
}


// ── Batch Storage Location Allocator (Storage Mode & Rule Aware) ─────────────

interface RuleAllocTracker {
  rule: StorageRule;
  currentRack: number;
  currentBox: number;
  usableBoxesPerRack: number;
  capacityPerBox: number;
  reservedSet: Set<number>;
}

export function allocateStorageLocationsBatch(
  newItems: Array<{ name?: string; type?: string; rack?: string; box_no?: string; [key: string]: any }>,
  existingMedicines: Medicine[],
  itemsPerBox = 6,
  usableBoxesPerRack = 19,
  rules: StorageRule[] = DEFAULT_STORAGE_RULES
): Array<{ rack: string; box_no: string }> {
  // 1. Build occupancy counts from existing medicines
  const boxItemCounts = new Map<string, number>();

  for (const m of existingMedicines) {
    const r = (m.rack || "").trim().toUpperCase();
    const b = (m.box_no || "").trim().toUpperCase();
    const hasBox = Boolean(b && b !== "BRANDED" && b !== "GENERIC");

    if (r && hasBox) {
      const key = `${r}::${b}`;
      boxItemCounts.set(key, (boxItemCounts.get(key) || 0) + 1);
    } else if (hasBox) {
      const key = `BOX_ONLY::${b}`;
      boxItemCounts.set(key, (boxItemCounts.get(key) || 0) + 1);
    }
  }

  // 2. Track allocation state per rule
  const ruleTrackers = new Map<string, RuleAllocTracker>();

  const getTracker = (rule: StorageRule): RuleAllocTracker => {
    const key = rule.id || rule.name || "DEFAULT";
    if (!ruleTrackers.has(key)) {
      const reserved = new Set<number>(
        rule.reserved_positions_enabled ? (rule.reserved_box_numbers || []) : []
      );
      // If placement is 'end' and count > 0, reserve the positions after usable boxes
      if (rule.reserved_positions_enabled && (rule.reserved_positions_per_rack || 0) > 0) {
        const u = rule.usable_boxes_per_rack || usableBoxesPerRack;
        const resCount = rule.reserved_positions_per_rack;
        if (rule.reserved_placement === "end") {
          for (let p = 1; p <= resCount; p++) reserved.add(u + p);
        } else if (rule.reserved_placement === "beginning") {
          for (let p = 1; p <= resCount; p++) reserved.add(p);
        }
      }

      ruleTrackers.set(key, {
        rule,
        currentRack: rule.starting_rack_number || 1,
        currentBox: rule.starting_box_number || 1,
        usableBoxesPerRack: rule.usable_boxes_per_rack && rule.usable_boxes_per_rack > 0 ? rule.usable_boxes_per_rack : usableBoxesPerRack,
        capacityPerBox: rule.capacity_limit && rule.capacity_limit > 0 ? rule.capacity_limit : itemsPerBox,
        reservedSet: reserved,
      });
    }
    return ruleTrackers.get(key)!;
  };

  // 3. Name-based reuse to ensure duplicate medicine batches share the exact same box
  const assignedByName = new Map<string, { rack: string; box_no: string }>();

  return newItems.map((item) => {
    // If medicine already has a valid location for its data, respect it
    const hasRack = Boolean(item.rack?.trim());
    const hasBox = Boolean(item.box_no?.trim() && item.box_no !== "Branded" && item.box_no !== "Generic");

    if (hasRack && hasBox) {
      const rCode = item.rack!.trim().toUpperCase();
      const bCode = item.box_no!.trim().toUpperCase();
      const key = `${rCode}::${bCode}`;
      boxItemCounts.set(key, (boxItemCounts.get(key) || 0) + 1);
      return { rack: rCode, box_no: bCode };
    }

    // Name grouping check
    const normName = (item.name || "").trim().toLowerCase();
    if (normName && assignedByName.has(normName)) {
      return assignedByName.get(normName)!;
    }

    // Find rule for this medicine
    const { rule: matchedRule } = findMatchingStorageRule(item, rules);
    const rule = matchedRule || rules[0] || DEFAULT_STORAGE_RULES[0];
    const tracker = getTracker(rule);

    let assignedLocation: { rack: string; box_no: string };

    // Mode A: Rack Only
    if (rule.storage_mode === "rack_only") {
      const rackCode = formatRackCodeFromRule(rule, tracker.currentRack);
      assignedLocation = { rack: rackCode, box_no: "" };
    }
    // Mode B: Box Only
    else if (rule.storage_mode === "box_only") {
      while (true) {
        // Skip reserved boxes
        if (tracker.reservedSet.has(tracker.currentBox)) {
          tracker.currentBox++;
          continue;
        }

        const bCode = formatBoxCodeFromRule(rule, tracker.currentBox);
        const key = `BOX_ONLY::${bCode.toUpperCase()}`;
        const count = boxItemCounts.get(key) || 0;

        if (count < tracker.capacityPerBox) {
          boxItemCounts.set(key, count + 1);
          assignedLocation = { rack: "", box_no: bCode };
          break;
        }

        tracker.currentBox++;
      }
    }
    // Mode C: Rack + Box (or legacy box_wise)
    else {
      while (true) {
        // Skip reserved box positions
        if (tracker.reservedSet.has(tracker.currentBox)) {
          tracker.currentBox++;
          if (tracker.currentBox > tracker.usableBoxesPerRack + tracker.reservedSet.size) {
            tracker.currentRack++;
            tracker.currentBox = rule.starting_box_number || 1;
          }
          continue;
        }

        const rCode = formatRackCodeFromRule(rule, tracker.currentRack);
        const bCode = formatBoxCodeFromRule(rule, tracker.currentBox);
        const key = `${rCode.toUpperCase()}::${bCode.toUpperCase()}`;
        const count = boxItemCounts.get(key) || 0;

        if (count < tracker.capacityPerBox) {
          boxItemCounts.set(key, count + 1);
          assignedLocation = { rack: rCode, box_no: bCode };
          break;
        }

        tracker.currentBox++;
        if (tracker.currentBox > tracker.usableBoxesPerRack) {
          tracker.currentRack++;
          tracker.currentBox = rule.starting_box_number || 1;
        }
      }
    }

    if (normName) {
      assignedByName.set(normName, assignedLocation);
    }

    return assignedLocation;
  });
}
