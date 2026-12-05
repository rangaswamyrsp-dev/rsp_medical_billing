// ── Medicines Supabase Service (Tenant-isolated) ─────────────────────────────
//
// Interacts with `public.medicines` in Supabase.
// Every query is strictly filtered/scoped by `tenant_id`.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import { ensureShopSupabaseSession } from "@/lib/shop-auth-supabase";
import { parseNumericPack } from "@/lib/medicine-units";
import type { Medicine } from "@/data/medicines";

type DbMedicineRow = {
  id: string;
  tenant_id: string;
  code: string | null;
  medicine_id?: string | null;
  name: string;
  generic?: string | null;
  company: string | null;
  supplier?: string | null;
  supplier_id?: string | null;
  hsn?: string | null;
  pack?: number | string | null;
  batch: string;
  expiry: string;
  mrp: number;
  cost: number;
  old_rate?: number | null;
  new_rate?: number | null;
  gst: number;
  stock: number;
  units?: string | null;
  type?: string | null;
  category?: string | null;
  box_no?: string | null;
  rack: string | null;
  storage_locked?: boolean | null;
  storage_status?: string | null;
  min_stock: number;
  schedule_h: boolean;
  invoice_no?: string | null;
  created_at: string;
  updated_at: string;
};

function rowToMedicine(row: DbMedicineRow): Medicine {
  const costVal = Number(row.cost) || Number(row.new_rate) || 0;
  const mrpVal = Number(row.mrp) || 0;

  // Safe category resolution: preserve "Branded", "Generic", or "Local" from DB category column
  const rawDbCategory = (row.category || "").trim();
  const rawDbCatLower = rawDbCategory.toLowerCase();
  let category: string = "Branded";
  let generic: string | undefined = row.generic ? row.generic.trim() : undefined;

  const rawGenericLower = (row.generic || "").trim().toLowerCase();
  const rawBoxLower = (row.box_no || "").trim().toLowerCase();

  if (rawDbCatLower === "generic") {
    category = "Generic";
  } else if (rawDbCatLower === "local") {
    category = "Local";
  } else if (rawDbCatLower === "branded") {
    category = "Branded";
  } else if (rawBoxLower === "generic" || rawGenericLower === "generic") {
    category = "Generic";
    if (rawGenericLower === "generic") {
      generic = undefined;
    }
  } else if (rawBoxLower === "local" || rawGenericLower === "local") {
    category = "Local";
    if (rawGenericLower === "local") {
      generic = undefined;
    }
  } else if (rawBoxLower === "branded" || rawGenericLower === "branded") {
    category = "Branded";
    if (rawGenericLower === "branded") {
      generic = undefined;
    }
  } else {
    category = "Branded";
  }

  const resolvedCode = row.code?.trim() || row.medicine_id?.trim() || undefined;

  return {
    id: row.id,
    code: resolvedCode,
    medicineId: row.medicine_id?.trim() || undefined,
    name: row.name,
    generic: generic || undefined,
    company: row.company ?? "",
    supplier: row.supplier ?? undefined,
    supplierId: row.supplier_id ?? undefined,
    hsn: row.hsn ?? undefined,
    pack: parseNumericPack(row.pack, { allowLegacyCompound: true }),
    batch: row.batch,
    expiry: row.expiry,
    mrp: mrpVal,
    cost: costVal,
    old_rate: row.old_rate !== null && row.old_rate !== undefined ? Number(row.old_rate) : undefined,
    new_rate: row.new_rate !== null && row.new_rate !== undefined ? Number(row.new_rate) : (costVal || undefined),
    profit: Math.max(0, mrpVal - costVal),
    gst: Number(row.gst) || 0,
    stock: Number(row.stock) || 0,
    units: row.units?.trim() || undefined,
    box_no:
      row.box_no &&
      row.box_no !== "Branded" &&
      row.box_no !== "Generic" &&
      row.box_no !== "Local"
        ? row.box_no
        : undefined,
    rack: row.rack ?? undefined,
    storageLocked: Boolean(row.storage_locked),
    storageStatus:
      row.storage_status === "locked" || row.storage_locked
        ? "locked"
        : row.rack || cleanStorageBox(row.box_no)
          ? "assigned"
          : "unassigned",
    min_stock: row.min_stock !== null && row.min_stock !== undefined ? Number(row.min_stock) : 10,
    schedule_h: Boolean(row.schedule_h),
    category,
    type: row.type?.trim() || undefined,
    invoiceNo: row.invoice_no ?? undefined,
    created_at: row.created_at || undefined,
  };
}

function medicineToRow(tenantId: string, m: Medicine): Record<string, any> {
  const currentRate = m.new_rate !== undefined ? Number(m.new_rate) : (m.cost !== undefined ? Number(m.cost) : 0);
  const rawCatLower = (m.category || "").trim().toLowerCase();
  const normalizedCategory =
    rawCatLower === "generic" ? "Generic" : rawCatLower === "local" ? "Local" : "Branded";
  const row: Record<string, any> = {
    id: m.id,
    tenant_id: tenantId,
    code: m.code || null,
    name: m.name.trim(),
    generic: m.generic?.trim() || null,
    company: m.company?.trim() || null,
    supplier: m.supplier?.trim() || null,
    supplier_id: m.supplierId || null,
    hsn: m.hsn?.trim() || null,
    pack: parseNumericPack(m.pack) ?? null,
    batch: m.batch.trim(),
    expiry: m.expiry.trim(),
    mrp: Number(m.mrp) || 0,
    cost: currentRate,
    old_rate: m.old_rate !== undefined ? Number(m.old_rate) : null,
    new_rate: currentRate,
    gst: Number(m.gst) || 0,
    stock: Number(m.stock) || 0,
    units: m.units?.trim() || null,
    type: m.type?.trim() || null,
    box_no:
      m.box_no &&
      m.box_no !== "Branded" &&
      m.box_no !== "Generic" &&
      m.box_no !== "Local"
        ? m.box_no.trim()
        : null,
    category: normalizedCategory,
    rack: m.rack?.trim() || null,
    min_stock: m.min_stock !== undefined ? Number(m.min_stock) : 10,
    schedule_h: Boolean(m.schedule_h),
    updated_at: new Date().toISOString(),
  };
  if (m.invoiceNo && m.invoiceNo.trim()) {
    row.invoice_no = m.invoiceNo.trim();
  }
  return row;
}

// ── READ ──────────────────────────────────────────────────────────────────────

export type BarcodeLookupStatus =
  | "ok"
  | "invalid_barcode"
  | "not_found"
  | "unauthorized"
  | "db_error";

export type BarcodeLookupResult = {
  code: string;
  medicines: Medicine[];
  status: BarcodeLookupStatus;
  error: string | null;
};

function compareExpiryFefo(a: Medicine, b: Medicine): number {
  const parseExp = (exp?: string) => {
    if (!exp) return Number.MAX_SAFE_INTEGER;
    const m = exp.trim().match(/^(\d{4})-(\d{1,2})/);
    if (!m) return Number.MAX_SAFE_INTEGER;
    return parseInt(m[1], 10) * 100 + parseInt(m[2], 10);
  };
  const now = new Date();
  const curYM = now.getFullYear() * 100 + (now.getMonth() + 1);
  const expA = parseExp(a.expiry);
  const expB = parseExp(b.expiry);
  const aExpired = expA < curYM;
  const bExpired = expB < curYM;
  if (aExpired !== bExpired) return aExpired ? 1 : -1;

  const aInStock = (Number(a.stock) || 0) > 0;
  const bInStock = (Number(b.stock) || 0) > 0;
  if (aInStock !== bInStock) return aInStock ? -1 : 1;

  if (expA !== expB) return expA - expB;
  return (a.batch || "").localeCompare(b.batch || "");
}

/**
 * Exact Medicine Code lookup in Supabase `public.medicines` scoped strictly by `tenant_id`.
 * Never uses partial matching (`ILIKE`) or searches by medicine name.
 * Returns all matching batch rows intact, sorted by FEFO (non-expired, in-stock, earliest expiry first).
 */
export async function sb_lookupMedicinesByCode(
  tenantId: string,
  scannedCode: string,
): Promise<BarcodeLookupResult> {
  const cleanTenantId = (tenantId ?? "").trim();
  if (!cleanTenantId) {
    return {
      code: "",
      medicines: [],
      status: "unauthorized",
      error: "Unauthorized tenant access: missing shop tenant ID.",
    };
  }

  const cleanCode = (scannedCode ?? "").trim();
  if (!cleanCode || cleanCode.length < 2 || cleanCode.length > 64 || /[\s?&#{}<>\r\n]/.test(cleanCode)) {
    return {
      code: cleanCode,
      medicines: [],
      status: "invalid_barcode",
      error: "Invalid barcode format.",
    };
  }

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return {
      code: cleanCode,
      medicines: [],
      status: "unauthorized",
      error: sessionCheck.error || "Unauthorized shop session.",
    };
  }

  const upperCode = cleanCode.toUpperCase();

  try {
    let query = supabase
      .from("medicines")
      .select("*")
      .eq("tenant_id", cleanTenantId);

    query = cleanCode === upperCode
      ? query.eq("code", upperCode)
      : query.in("code", [cleanCode, upperCode]);

    const { data, error } = await query;

    if (error) {
      const msg = error.message || "Database query failed";
      const isAuthErr = error.code === "42501" || /permission|unauthorized|rls|jwt/i.test(msg);
      return {
        code: cleanCode,
        medicines: [],
        status: isAuthErr ? "unauthorized" : "db_error",
        error: msg,
      };
    }

    let rows = (data ?? []) as DbMedicineRow[];

    // Exact ID fallback only for legacy rows without a `code` whose label fell back to `m.id`
    if (rows.length === 0) {
      const { data: idRows, error: idErr } = await supabase
        .from("medicines")
        .select("*")
        .eq("tenant_id", cleanTenantId)
        .eq("id", cleanCode);

      if (idErr) {
        return {
          code: cleanCode,
          medicines: [],
          status: "db_error",
          error: idErr.message,
        };
      }
      rows = (idRows ?? []) as DbMedicineRow[];
    }

    if (rows.length === 0) {
      return {
        code: cleanCode,
        medicines: [],
        status: "not_found",
        error: null,
      };
    }

    const medicines = rows.map(rowToMedicine).sort(compareExpiryFefo);
    return {
      code: medicines[0].code || cleanCode,
      medicines,
      status: "ok",
      error: null,
    };
  } catch (err: any) {
    return {
      code: cleanCode,
      medicines: [],
      status: "db_error",
      error: err?.message || "Unable to connect to Supabase.",
    };
  }
}

export async function sb_searchMedicines(
  tenantId: string,
  searchQuery: string,
): Promise<{ medicines: Medicine[]; error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { medicines: [], error: "Tenant ID required" };
  const clean = searchQuery.trim();
  if (!clean) return { medicines: [], error: null };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { medicines: [], error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  // Exact matching for Medicine ID (`code`), partial matching for Name / Composition / Brand / Batch
  const safeClean = clean.replace(/[,()]/g, "");
  const exactCodeUpper = safeClean.toUpperCase();
  const { data, error } = await supabase
    .from("medicines")
    .select("*")
    .eq("tenant_id", cleanTenantId)
    .or(`code.eq.${exactCodeUpper},name.ilike.%${safeClean}%,generic.ilike.%${safeClean}%,company.ilike.%${safeClean}%,batch.ilike.%${safeClean}%`)
    .limit(30);

  if (error) return { medicines: [], error: error.message };
  return {
    medicines: (data ?? []).map((r) => rowToMedicine(r as DbMedicineRow)),
    error: null,
  };
}

export async function sb_fetchMedicines(tenantId: string): Promise<{ medicines: Medicine[]; error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { medicines: [], error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { medicines: [], error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const PAGE_SIZE = 1000;
  const allRows: DbMedicineRow[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("medicines")
      .select("*")
      .eq("tenant_id", cleanTenantId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) return { medicines: [], error: error.message };

    const page = (data ?? []) as DbMedicineRow[];
    allRows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return {
    medicines: allRows.map((r) => rowToMedicine(r)),
    error: null,
  };
}

// ── CREATE ────────────────────────────────────────────────────────────────────

export async function sb_insertMedicine(tenantId: string, medicine: Medicine): Promise<{ error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const row = medicineToRow(cleanTenantId, medicine);
  let { error } = await supabase
    .from("medicines")
    .insert(row);

  // Backward-compatibility if optional invoice_no column migration 030 is pending in live DB
  if (
    error &&
    row.invoice_no !== undefined &&
    (error.code === "PGRST204" || error.message?.includes("invoice_no"))
  ) {
    const { invoice_no: _omit, ...fallbackRow } = row;
    const retry = await supabase.from("medicines").insert(fallbackRow);
    error = retry.error;
  }

  return { error: error?.message ?? null };
}

// ── UPDATE ────────────────────────────────────────────────────────────────────

function buildMedicineUpdatePayload(patch: Partial<Medicine>): Record<string, any> {
  const updateData: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) updateData.name = patch.name.trim();
  if (patch.generic !== undefined) updateData.generic = patch.generic?.trim() || null;
  if (patch.company !== undefined) updateData.company = patch.company?.trim() || null;
  if (patch.supplier !== undefined) updateData.supplier = patch.supplier?.trim() || null;
  if (patch.supplierId !== undefined) updateData.supplier_id = patch.supplierId || null;
  if (patch.hsn !== undefined) updateData.hsn = patch.hsn?.trim() || null;
  if (patch.pack !== undefined) {
    const parsedPack = parseNumericPack(patch.pack);
    if (parsedPack !== undefined) {
      updateData.pack = parsedPack;
    }
  }
  if (patch.batch !== undefined && patch.batch.trim()) updateData.batch = patch.batch.trim();
  if (patch.expiry !== undefined && patch.expiry.trim()) updateData.expiry = patch.expiry.trim();
  if (patch.mrp !== undefined) updateData.mrp = Number(patch.mrp) || 0;
  if (patch.cost !== undefined) updateData.cost = Number(patch.cost) || 0;
  if (patch.old_rate !== undefined) updateData.old_rate = Number(patch.old_rate);
  if (patch.new_rate !== undefined) {
    updateData.new_rate = Number(patch.new_rate);
    updateData.cost = Number(patch.new_rate);
  }
  if (patch.gst !== undefined) updateData.gst = Number(patch.gst) || 0;
  if (patch.stock !== undefined) updateData.stock = Number(patch.stock) || 0;
  if (patch.units !== undefined && patch.units.trim()) {
    updateData.units = patch.units.trim();
  }
  if (patch.type !== undefined && patch.type.trim()) {
    updateData.type = patch.type.trim();
  }
  if (patch.category !== undefined && patch.category.trim()) {
    const c = patch.category.trim().toLowerCase();
    updateData.category = c === "generic" ? "Generic" : c === "local" ? "Local" : "Branded";
  }
  if (patch.box_no !== undefined) updateData.box_no = patch.box_no?.trim() || null;
  if (patch.code !== undefined) updateData.code = patch.code?.trim() || null;
  if (patch.rack !== undefined) updateData.rack = patch.rack?.trim() || null;
  if (patch.min_stock !== undefined) updateData.min_stock = Number(patch.min_stock);
  if (patch.schedule_h !== undefined) updateData.schedule_h = Boolean(patch.schedule_h);
  if (patch.invoiceNo !== undefined) updateData.invoice_no = patch.invoiceNo?.trim() || null;
  return updateData;
}

export async function sb_updateMedicine(
  tenantId: string,
  id: string,
  patch: Partial<Medicine>,
): Promise<{ error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const updateData = buildMedicineUpdatePayload(patch);

  const { error } = await supabase
    .from("medicines")
    .update(updateData)
    .eq("id", id)
    .eq("tenant_id", cleanTenantId);

  return { error: error?.message ?? null };
}

export async function sb_bulkUpdateMedicines(
  tenantId: string,
  updates: Array<{ id: string; patch: Partial<Medicine> }>,
): Promise<{ updatedCount: number; error: string | null }> {
  if (updates.length === 0) return { updatedCount: 0, error: null };
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { updatedCount: 0, error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { updatedCount: 0, error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const CHUNK_SIZE = 25;
  let updatedCount = 0;

  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map(async (item) => {
        const updateData = buildMedicineUpdatePayload(item.patch);
        const { error } = await supabase
          .from("medicines")
          .update(updateData)
          .eq("id", item.id)
          .eq("tenant_id", cleanTenantId);
        return error;
      }),
    );

    const firstError = results.find(Boolean);
    if (firstError) {
      return { updatedCount, error: firstError.message };
    }
    updatedCount += chunk.length;
  }

  return { updatedCount, error: null };
}

// ── DELETE ────────────────────────────────────────────────────────────────────

export async function sb_deleteMedicine(tenantId: string, id: string): Promise<{ error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const { error } = await supabase
    .from("medicines")
    .delete()
    .eq("id", id)
    .eq("tenant_id", cleanTenantId);

  return { error: error?.message ?? null };
}

// ── BULK INSERT ───────────────────────────────────────────────────────────────

export async function sb_bulkInsertMedicines(tenantId: string, list: Medicine[]): Promise<{ error: string | null }> {
  if (list.length === 0) return { error: null };
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required for medicine import" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const rows = list.map((m) => ({
    ...medicineToRow(cleanTenantId, m),
    tenant_id: cleanTenantId,
  }));
  const CHUNK_SIZE = 200;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase
      .from("medicines")
      .insert(chunk);

    if (error) return { error: error.message };
  }

  return { error: null };
}

// ── MEDICINE CODE GENERATION (Format: ACA0001, ACE0001..ACE0006) ─────────────
//
// Generates permanent, unique medicine codes from the database in the format:
//   First 3 alphabetic letters of medicine name + 4-digit sequential number.
// Examples:
//   ACARDIS         → ACA0001
//   ACE CLO PLUS    → ACE0001
//   Next with ACE   → ACE0002, ACE0003...
//   ACI...          → ACI0001, ACI0002...
//
// Rules:
//   - Each prefix maintains its own sequence per tenant.
//   - Generated automatically and atomically via Supabase RPC or DB query fallback.
//   - Existing codes (e.g. MED-000853, M0001) are strictly preserved and never overwritten.
// ─────────────────────────────────────────────────────────────────────────────

/** Extract first 3 alphabetic letters uppercase (ignoring spaces, digits, and special chars). */
export function extractMedicinePrefix(name: string): string {
  const alpha = (name ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  if (alpha.length >= 3) return alpha.slice(0, 3);
  if (alpha.length > 0) return alpha.padEnd(3, "X");
  return "MED";
}

/** Format a prefix and sequence number into a 4-digit code: e.g. "ACE" + 1 → "ACE0001". */
export function formatMedicineId(prefix: string, seq: number): string {
  const safePfx = (prefix || "MED").toUpperCase().slice(0, 3).padEnd(3, "X");
  return safePfx + String(Math.max(1, seq)).padStart(4, "0");
}

/** Parse sequence number from a 4-digit code matching the prefix (e.g. "ACE0002" → 2). Returns -1 if not matching. */
export function parsePrefixCodeSeq(code: string | null | undefined, prefix: string): number {
  if (!code) return -1;
  const safePfx = prefix.toUpperCase().slice(0, 3);
  const regex = new RegExp(`^${safePfx}(\\d{4,})$`, "i");
  const m = regex.exec(code.trim());
  return m ? parseInt(m[1], 10) : -1;
}

/**
 * Generate atomic sequential Medicine ID(s) for a given medicine name and tenant.
 * Uses the first 3 letters as prefix + 4-digit sequence (e.g. ACA0001, ACE0001).
 *
 * 1. Tries Supabase RPC `generate_medicine_id(p_tenant_id, p_med_name, p_count)`
 * 2. Fallback: queries maximum sequence of existing codes with this prefix from `medicines` table.
 */
export async function sb_generateMedicineId(
  tenantId: string,
  medName: string,
  count = 1,
): Promise<{ codes: string[]; error: string | null }> {
  if (!tenantId) return { codes: [], error: "Tenant ID required" };
  const prefix = extractMedicinePrefix(medName);

  // 1. Try Supabase RPC first
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      "generate_medicine_id",
      { p_tenant_id: tenantId, p_med_name: medName, p_count: count },
    );
    if (!rpcErr && Array.isArray(rpcData) && rpcData.length === count) {
      return { codes: rpcData as string[], error: null };
    }
  } catch {
    // RPC not available yet – proceed to fallback
  }

  // 2. Fallback: query existing codes matching this prefix for this tenant
  const { data, error } = await supabase
    .from("medicines")
    .select("code")
    .eq("tenant_id", tenantId)
    .ilike("code", `${prefix}%`);

  if (error) {
    console.warn("[medicines-supabase] sb_generateMedicineId fallback query error:", error.message);
  }

  let maxSeq = 0;
  (data ?? []).forEach((row) => {
    const n = parsePrefixCodeSeq(row.code, prefix);
    if (n > maxSeq) maxSeq = n;
  });

  const codes = Array.from({ length: count }, (_, i) => formatMedicineId(prefix, maxSeq + 1 + i));
  return { codes, error: null };
}

/** Backwards-compatible alias for existing callers. */
export async function sb_generateMedicineCode(
  tenantId: string,
  count = 1,
  medName = "MED",
): Promise<{ codes: string[]; error: string | null }> {
  return sb_generateMedicineId(tenantId, medName, count);
}

// ── MEDICINE NAME NORMALIZATION & DUPLICATE DETECTION ────────────────────────
//
// Normalization rule:
//   Convert letters to uppercase and remove all characters except A–Z and 0–9.
//   Ignore spaces, extra spaces, hyphens, slashes, and special characters.
//
// Examples:
//   "ACE CLO PLUS -AT" → "ACECLOPLUSAT"
//   "ACE CLO PLUS AT"   → "ACECLOPLUSAT"
//   "ACE  CLO  PLUS AT" → "ACECLOPLUSAT"
//   "ace-clo-plus-at"   → "ACECLOPLUSAT"
//   "PARACETAMOL 500 MG"→ "PARACETAMOL500MG"
//   "PARACETAMOL 650 MG"→ "PARACETAMOL650MG" (different strength → separate IDs!)
// ─────────────────────────────────────────────────────────────────────────────

/** Strip legacy classification markers ("Branded"/"Generic") stored in box_no */
export function cleanStorageBox(boxNo?: string | null): string {
  const b = (boxNo ?? "").trim();
  if (!b || b.toLowerCase() === "branded" || b.toLowerCase() === "generic") return "";
  return b;
}

/**
 * Resolve an existing medicine's storage location across batches using stable
 * medicine master identity (`medicineId` / `code`) first, falling back to
 * composite matching (`findMatchingMedicine`) only when code is absent.
 * Returns `null` if the medicine has no active storage assignment yet.
 */
export function resolveExistingMedicineStorageLocation(
  existingMedicines: Medicine[],
  candidate: {
    medicineId?: string | null;
    code?: string | null;
    name?: string | null;
    generic?: string | null;
    company?: string | null;
  },
): { rack: string; box_no: string; code?: string; medicineId?: string; isLocked: boolean } | null {
  const getValidLoc = (m: Medicine) => {
    const rack = (m.rack ?? "").trim();
    const box = cleanStorageBox(m.box_no);
    if (!rack && !box) return null;
    const isLocked = Boolean(m.storageLocked || m.storageStatus === "locked");
    return {
      rack,
      box_no: box,
      code: m.code,
      medicineId: m.medicineId,
      isLocked,
    };
  };

  // 1. Priority: Stable Medicine Master ID / Product Code across all batches
  const normId = (candidate.medicineId || candidate.code || "").trim().toUpperCase();
  if (normId) {
    const siblings = existingMedicines.filter((m) => {
      const mCode = (m.medicineId || m.code || "").trim().toUpperCase();
      return Boolean(mCode) && mCode === normId;
    });
    const lockedMatch = siblings.map(getValidLoc).find((loc) => loc && loc.isLocked);
    if (lockedMatch) return lockedMatch;
    const assignedMatch = siblings.map(getValidLoc).find(Boolean);
    if (assignedMatch) return assignedMatch;
  }

  // 2. Fallback: Composite name + generic + manufacturer match
  const candName = (candidate.name ?? "").trim();
  if (!candName) return null;
  const matched = findMatchingMedicine(
    { name: candName, generic: candidate.generic ?? undefined, company: candidate.company ?? undefined },
    existingMedicines,
  );
  if (!matched) return null;

  const directLoc = getValidLoc(matched);
  if (directLoc) return directLoc;

  // Check sibling batches sharing matched's code or normalized name
  const matchedCode = (matched.medicineId || matched.code || "").trim().toUpperCase();
  const matchedNormName = normalizeMedName(matched.name);
  const siblings = existingMedicines.filter((m) => {
    const mCode = (m.medicineId || m.code || "").trim().toUpperCase();
    if (matchedCode && mCode) return mCode === matchedCode;
    return normalizeMedName(m.name) === matchedNormName;
  });
  const lockedSib = siblings.map(getValidLoc).find((loc) => loc && loc.isLocked);
  if (lockedSib) return lockedSib;
  return siblings.map(getValidLoc).find(Boolean) ?? null;
}

/** Normalize medicine name strictly: uppercase letters and digits only ([A-Z0-9]). */
export function normalizeMedName(name: string): string {
  return (name ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Alias for compatibility. */
export const normaliseMedName = normalizeMedName;

export type MedicineDuplicateStatus =
  | "existing"     // Same normalized product (same name, strength, composition)
  | "review"       // Name matches but composition/strength/company differ
  | "new";         // Completely new medicine

export interface MedicineDuplicateResult {
  status: MedicineDuplicateStatus;
  /** The best-matching existing medicine (if status is "existing" or "review"). */
  match?: Medicine;
}

/**
 * Find an existing product matching candidate by normalized name, strength, and composition.
 * Differentiates strengths like 500 MG vs 650 MG.
 */
export function findMatchingMedicine(
  candidate: { name: string; generic?: string; company?: string },
  existingMedicines: Medicine[],
): Medicine | null {
  const normName = normalizeMedName(candidate.name);
  if (!normName) return null;

  // Filter existing medicines whose normalized name is identical
  const nameMatches = existingMedicines.filter(
    (m) => normalizeMedName(m.name) === normName,
  );
  if (nameMatches.length === 0) return null;

  // Check composition / generic if provided
  const candGen = normalizeMedName(candidate.generic ?? "");
  if (candGen) {
    const exactGen = nameMatches.filter(
      (m) => !m.generic || normalizeMedName(m.generic) === candGen,
    );
    if (exactGen.length > 0) {
      const normComp = normalizeMedName(candidate.company ?? "");
      if (normComp) {
        const sameComp = exactGen.find((m) => normalizeMedName(m.company ?? "") === normComp);
        if (sameComp) return sameComp;
      }
      return exactGen[0];
    }
    // Generic specified and differs -> distinct product!
    return null;
  }

  // If candidate has no generic specified, prefer matching manufacturer if available
  const normComp = normalizeMedName(candidate.company ?? "");
  if (normComp) {
    const sameComp = nameMatches.find((m) => normalizeMedName(m.company ?? "") === normComp);
    if (sameComp) return sameComp;
  }

  return nameMatches[0];
}

/**
 * Check a list of candidate medicines against existing medicines for a tenant.
 */
export function detectDuplicates(
  candidates: Array<{ name: string; company?: string; generic?: string }>,
  existingMedicines: Medicine[],
): MedicineDuplicateResult[] {
  return candidates.map((cand) => {
    const normName = normalizeMedName(cand.name);
    if (!normName) return { status: "new" };

    const nameMatches = existingMedicines.filter(
      (m) => normalizeMedName(m.name) === normName,
    );
    if (nameMatches.length === 0) return { status: "new" };

    const match = findMatchingMedicine(cand, existingMedicines);
    if (match) {
      return { status: "existing", match };
    }

    // Name matched but composition differed
    return { status: "review", match: nameMatches[0] };
  });
}


