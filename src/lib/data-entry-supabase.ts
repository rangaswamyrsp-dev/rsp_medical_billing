// ── Intelligent Medicine Data Entry & Opening Stock Service ─────────────────
//
// Tenant-isolated services for:
//   1. Intelligent search with typo tolerance, partial, and middle-character matching
//   2. Shop Data Entry Settings (field visibility, editability, requirement)
//   3. Opening Stock medicine submission into shop inventory (public.medicines)
//   4. Missing medicine requests workflow (public.medicine_catalogue_requests)
//   5. Super Admin approval & rejection RPC integrations
//   6. Opening Stock Excel export (exact 14-column specification)
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import { ensureShopSupabaseSession } from "@/lib/shop-auth-supabase";
import { type CatalogueMedicine, searchCatalogueMedicines } from "@/lib/catalogue-supabase";
import { actions, useStore, type AuditEntry } from "@/lib/store";
import { resolveSmartStorageLocation } from "@/lib/storage-service";
import type { Medicine } from "@/data/medicines";
import * as XLSX from "xlsx";

// ── 1. Settings Types & Defaults ─────────────────────────────────────────────

export interface ShopDataEntrySettings {
  show_code: boolean;
  show_name: boolean;
  show_manufacturer: boolean;
  edit_manufacturer: boolean;
  show_type: boolean;
  edit_type: boolean;
  show_category: boolean;
  edit_category: boolean;
  show_hsn: boolean;
  edit_hsn: boolean;
  require_hsn: boolean;
  show_batch: boolean;
  edit_batch: boolean;
  require_batch: boolean;
  show_expiry: boolean;
  edit_expiry: boolean;
  require_expiry: boolean;
  show_pack: boolean;
  edit_pack: boolean;
  show_cost: boolean;
  edit_cost: boolean;
  require_cost: boolean;
  show_mrp: boolean;
  edit_mrp: boolean;
  require_mrp: boolean;
  show_quantity: boolean;
  edit_quantity: boolean;
  require_quantity: boolean;
  show_strength: boolean;
  edit_strength: boolean;
  require_strength: boolean;
  show_extra_qty: boolean;
  edit_extra_qty: boolean;
}

export const DEFAULT_DATA_ENTRY_SETTINGS: ShopDataEntrySettings = {
  show_code: true,
  show_name: true,
  show_manufacturer: true,
  edit_manufacturer: true,
  show_type: true,
  edit_type: true,
  show_category: true,
  edit_category: true,
  show_hsn: true,
  edit_hsn: true,
  require_hsn: false,
  show_batch: true,
  edit_batch: true,
  require_batch: true,
  show_expiry: true,
  edit_expiry: true,
  require_expiry: true,
  show_pack: true,
  edit_pack: true,
  show_cost: true,
  edit_cost: true,
  require_cost: true,
  show_mrp: true,
  edit_mrp: true,
  require_mrp: true,
  show_quantity: true,
  edit_quantity: true,
  require_quantity: true,
  show_strength: true,
  edit_strength: true,
  require_strength: false,
  show_extra_qty: true,
  edit_extra_qty: true,
};

// ── 2. Settings API ──────────────────────────────────────────────────────────

const LOCAL_SETTINGS_PREFIX = "rsp_data_entry_settings_";

export async function fetchShopDataEntrySettings(tenantId: string): Promise<ShopDataEntrySettings> {
  const cleanId = tenantId?.trim();
  if (!cleanId) return DEFAULT_DATA_ENTRY_SETTINGS;

  try {
    const { data, error } = await supabase
      .from("shop_data_entry_settings")
      .select("settings")
      .eq("tenant_id", cleanId)
      .maybeSingle();

    if (!error && data?.settings && typeof data.settings === "object") {
      const merged: ShopDataEntrySettings = { ...DEFAULT_DATA_ENTRY_SETTINGS, ...data.settings };
      if (typeof window !== "undefined") {
        localStorage.setItem(LOCAL_SETTINGS_PREFIX + cleanId, JSON.stringify(merged));
      }
      return merged;
    }
  } catch (err) {
    console.warn("[data-entry] fetchShopDataEntrySettings remote failed, checking local:", err);
  }

  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(LOCAL_SETTINGS_PREFIX + cleanId);
      if (cached) return { ...DEFAULT_DATA_ENTRY_SETTINGS, ...JSON.parse(cached) };
    } catch {
      // ignore
    }
  }
  return DEFAULT_DATA_ENTRY_SETTINGS;
}

export async function saveShopDataEntrySettings(
  tenantId: string,
  settings: ShopDataEntrySettings
): Promise<{ success: boolean; error: string | null; isLocalFallback?: boolean }> {
  const cleanId = tenantId?.trim();
  if (!cleanId) return { success: false, error: "Tenant ID required." };

  // Always update local storage first as resilient cache
  if (typeof window !== "undefined") {
    localStorage.setItem(LOCAL_SETTINGS_PREFIX + cleanId, JSON.stringify(settings));
  }

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanId);
    if (!sessionCheck.ok) {
      return { success: false, error: sessionCheck.error || "Authentication session required." };
    }

    const sessionUid = sessionCheck.uid;

    const { error } = await supabase.from("shop_data_entry_settings").upsert(
      {
        tenant_id: cleanId,
        settings,
        updated_by: sessionUid || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "tenant_id" }
    );

    if (error) {
      // Check if table missing in Supabase schema cache or permission denied
      if (
        error.code === "PGRST205" ||
        error.code === "42501" ||
        error.message?.includes("schema cache") ||
        error.message?.includes("does not exist") ||
        error.message?.includes("permission denied")
      ) {
        return {
          success: false,
          error: "Settings preserved in shop browser storage. (Note: Database table permissions/migration pending on Supabase).",
          isLocalFallback: true,
        };
      }
      return { success: false, error: error.message };
    }
    return { success: true, error: null };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Failed to reach Supabase. Settings preserved locally.",
      isLocalFallback: true,
    };
  }
}

// ── 3. Missing Medicine Requests Types & API ─────────────────────────────────

export interface MedicineCatalogueRequest {
  id: string;
  tenant_id: string;
  requested_by: string;
  requested_by_name?: string | null;
  medicine_name: string;
  manufacturer: string;
  drug_composition: string;
  strength?: string | null;
  dosage_form?: string | null;
  types?: string | null;
  ethical_generic_classification?: string | null;
  pack_size?: string | null;
  pack_unit?: string | null;
  hsn_code?: string | null;
  mrp_inr?: number | null;
  additional_information?: string | null;
  request_status: "Pending" | "Under Review" | "Approved" | "Rejected";
  admin_notes?: string | null;
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  approved_medicine_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateMedicineRequestInput {
  tenant_id: string;
  requested_by: string;
  requested_by_name?: string;
  medicine_name: string;
  manufacturer: string;
  drug_composition: string;
  strength?: string;
  dosage_form?: string;
  types?: string;
  ethical_generic_classification?: string;
  pack_size?: string;
  pack_unit?: string;
  hsn_code?: string;
  mrp_inr?: number | null;
  additional_information?: string;
}

const LOCAL_REQUESTS_KEY = "rsp_medicine_catalogue_requests_v1";

function getLocalRequests(): MedicineCatalogueRequest[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LOCAL_REQUESTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalRequests(list: MedicineCatalogueRequest[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_REQUESTS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function submitMedicineCatalogueRequest(
  input: CreateMedicineRequestInput
): Promise<{ success: boolean; request_id?: string; error: string | null }> {
  const cleanTenant = input.tenant_id?.trim();
  if (!cleanTenant) return { success: false, error: "Tenant ID required." };
  if (!input.medicine_name?.trim()) return { success: false, error: "Medicine name is required." };
  if (!input.manufacturer?.trim()) return { success: false, error: "Manufacturer is required." };
  if (!input.drug_composition?.trim()) return { success: false, error: "Drug composition is required." };

  const id = "MREQ-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).substring(2, 6).toUpperCase();
  const now = new Date().toISOString();

  const reqObj: MedicineCatalogueRequest = {
    id,
    tenant_id: cleanTenant,
    requested_by: input.requested_by,
    requested_by_name: input.requested_by_name || "Shop User",
    medicine_name: input.medicine_name.trim(),
    manufacturer: input.manufacturer.trim(),
    drug_composition: input.drug_composition.trim(),
    strength: input.strength?.trim() || null,
    dosage_form: input.dosage_form?.trim() || null,
    types: input.types?.trim() || null,
    ethical_generic_classification: input.ethical_generic_classification?.trim() || "Ethical",
    pack_size: input.pack_size?.trim() || null,
    pack_unit: input.pack_unit?.trim() || null,
    hsn_code: input.hsn_code?.trim() || null,
    mrp_inr: input.mrp_inr !== undefined && input.mrp_inr !== null ? Math.max(0, Number(input.mrp_inr)) : null,
    additional_information: input.additional_information?.trim() || null,
    request_status: "Pending",
    created_at: now,
    updated_at: now,
  };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
    if (sessionCheck.ok) {
      const { error } = await supabase.from("medicine_catalogue_requests").insert(reqObj);
      if (!error) {
        // Also cache locally
        const local = getLocalRequests();
        saveLocalRequests([reqObj, ...local]);
        return { success: true, request_id: id, error: null };
      }
    }
  } catch (err: any) {
    console.warn("[data-entry] submitMedicineCatalogueRequest remote failed:", err);
  }

  // Local fallback
  const local = getLocalRequests();
  saveLocalRequests([reqObj, ...local]);
  return { success: true, request_id: id, error: null };
}

export async function fetchMedicineCatalogueRequests(filters?: {
  tenantId?: string;
  status?: string;
  query?: string;
}): Promise<MedicineCatalogueRequest[]> {
  try {
    let q = supabase
      .from("medicine_catalogue_requests")
      .select("*")
      .order("created_at", { ascending: false });

    if (filters?.tenantId) {
      q = q.eq("tenant_id", filters.tenantId);
    }
    if (filters?.status && filters.status !== "all") {
      q = q.eq("request_status", filters.status);
    }
    if (filters?.query?.trim()) {
      q = q.ilike("medicine_name", `%${filters.query.trim()}%`);
    }

    const { data, error } = await q;
    if (!error && data) {
      return data as MedicineCatalogueRequest[];
    }
  } catch (err) {
    console.warn("[data-entry] fetchMedicineCatalogueRequests remote failed, checking local:", err);
  }

  // Local fallback
  let local = getLocalRequests();
  if (filters?.tenantId) {
    local = local.filter((r) => r.tenant_id === filters.tenantId);
  }
  if (filters?.status && filters.status !== "all") {
    local = local.filter((r) => r.request_status === filters.status);
  }
  if (filters?.query?.trim()) {
    const lq = filters.query.trim().toLowerCase();
    local = local.filter(
      (r) =>
        r.medicine_name.toLowerCase().includes(lq) ||
        r.drug_composition.toLowerCase().includes(lq) ||
        r.manufacturer.toLowerCase().includes(lq)
    );
  }
  return local;
}

export async function approveMedicineCatalogueRequest(
  requestId: string,
  adminNotes?: string,
  cataloguePatch?: Partial<CatalogueMedicine>
): Promise<{ success: boolean; medicine_id?: string; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc("fn_approve_medicine_request", {
      p_request_id: requestId,
      p_admin_notes: adminNotes || null,
      p_catalogue_patch: cataloguePatch || null,
    });

    if (error) {
      return { success: false, error: error.message };
    }
    if (data && !data.success) {
      return { success: false, error: data.error || "Approval failed." };
    }

    // Update local cache
    const local = getLocalRequests();
    const req = local.find((r) => r.id === requestId);
    if (req) {
      req.request_status = "Approved";
      req.admin_notes = adminNotes || req.admin_notes;
      req.approved_medicine_id = data?.medicine_id;
      req.reviewed_at = new Date().toISOString();
      saveLocalRequests(local);
    }

    return {
      success: true,
      medicine_id: data?.medicine_id,
      error: null,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function rejectMedicineCatalogueRequest(
  requestId: string,
  adminNotes: string
): Promise<{ success: boolean; error: string | null }> {
  if (!adminNotes?.trim()) {
    return { success: false, error: "Rejection reason is required." };
  }

  try {
    const { data, error } = await supabase.rpc("fn_reject_medicine_request", {
      p_request_id: requestId,
      p_admin_notes: adminNotes.trim(),
    });

    if (error) {
      return { success: false, error: error.message };
    }
    if (data && !data.success) {
      return { success: false, error: data.error || "Rejection failed." };
    }

    const local = getLocalRequests();
    const req = local.find((r) => r.id === requestId);
    if (req) {
      req.request_status = "Rejected";
      req.admin_notes = adminNotes.trim();
      req.reviewed_at = new Date().toISOString();
      saveLocalRequests(local);
    }

    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ── 4. Intelligent Typo-Tolerant DSA Search Algorithm ────────────────────────

export function calculateLevenshteinDistance(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= an; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= bn; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= an; i++) {
    for (let j = 1; j <= bn; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1, // deletion
        matrix[i][j - 1] + 1, // insertion
        matrix[i - 1][j - 1] + cost // substitution
      );
    }
  }
  return matrix[an][bn];
}

/**
 * Strict Brand-Name-Only DSA Matcher (Medicine Data Entry Requirement):
 * Searches ONLY the brand_name field from public.medicine_catalogue.
 * Does NOT search drug_composition, strength, manufacturer, marketing_company, therapeutic_class, or medicine_id.
 *
 * Prioritizes:
 *   1. Exact match on brand_name (Score 1000)
 *   2. Prefix match on brand_name (Score 800)
 *   3. Substring / Middle / Word-boundary / Last-character match on brand_name (Score 500)
 *   4. Typo-tolerant fuzzy matching on brand_name via Levenshtein distance (Score 200 - distance*40)
 */
export function rankBrandNameOnlyDSA(
  candidates: CatalogueMedicine[],
  rawQuery: string,
  limit = 15
): CatalogueMedicine[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];

  const queryTokens = query.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: CatalogueMedicine; score: number }> = [];

  for (const item of candidates) {
    const brand = (item.brand_name || "").toLowerCase().trim();
    if (!brand) continue;

    let score = 0;

    // 1. Exact Match on Brand Name (Priority 1)
    if (brand === query) {
      score = 1000;
    }
    // 2. Prefix Match on Brand Name (Priority 2)
    else if (brand.startsWith(query)) {
      score = 800 + (query.length / brand.length) * 50;
    }
    // 3. Word boundary match in brand (e.g. "DT 125" in "Almox DT 125", "650" in "Dolo 650")
    else if (brand.includes(" " + query) || brand.includes("-" + query)) {
      score = 700;
    }
    // 4. Substring / Middle-character / Last-character match in brand (Priority 3)
    else if (brand.includes(query)) {
      score = 500 + (brand.indexOf(query) === 0 ? 50 : 0);
    }
    // 5. Multi-token coverage strictly within brand (e.g. "dolo 650")
    else if (queryTokens.length > 1 && queryTokens.every((t) => brand.includes(t))) {
      score = 600;
    }
    // 6. Typo-tolerant fuzzy matching (Priority 4) - strictly against brand_name
    else if (query.length >= 3) {
      const brandWords = brand.split(/[\s\-+.]+/);
      let minDistance = 999;
      for (const bw of brandWords) {
        if (Math.abs(bw.length - query.length) <= 2) {
          const d = calculateLevenshteinDistance(bw, query);
          if (d < minDistance) minDistance = d;
        }
      }
      if (Math.abs(brand.length - query.length) <= 2) {
        const fullDist = calculateLevenshteinDistance(brand, query);
        if (fullDist < minDistance) minDistance = fullDist;
      }
      const allowedDistance = query.length <= 4 ? 1 : 2;
      if (minDistance <= allowedDistance) {
        score = 200 - minDistance * 40;
      }
    }

    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.brand_name.localeCompare(b.item.brand_name));
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Intelligent Medicine Data Entry Search:
 * Queries ONLY brand_name field from public.medicine_catalogue table.
 */
export async function searchCatalogueByBrandName(
  query: string,
  limit = 15
): Promise<CatalogueMedicine[]> {
  const clean = query?.trim();
  if (!clean) return [];

  try {
    // 1. Direct search strictly against brand_name in Supabase
    const { data, error } = await supabase
      .from("medicine_catalogue")
      .select("*")
      .eq("is_deleted", false)
      .eq("is_active", true)
      .ilike("brand_name", `%${clean}%`)
      .limit(50);

    if (!error && data && data.length > 0) {
      return rankBrandNameOnlyDSA(data as CatalogueMedicine[], clean, limit);
    }
  } catch (err) {
    console.warn("[data-entry] searchCatalogueByBrandName remote query error:", err);
  }

  // 2. Fuzzy / Typo fallback when query is >= 3 chars
  if (clean.length >= 3) {
    try {
      const prefix = clean.slice(0, 2);
      const { data: prefixData } = await supabase
        .from("medicine_catalogue")
        .select("*")
        .eq("is_deleted", false)
        .eq("is_active", true)
        .ilike("brand_name", `${prefix}%`)
        .limit(100);

      if (prefixData && prefixData.length > 0) {
        const fuzzyResults = rankBrandNameOnlyDSA(prefixData as CatalogueMedicine[], clean, limit);
        if (fuzzyResults.length > 0) return fuzzyResults;
      }
    } catch {
      // ignore
    }
  }

  // 3. Local fallback evaluating ONLY brand_name
  const localCandidates = (await searchCatalogueMedicines("", 200)) || [];
  return rankBrandNameOnlyDSA(localCandidates, clean, limit);
}

// Alias for existing callers
export const intelligentSearchCatalogue = searchCatalogueByBrandName;

// ── 5. Opening Stock Submission Service ───────────────────────────────────────

export interface OpeningStockItemInput {
  catalogue_id?: string;
  code?: string;
  name: string;
  manufacturer?: string;
  drug_composition?: string;
  type?: string;
  category?: string;
  hsn?: string;
  pack?: string;
  batch: string;
  expiry: string;
  cost: number; // Purchase Rate
  mrp: number;
  stock: number; // Quantity
  extra_qty?: number;
  gst?: number;
  rack?: string;
  box_no?: string;
}

export async function addOpeningStockMedicine(
  tenantId: string,
  input: OpeningStockItemInput,
  actor?: { id: string; name: string }
): Promise<{ success: boolean; medicine?: Medicine; error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { success: false, error: "Tenant ID is required." };
  if (!input.name?.trim()) return { success: false, error: "Medicine name is required." };
  if (!input.batch?.trim()) return { success: false, error: "Batch number is required." };
  if (!input.expiry?.trim()) return { success: false, error: "Expiry date is required." };
  if (input.stock <= 0) return { success: false, error: "Quantity must be greater than 0." };

  const purchaseRate = Number(input.cost) || 0;
  const mrpVal = Number(input.mrp) || 0;
  const profit = Math.max(0, mrpVal - purchaseRate);

  // Check if same medicine with exact same batch already exists for this tenant
  const existingSameBatch = useStore.getState().medicines.find(
    (m: Medicine) =>
      m.name.trim().toLowerCase() === input.name.trim().toLowerCase() &&
      m.batch.trim().toLowerCase() === input.batch.trim().toLowerCase()
  );

  if (existingSameBatch) {
    return {
      success: false,
      error: `Batch "${input.batch}" for "${input.name}" already exists in shop inventory. Please use Stock Adjustments or enter a unique batch number.`,
    };
  }

  // Smart storage location assignment
  const medForStorage: Omit<Medicine, "id"> = {
    name: input.name.trim(),
    generic: input.drug_composition?.trim() || undefined,
    company: input.manufacturer?.trim() || "",
    supplier: "Opening Stock",
    type: input.type?.trim() || "Tablet",
    hsn: input.hsn?.trim() || undefined,
    pack: input.pack?.trim() || "10's",
    batch: input.batch.trim(),
    expiry: input.expiry.trim(),
    mrp: mrpVal,
    cost: purchaseRate,
    new_rate: purchaseRate,
    profit,
    gst: input.gst !== undefined ? Number(input.gst) : 5,
    stock: Number(input.stock),
    units: input.pack?.trim() || input.type?.trim() || "Tablet",
    category: (input.category || "").toLowerCase().includes("generic") ? "Generic" : "Branded",
    rack: input.rack?.trim() || "",
    box_no: input.box_no?.trim() || "",
    created_at: new Date().toISOString(),
  };

  // Add medicine to store and database
  try {
    const res = await actions.addMedicine(medForStorage, actor);
    if (res.error) {
      return { success: false, error: res.error };
    }

    // Tag as opening stock and record audit trail
    const createdMed = res.medicine;

    // Log explicit opening stock audit entry
    const auditRow: AuditEntry = {
      id: "AUD-OS-" + Date.now().toString().slice(-6),
      tenantId: cleanTenant,
      at: new Date().toISOString(),
      actor: actor?.name || "Shop Admin",
      action: "stock.opening_entry",
      module: "Inventory",
      target: createdMed.name,
      detail: JSON.stringify({
        batch: createdMed.batch,
        qty: createdMed.stock,
        extra_qty: input.extra_qty || 0,
        cost: purchaseRate,
        mrp: mrpVal,
        code: createdMed.code,
      }),
    };

    // Store in audit logs
    try {
      await supabase.from("audit_logs").insert({
        id: auditRow.id,
        tenant_id: cleanTenant,
        actor: auditRow.actor,
        action: auditRow.action,
        module: auditRow.module,
        target: auditRow.target,
        detail: auditRow.detail,
        created_at: auditRow.at,
      });
    } catch {
      // non-fatal
    }

    return { success: true, medicine: createdMed, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ── 6. Opening Stock Excel Export ─────────────────────────────────────────────

export interface OpeningStockExportRow {
  code?: string;
  name: string;
  manufacturer?: string;
  drug_composition?: string;
  type?: string;
  hsn?: string;
  pack?: string;
  batch: string;
  expiry: string;
  mrp: number;
  cost: number;
  gst?: number;
  stock: number;
  extra_qty?: number;
  pack_unit?: string;
}

export function exportOpeningStockToExcel(
  records: OpeningStockExportRow[],
  customFilename?: string
): void {
  // Exact 14-Column Specification:
  // Medicine Name | MFR | Drug Name / Composition | Type | HSN | Pack | Batch | Expiry | MRP | P. Rate | GST | Qty | Extra Qty | Unit(Pack Unit)
  const rows = records.map((m) => ({
    "Medicine Name": m.name,
    "MFR": m.manufacturer || "",
    "Drug Name / Composition": m.drug_composition || "",
    "Type": m.type || "Tablet",
    "HSN": m.hsn ? String(m.hsn) : "",
    "Pack": m.pack || "",
    "Batch": String(m.batch),
    "Expiry": String(m.expiry),
    "MRP": Number(m.mrp || 0),
    "P. Rate": Number(m.cost || 0),
    "GST": m.gst !== undefined ? `${Number(m.gst)}%` : "5%",
    "Qty": Number(m.stock || 0),
    "Extra Qty": Number(m.extra_qty || 0),
    "Unit(Pack Unit)": m.pack_unit || m.pack || "",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Set column widths for readability
  worksheet["!cols"] = [
    { wch: 28 }, // Medicine Name
    { wch: 24 }, // MFR
    { wch: 32 }, // Drug Name / Composition
    { wch: 12 }, // Type
    { wch: 12 }, // HSN
    { wch: 14 }, // Pack
    { wch: 14 }, // Batch
    { wch: 12 }, // Expiry
    { wch: 12 }, // MRP
    { wch: 12 }, // P. Rate
    { wch: 10 }, // GST
    { wch: 10 }, // Qty
    { wch: 12 }, // Extra Qty
    { wch: 16 }, // Unit(Pack Unit)
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Opening Stock");

  const todayStr = new Date().toISOString().split("T")[0];
  const filename = customFilename || `RSP_MediBill_Opening_Stock_${todayStr}.xlsx`;
  XLSX.writeFile(workbook, filename);
}
