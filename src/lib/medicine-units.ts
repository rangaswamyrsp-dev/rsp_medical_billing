// ── Medicine Unit & Pack Standardization Utility ─────────────────────────────
//
// Shared central calculation engine for:
// - Pack-to-base-unit conversion (e.g., 10x10 = 100, 1x15 = 15, 10'S = 10, 100ml = 100)
// - Stock calculation: Stock = (Qty × Units Per Pack) + Extra Qty
// - Base-unit selling price (Pack MRP ÷ Units Per Pack)
// - Base-unit purchase rate (Pack Rate ÷ Units Per Pack)
// - Human-readable stock formatting ("56 Tablets" / "5 Packs + 6 Tablets")
// ─────────────────────────────────────────────────────────────────────────────

export type PackInfo = {
  packSize: number;       // Base units per pack (Minimum 1). e.g. 100 for 10x10, 10 for 10's, 15 for 1x15
  isConvertible: boolean; // True if can be sold in loose base units (tablets, capsules, ml, g, etc.)
  packLabel: string;      // "Pack" | "Strip" | "Box" | "Bottle" | "Tube" | "Vial" | "Piece"
  unitLabel: string;      // "Tablet" | "Capsule" | "ml" | "g" | "Vial" | "Bottle" | "Piece" | "Unit"
  baseUnit: string;       // Alias for unitLabel
  isAmbiguous?: boolean;  // True if pack string could not be clearly parsed
  rawPack: string;
};

export type MedicinePackInput = {
  pack?: number | string | null;
  unit?: string | null;
  units?: string | null;
  type?: string | null;
};

/**
 * Formats `medicines.units` strictly for Unit column display.
 * Never falls back to `medicines.type` (so Tablet/Syrup/Capsule never appear in the Unit column).
 */
export function formatMedicineUnitDisplay(units?: string | null): string {
  const clean = (units ?? "").trim();
  return clean || "—";
}

/**
 * Helper: true when a string looks like a dosage form (Tablet, Syrup, Capsule, etc.)
 * rather than a strength or product size (500mg, 15g, 100ml, 1L).
 */
export function isDosageFormKeyword(val?: string | null): boolean {
  const clean = (val ?? "").trim().toLowerCase();
  if (!clean) return false;
  return /^(?:tab|tabs|tablet|tablets|cap|caps|capsule|capsules|syrup|liquid|suspension|drop|drops|inject|injection|ampoule|vial|powder|ointment|cream|gel|general products?|baby products?|face wash|strip|1 strip|bottle|tube|pack|piece)$/i.test(
    clean
  );
}

/**
 * Parses `pack` into a clean positive integer (`1`, `10`, `20`, `100`, etc.).
 * By default only accepts purely numeric integer inputs (`10`, `"10"`, `10.0`).
 * When `allowLegacyCompound` is true (reading legacy DB rows or purchase lines),
 * also converts legacy strings like `"10x10"` -> `100` or `"10's"` / `"10 tablets"` -> `10`.
 */
export function parseNumericPack(
  val: number | string | null | undefined,
  opts?: { allowLegacyCompound?: boolean }
): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return undefined;
    const truncated = Math.trunc(val);
    return truncated > 0 ? truncated : undefined;
  }

  const clean = String(val).trim();
  if (!clean) return undefined;

  if (/^\d+(?:\.0+)?$/.test(clean)) {
    const num = parseInt(clean, 10);
    return num > 0 ? num : undefined;
  }

  if (opts?.allowLegacyCompound) {
    const multiMatch = clean.match(/^\s*(\d+)\s*[xX*]\s*(\d+)/);
    if (multiMatch) {
      const product = parseInt(multiMatch[1], 10) * parseInt(multiMatch[2], 10);
      if (product > 0) return product;
    }

    const legacyMatch = clean.match(
      /^\s*(\d+)\s*(?:'s|s|tab|tabs|tablet|tablets|cap|caps|capsule|capsules|pc|pcs|piece|pieces|unit|units|vial|vials|amp|ampoule|ampoules)\b/i
    );
    if (legacyMatch) {
      const num = parseInt(legacyMatch[1], 10);
      if (num > 0) return num;
    }
  }

  return undefined;
}

/**
 * Strict validation for Pack UI/Excel inputs: empty is allowed (unless caller marks required),
 * otherwise must be a positive integer (`1`, `10`, `20`, `100`). Text like `"10 tablets"` is rejected.
 */
export function isValidNumericPackInput(val: number | string | null | undefined): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "number") {
    return Number.isInteger(val) && val > 0;
  }
  const clean = String(val).trim();
  if (!clean) return true;
  return /^[1-9]\d*$/.test(clean);
}

/**
 * Known solid dose unit types.
 */
const TABLET_CAPSULE_KEYWORDS = [
  "tab", "tablet", "tablets", "cap", "capsule", "capsules", "strip", "strips", "pills",
];

/**
 * Liquid / volume based types.
 */
const LIQUID_VOLUME_KEYWORDS = [
  "syrup", "suspension", "liquid", "drop", "drops", "solution", "mouthwash", "lotion",
];

/**
 * Tube / weight based types.
 */
const TUBE_WEIGHT_KEYWORDS = [
  "cream", "gel", "ointment", "tube", "paste",
];

/**
 * Parses pack configuration and determines the exact units per pack and base selling unit.
 * Examples:
 * - "10x10" -> 100 tablets
 * - "1x15" -> 15 tablets / capsules
 * - "10'S" / "10s" -> 10 units
 * - "100ml" with unit "ml" -> 100 ml
 * - "15GR" / "25G" with unit "g" -> 15 / 25 grams
 */
export function parsePackInfo(
  input: MedicinePackInput | number | string,
  defaultUnit?: string
): PackInfo {
  const m: MedicinePackInput =
    typeof input === "object" && input !== null
      ? input
      : { pack: input, unit: defaultUnit };
  const rawPack = m.pack !== null && m.pack !== undefined ? String(m.pack).trim() : "";
  const rawUnit = (m.unit || m.units || defaultUnit || "").trim();
  const rawType = (m.type ?? "").trim().toLowerCase();
  const combinedContext = `${rawType} ${rawUnit.toLowerCase()} ${rawPack.toLowerCase()}`;

  let parsedSize = 1;
  let packLabel = "Pack";
  let unitLabel = rawUnit || "Unit";
  const isAmbiguous = false;

  const directNumeric = parseNumericPack(m.pack);
  const multiPattern = /(\d+)\s*[xX*]\s*(\d+)/;
  const multiMatch = rawPack.match(multiPattern);

  if (directNumeric !== undefined) {
    parsedSize = directNumeric;
  } else if (multiMatch) {
    const p1 = parseInt(multiMatch[1], 10);
    const p2 = parseInt(multiMatch[2], 10);
    if (p1 > 0 && p2 > 0) {
      parsedSize = p1 * p2;
    }
  } else {
    // 2. Check legacy volume pattern: "100ml", "200 ml", "60ml", "10ml"
    const mlMatch = rawPack.match(/(\d+)\s*ml\b/i);
    if (mlMatch) {
      const ml = parseInt(mlMatch[1], 10);
      if (rawUnit.toLowerCase().includes("ml") || LIQUID_VOLUME_KEYWORDS.some((k) => combinedContext.includes(k))) {
        parsedSize = ml > 0 ? ml : 1;
        unitLabel = "ml";
        packLabel = "Bottle";
      } else {
        parsedSize = 1;
        unitLabel = rawUnit || "Bottle";
        packLabel = "Pack";
      }
    } else {
      // 3. Check legacy gram / weight pattern: "15GR", "25G", "15gm", "30g"
      const gramMatch = rawPack.match(/(\d+)\s*(?:g|gm|gr|gram|grams)\b/i);
      if (gramMatch) {
        const gm = parseInt(gramMatch[1], 10);
        if (
          rawUnit.toLowerCase().includes("g") ||
          rawUnit.toLowerCase().includes("gram") ||
          TUBE_WEIGHT_KEYWORDS.some((k) => combinedContext.includes(k))
        ) {
          parsedSize = gm > 0 ? gm : 1;
          unitLabel = "g";
          packLabel = "Tube";
        } else {
          parsedSize = 1;
          unitLabel = rawUnit || "Tube";
          packLabel = "Pack";
        }
      } else {
        // 4. Legacy integer prefix fallback (e.g. "10's", "10 Tab")
        const numMatch = rawPack.match(/(\d+)/);
        if (numMatch) {
          const num = parseInt(numMatch[1], 10);
          if (num > 1 && num <= 1000) {
            parsedSize = num;
          }
        }
      }
    }
  }

  // Keep user's explicit Unit (e.g. 500mg, 15g, 100ml, 1L).
  // Never fall back to `type` (Tablet/Syrup/Capsule) for `unitLabel`.
  if (rawUnit) {
    unitLabel = rawUnit;
  } else {
    unitLabel = "Unit";
  }

  // Pack container label can still reflect dosage form if provided without altering `unitLabel`
  if (rawType && TABLET_CAPSULE_KEYWORDS.some((k) => rawType.includes(k))) {
    packLabel = parsedSize >= 50 || multiMatch ? "Box" : "Strip";
  } else if (rawType && LIQUID_VOLUME_KEYWORDS.some((k) => rawType.includes(k))) {
    packLabel = "Bottle";
  } else if (rawType && TUBE_WEIGHT_KEYWORDS.some((k) => rawType.includes(k))) {
    packLabel = "Tube";
  } else if (parsedSize > 1 && (unitLabel.toLowerCase().includes("tab") || unitLabel.toLowerCase().includes("cap"))) {
    packLabel = parsedSize >= 50 || multiMatch ? "Box" : "Strip";
  }

  const isConvertible = parsedSize > 1;

  return {
    packSize: Math.max(1, parsedSize),
    isConvertible,
    packLabel,
    unitLabel,
    baseUnit: unitLabel,
    isAmbiguous,
    rawPack,
  };
}

/**
 * Standard authoritative stock formula:
 * Stock = (Qty × Units Per Pack) + Extra Qty
 */
export function calculateStock(qtyPacks: number, extraQty: number, packSize: number): number {
  const q = Math.max(0, Number(qtyPacks) || 0);
  const extra = Math.max(0, Number(extraQty) || 0);
  const size = Math.max(1, Number(packSize) || 1);
  return q * size + extra;
}

/**
 * Alias for backward compatibility with existing codebase
 */
export const calculateTotalUnits = calculateStock;

/**
 * Proportional Base-Unit MRP calculation:
 * Base-unit price = Pack MRP ÷ Units Per Pack
 * e.g. Pack = 10, Pack MRP = 100 -> ₹10.00
 * e.g. Pack = 10x10 (100 units), Pack MRP = 201.56 -> ₹2.0156
 */
export function calculateUnitMrp(packMrp: number, packSize: number): number {
  const size = Math.max(1, Number(packSize) || 1);
  const mrp = Math.max(0, Number(packMrp) || 0);
  if (size <= 1) return mrp;
  return Math.round((mrp / size) * 10000) / 10000;
}

/**
 * Proportional Base-Unit Purchase Rate:
 * Base-unit purchase rate = Pack Purchase Rate ÷ Units Per Pack
 */
export function calculateUnitPurchaseRate(packRate: number, packSize: number): number {
  const size = Math.max(1, Number(packSize) || 1);
  const rate = Math.max(0, Number(packRate) || 0);
  if (size <= 1) return rate;
  return Math.round((rate / size) * 10000) / 10000;
}

/**
 * Formats total base units into clean primary and breakdown displays:
 * e.g. 56 tablets (pack size 10) ->
 * primary: "56 Tablets"
 * breakdown: "5 Packs + 6 Tablets"
 */
function formatUnitWord(count: number, label: string): string {
  const clean = (label || "Unit").trim() || "Unit";
  // Do not append "s" to measurement/strength units such as 100ml, 15g, 500mg, ml, g, mg, mcg
  if (/\d/.test(clean) || /^(?:ml|l|g|gm|gr|mg|mcg|iu)$/i.test(clean) || clean.endsWith("s")) {
    return clean;
  }
  return count === 1 ? clean : `${clean}s`;
}

export function formatStockDisplay(
  stock: number,
  packSize: number,
  unitLabel: string = "Unit",
  packLabel: string = "Pack"
): { primary: string; breakdown: string; full: string } {
  const s = Math.max(0, Number(stock) || 0);
  const size = Math.max(1, Number(packSize) || 1);

  const uName = formatUnitWord(s, unitLabel);
  const primary = `${s.toLocaleString("en-IN")} ${uName}`;

  if (size <= 1) {
    return { primary, breakdown: primary, full: primary };
  }

  const packs = Math.floor(s / size);
  const loose = s % size;
  const pName = formatUnitWord(packs, packLabel);
  const lName = formatUnitWord(loose, unitLabel);

  let breakdown = "";
  if (packs > 0 && loose > 0) {
    breakdown = `${packs} ${pName} + ${loose} ${lName}`;
  } else if (packs > 0) {
    breakdown = `${packs} ${pName}`;
  } else {
    breakdown = `${loose} ${lName}`;
  }

  const full = `${primary} (${breakdown})`;
  return { primary, breakdown, full };
}

/**
 * Backward compatibility alias
 */
export function formatStockBreakdown(
  stock: number,
  packSize: number,
  packLabel: string = "Pack",
  unitLabel: string = "Unit"
): string {
  return formatStockDisplay(stock, packSize, unitLabel, packLabel).breakdown;
}

export type MedicineValuation = {
  packSize: number;
  stockUnits: number;
  packPurchaseRate: number;
  unitPurchaseRate: number;
  packMrp: number;
  unitMrp: number;
  purchaseValuation: number;       // Math.round(stockUnits * unitPurchaseRate)
  retailValuation: number;         // Math.round(stockUnits * unitMrp)
  exactPurchaseValuation: number;   // stockUnits * unitPurchaseRate
  exactRetailValuation: number;     // stockUnits * unitMrp
};

/**
 * Standard central valuation calculator.
 *
 * Guaranteed formula:
 * Purchase Valuation = Stock in Base Units × (Purchase Rate per Pack ÷ Units per Pack)
 * Retail Valuation = Stock in Base Units × (MRP per Pack ÷ Units per Pack)
 *
 * Row-level valuation and summary cards use this exact same formula.
 */
export function calculateMedicineValuation(
  medicine: {
    stock?: number | null;
    mrp?: number | null;
    cost?: number | null;
    new_rate?: number | null;
    pack?: number | string | null;
    unit?: string | null;
    units?: string | null;
    type?: string | null;
    name?: string | null;
  }
): MedicineValuation {
  const stockUnits = Math.max(0, Number(medicine.stock) || 0);
  const pInfo = parsePackInfo(medicine);
  const packSize = Math.max(1, pInfo.packSize || 1);

  const packMrp = Math.max(0, Number(medicine.mrp) || 0);
  const packPurchaseRate =
    medicine.new_rate !== undefined && medicine.new_rate !== null
      ? Number(medicine.new_rate) || 0
      : Number(medicine.cost) || 0;

  const unitMrp = packSize > 1 ? packMrp / packSize : packMrp;
  const unitPurchaseRate = packSize > 1 ? packPurchaseRate / packSize : packPurchaseRate;

  const exactRetailValuation = stockUnits * unitMrp;
  const exactPurchaseValuation = stockUnits * unitPurchaseRate;

  const retailValuation = Math.round(exactRetailValuation);
  const purchaseValuation = Math.round(exactPurchaseValuation);

  return {
    packSize,
    stockUnits,
    packPurchaseRate,
    unitPurchaseRate,
    packMrp,
    unitMrp,
    purchaseValuation,
    retailValuation,
    exactPurchaseValuation,
    exactRetailValuation,
  };
}
