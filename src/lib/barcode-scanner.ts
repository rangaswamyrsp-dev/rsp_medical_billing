import type { Medicine } from "@/data/medicines";

/**
 * Physical USB / Bluetooth Keyboard-Wedge Barcode Scanner Utilities
 *
 * Designed to capture rapid barcode keystrokes followed by `Enter` without
 * interfering with normal typing in inputs, textareas, forms, or app shortcuts.
 */

export type BarcodeValidationResult =
  | { valid: true; code: string }
  | { valid: false; reason: string };

const MAX_BARCODE_LENGTH = 64;
const MIN_BARCODE_LENGTH = 2;
const SCANNER_KEY_GAP_MS = 120;
const SCANNER_FAST_BURST_GAP_MS = 85;

/**
 * Validates that a scanned string is a clean single-value Medicine Code / Barcode
 * (never a URL, JSON object, multi-word phrase, or control sequence).
 */
export function validateScannedBarcode(rawInput: string): BarcodeValidationResult {
  const cleaned = (rawInput ?? "").replace(/[\r\n\t]+/g, "").trim();
  if (!cleaned) {
    return { valid: false, reason: "Empty barcode input." };
  }
  if (cleaned.length < MIN_BARCODE_LENGTH || cleaned.length > MAX_BARCODE_LENGTH) {
    return { valid: false, reason: `Barcode length must be between ${MIN_BARCODE_LENGTH} and ${MAX_BARCODE_LENGTH} characters.` };
  }
  if (/^https?:\/\//i.test(cleaned) || cleaned.includes("?") || cleaned.includes("{") || cleaned.includes("}")) {
    return { valid: false, reason: "Barcode must contain only a Medicine Code, not URLs or JSON." };
  }
  if (!/^[A-Za-z0-9\-_./+]+$/.test(cleaned)) {
    return { valid: false, reason: "Invalid characters in barcode." };
  }
  return { valid: true, code: cleaned };
}

/**
 * Returns true if the target element is an editable form control where normal
 * user typing should never be intercepted globally.
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== "string") return false;
  const el = target as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Tracks keystroke timing bursts inside a dual-purpose input (like the Billing search box)
 * so we can accurately distinguish a physical scanner burst (`ACA0002` + `Enter`)
 * from slow manual typing.
 */
export class ScannerBurstTracker {
  private count = 0;
  private lastTime = 0;
  private maxGap = 0;

  recordKey(key: string, now = Date.now()): void {
    if (key.length !== 1) return;
    if (this.lastTime === 0 || now - this.lastTime > 150) {
      this.count = 1;
      this.maxGap = 0;
    } else {
      const gap = now - this.lastTime;
      this.count += 1;
      if (gap > this.maxGap) this.maxGap = gap;
    }
    this.lastTime = now;
  }

  isRecentScannerBurst(now = Date.now()): boolean {
    if (this.count < 3) return false;
    if (now - this.lastTime > 180) return false;
    return this.maxGap <= SCANNER_FAST_BURST_GAP_MS;
  }

  reset(): void {
    this.count = 0;
    this.lastTime = 0;
    this.maxGap = 0;
  }
}

/**
 * Creates a reusable keyboard-wedge buffer for global scanning when focus is not
 * inside a standard text input / form.
 */
export function createKeyboardWedgeListener(onBarcode: (code: string) => void) {
  let buffer = "";
  let lastCharAt = 0;
  let lastDispatchedCode = "";
  let lastDispatchedAt = 0;
  const handledEvents = new WeakSet<KeyboardEvent>();

  const reset = () => {
    buffer = "";
    lastCharAt = 0;
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (handledEvents.has(e) || e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^F\d{1,2}$/.test(e.key) || e.key === "Escape" || e.key === "Tab") {
      reset();
      return;
    }

    // Never interfere with normal text inputs, search fields, forms, or textareas.
    if (isEditableElement(e.target)) {
      reset();
      return;
    }

    const now = Date.now();

    if (e.key === "Enter") {
      if (buffer.length >= MIN_BARCODE_LENGTH && now - lastCharAt <= 250) {
        const candidate = buffer;
        reset();
        e.preventDefault();
        e.stopPropagation();
        handledEvents.add(e);

        const validation = validateScannedBarcode(candidate);
        if (!validation.valid) {
          return;
        }
        // Guard against hardware double-Enter bounce within 200ms,
        // while allowing deliberate repeated scans (>= 200ms apart).
        if (
          validation.code.toUpperCase() === lastDispatchedCode.toUpperCase() &&
          now - lastDispatchedAt < 200
        ) {
          return;
        }
        lastDispatchedCode = validation.code;
        lastDispatchedAt = now;
        onBarcode(validation.code);
      } else {
        reset();
      }
      return;
    }

    if (e.key.length === 1) {
      if (lastCharAt > 0 && now - lastCharAt > SCANNER_KEY_GAP_MS) {
        buffer = "";
      }
      if (buffer.length < MAX_BARCODE_LENGTH) {
        buffer += e.key;
        lastCharAt = now;
      }
    }
  };

  return {
    handleKeyDown,
    reset,
    /** Expose buffer state for testing */
    getBuffer: () => buffer,
  };
}

function normalizeSearchName(s: string): string {
  return (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export type FilterSearchOptions = {
  /** Also search supplier, HSN, dosage type, and category (used in Inventory & Medicine Master). */
  includeExtraFields?: boolean;
};

/**
 * Search medicines using a unified contract across RSP MediBill:
 * - Medicine ID (`code` / `id` / `medicineId`): EXACT matching only (never partial `code.includes`)
 * - Medicine Name / Brand / Composition / Batch / Location (+ optional extra fields): partial matching
 * Results are ordered: exact Medicine ID match -> name startsWith -> name includes -> in-stock first.
 */
export function filterSearchMedicines(
  medicines: Medicine[],
  rawQuery: string,
  opts?: FilterSearchOptions,
): Medicine[] {
  const raw = (rawQuery || "").trim();
  if (!raw) return opts?.includeExtraFields ? medicines : [];

  const q = raw.toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  const normQ = normalizeSearchName(raw);
  const extra = Boolean(opts?.includeExtraFields);

  const matchingMedicines = medicines.filter((m) => {
    const name = (m.name || "").toLowerCase();
    const comp = (m.generic || "").toLowerCase();
    const brand = (m.company || "").toLowerCase();
    const batch = (m.batch || "").toLowerCase();
    const id = (m.id || "").toLowerCase();
    const code = (m.code || "").toLowerCase();
    const medicineId = (m.medicineId || "").toLowerCase();
    const rack = (m.rack || "").toLowerCase();
    const box = (m.box_no || "").toLowerCase();
    const supplier = extra ? (m.supplier || "").toLowerCase() : "";
    const hsn = extra ? (m.hsn || "").toLowerCase() : "";
    const type = extra ? (m.type || "").toLowerCase() : "";
    const category = extra ? (m.category || "").toLowerCase() : "";

    // Exact match on Medicine ID (`code` / `id` / `medicineId`) or exact batch
    if (
      id === q ||
      (code && code === q) ||
      (medicineId && medicineId === q) ||
      (batch && batch === q)
    ) {
      return true;
    }

    // Normalized partial match on Medicine Name
    if (normQ.length > 0 && normalizeSearchName(m.name).includes(normQ)) return true;

    // Multi-word partial search across non-ID text fields (NEVER partial Medicine ID)
    return tokens.every(
      (t) =>
        name.includes(t) ||
        comp.includes(t) ||
        brand.includes(t) ||
        batch.includes(t) ||
        rack.includes(t) ||
        box.includes(t) ||
        (extra &&
          (supplier.includes(t) ||
            hsn.includes(t) ||
            type.includes(t) ||
            category.includes(t)))
    );
  });

  matchingMedicines.sort((a, b) => {
    const aName = (a.name || "").toLowerCase();
    const bName = (b.name || "").toLowerCase();
    const aId = (a.id || "").toLowerCase();
    const bId = (b.id || "").toLowerCase();
    const aCode = (a.code || "").toLowerCase();
    const bCode = (b.code || "").toLowerCase();
    const aMedId = (a.medicineId || "").toLowerCase();
    const bMedId = (b.medicineId || "").toLowerCase();

    const aExact = aId === q || aCode === q || (aMedId && aMedId === q);
    const bExact = bId === q || bCode === q || (bMedId && bMedId === q);
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;

    const aStarts = aName.startsWith(q);
    const bStarts = bName.startsWith(q);
    if (aStarts && !bStarts) return -1;
    if (!aStarts && bStarts) return 1;

    const aHas = aName.includes(q);
    const bHas = bName.includes(q);
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;

    if (a.stock > 0 && b.stock <= 0) return -1;
    if (b.stock > 0 && a.stock <= 0) return 1;

    return aName.localeCompare(bName);
  });

  return matchingMedicines;
}

export type BatchScanDecision =
  | { action: "out_of_stock"; medicine: Medicine }
  | { action: "all_expired"; medicine: Medicine }
  | { action: "not_found" }
  | { action: "auto_add"; medicine: Medicine; isIncrement: boolean }
  | { action: "stock_limit"; medicine: Medicine; available: number; inCartQty: number; alternatives: Medicine[] }
  | { action: "select_batch"; availableBatches: Medicine[] };

/**
 * Resolves batch selection rules for scanned / exact-ID medicine lookups:
 * - Excludes expired and zero-stock batches from selection.
 * - Single eligible record (including no batch number) -> auto_add (no popup).
 * - Multiple eligible records -> increments if one matching batch is already active in cart
 *   and has remaining stock; otherwise returns select_batch with eligible FEFO-sorted batches.
 */
export function resolveBatchScanDecision(
  allMatches: Medicine[],
  cartItems: Array<{ id: string; qty?: number }>,
  isExpiredFn: (expiry?: string) => boolean,
): BatchScanDecision {
  const availableBatches = allMatches.filter(
    (m) => !isExpiredFn(m.expiry) && (Number(m.stock) || 0) > 0,
  );
  const outOfStockBatches = allMatches.filter(
    (m) => !isExpiredFn(m.expiry) && (Number(m.stock) || 0) <= 0,
  );
  const expiredBatches = allMatches.filter((m) => isExpiredFn(m.expiry));

  if (availableBatches.length === 0) {
    if (outOfStockBatches.length > 0) {
      return { action: "out_of_stock", medicine: outOfStockBatches[0] };
    }
    if (expiredBatches.length > 0) {
      return { action: "all_expired", medicine: expiredBatches[0] };
    }
    return { action: "not_found" };
  }

  // Only ONE eligible record (whether it has a batch number or not): auto-add without popup
  if (availableBatches.length === 1) {
    const target = availableBatches[0];
    const cartRow = cartItems.find((it) => it.id === target.id);
    const avail = Math.max(0, Number(target.stock) || 0);
    if (cartRow) {
      const curQty = cartRow.qty || 1;
      if (curQty + 1 > avail) {
        return {
          action: "stock_limit",
          medicine: target,
          available: avail,
          inCartQty: curQty,
          alternatives: [],
        };
      }
      return { action: "auto_add", medicine: target, isIncrement: true };
    }
    return { action: "auto_add", medicine: target, isIncrement: false };
  }

  // Multiple eligible records: check if exactly one is already in cart with remaining stock
  const inCartMatches = availableBatches.filter((b) =>
    cartItems.some((it) => it.id === b.id),
  );
  if (inCartMatches.length === 1) {
    const activeBatch = inCartMatches[0];
    const cartRow = cartItems.find((it) => it.id === activeBatch.id);
    const avail = Math.max(0, Number(activeBatch.stock) || 0);
    const curQty = cartRow?.qty || 1;
    if (curQty + 1 <= avail) {
      return { action: "auto_add", medicine: activeBatch, isIncrement: true };
    }
    const remainingAlternatives = availableBatches.filter((b) => {
      const row = cartItems.find((it) => it.id === b.id);
      return !row || (row.qty || 1) < (Number(b.stock) || 0);
    });
    return {
      action: "stock_limit",
      medicine: activeBatch,
      available: avail,
      inCartQty: curQty,
      alternatives: remainingAlternatives,
    };
  }

  return { action: "select_batch", availableBatches };
}

