// ── Tenant Medicine Target Types Service (RSP MediBill) ──────────────────────
//
// Centralized data layer for per-tenant Medicine Target Types used by
// Rack Management, Storage Rules, and Storage Overview filters.
// Keeps global `master_medicine_types` separate and enforces tenant isolation.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import { ensureShopSupabaseSession } from "@/lib/shop-auth-supabase";
import type { Medicine } from "@/data/medicines";
import type { StorageRule } from "@/lib/storage-service";

export interface TenantMedicineType {
  id: string;
  tenant_id: string;
  name: string;
  normalized_name: string;
  category: string;
  description?: string | null;
  is_default: boolean;
  is_active: boolean;
  master_type_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export const MEDICINE_TYPE_CATEGORIES: string[] = [
  "Solid Oral",
  "Liquids & Syrups",
  "Drops & Eye/Ear",
  "Injectables",
  "Powders",
  "Topicals",
  "Baby Care",
  "Personal Care",
  "General Medical",
  "General Products",
];

export interface DefaultMedicineTypeDef {
  name: string;
  category: string;
  description: string;
}

export const DEFAULT_MEDICINE_TYPE_DEFINITIONS: DefaultMedicineTypeDef[] = [
  { name: "Tablet", category: "Solid Oral", description: "Standard solid tablet formulations" },
  { name: "Capsule", category: "Solid Oral", description: "Hard/soft gelatin capsule formulations" },
  { name: "Syrup", category: "Liquids & Syrups", description: "Oral liquid syrups and elixirs" },
  { name: "Liquid", category: "Liquids & Syrups", description: "Oral or external liquid solutions" },
  { name: "Suspension", category: "Liquids & Syrups", description: "Oral liquid suspensions" },
  { name: "Drops", category: "Drops & Eye/Ear", description: "Ophthalmic, ear, nasal, and pediatric drops" },
  { name: "Injection", category: "Injectables", description: "Sterile parenteral injections" },
  { name: "Ampoule", category: "Injectables", description: "Single-dose glass ampoules" },
  { name: "Vial", category: "Injectables", description: "Injectable sterile vials" },
  { name: "Powder", category: "Powders", description: "Sachets, dusting, and reconstitutable powders" },
  { name: "Ointment", category: "Topicals", description: "Semi-solid topical ointments" },
  { name: "Cream", category: "Topicals", description: "Topical medicinal creams" },
  { name: "Gel", category: "Topicals", description: "Topical medicated gels" },
  { name: "Unit", category: "General Medical", description: "Individually billed units and surgicals" },
  { name: "Baby Products", category: "Baby Care", description: "Pediatric, diaper, and baby care products" },
  { name: "Face Wash", category: "Personal Care", description: "Dermatological cleansers and face washes" },
  { name: "General Products", category: "General Products", description: "General pharmacy & OTC wellness items" },
];

const LOCAL_TYPES_CACHE_PREFIX = "rsp_tenant_medicine_types_";

export function normalizeMedicineTypeName(name?: string | null): string {
  return (name ?? "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

export function formatMedicineTypeDisplayName(name?: string | null): string {
  return (name ?? "").trim().replace(/\s+/g, " ");
}

export function buildDefaultTenantMedicineTypes(tenantId: string): TenantMedicineType[] {
  const now = new Date().toISOString();
  return DEFAULT_MEDICINE_TYPE_DEFINITIONS.map((def, idx) => ({
    id: `DEFAULT-${tenantId || "T"}-${idx + 1}`,
    tenant_id: tenantId,
    name: def.name,
    normalized_name: normalizeMedicineTypeName(def.name),
    category: def.category,
    description: def.description,
    is_default: true,
    is_active: true,
    created_at: now,
    updated_at: now,
  }));
}

function getCachedTypes(tenantId: string): TenantMedicineType[] | null {
  if (typeof window === "undefined" || !tenantId) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_TYPES_CACHE_PREFIX}${tenantId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TenantMedicineType[]) : null;
  } catch {
    return null;
  }
}

function setCachedTypes(tenantId: string, list: TenantMedicineType[]) {
  if (typeof window === "undefined" || !tenantId) return;
  try {
    localStorage.setItem(`${LOCAL_TYPES_CACHE_PREFIX}${tenantId}`, JSON.stringify(list));
  } catch {}
}

/** Match aliases cleanly so e.g. 'Tablet' matches existing rows stored as 'Tablets' or 'TAB' */
export function medicineMatchesTargetType(rawMedicineType: string | undefined | null, targetTypeName: string): boolean {
  const rawNorm = normalizeMedicineTypeName(rawMedicineType);
  const targetNorm = normalizeMedicineTypeName(targetTypeName);
  if (!rawNorm || !targetNorm) return false;
  if (rawNorm === targetNorm) return true;

  // Safe singular/plural & common pharmacy abbreviation aliases
  if (targetNorm === "TABLET" && (rawNorm === "TABLETS" || rawNorm === "TAB" || rawNorm === "TABS")) return true;
  if (targetNorm === "CAPSULE" && (rawNorm === "CAPSULES" || rawNorm === "CAP" || rawNorm === "CAPS")) return true;
  if (targetNorm === "INJECTION" && (rawNorm === "INJECTIONS" || rawNorm === "INJ")) return true;
  if (targetNorm === "SYRUP" && (rawNorm === "SYRUPS" || rawNorm === "SYP")) return true;
  if (targetNorm === "DROPS" && rawNorm === "DROP") return true;
  if (targetNorm === "CREAM" && rawNorm === "CREAMS") return true;
  if (targetNorm === "OINTMENT" && rawNorm === "OINTMENTS") return true;
  if (targetNorm === "POWDER" && rawNorm === "POWDERS") return true;
  if (targetNorm === "GEL" && rawNorm === "GELS") return true;
  if (targetNorm === "VIAL" && rawNorm === "VIALS") return true;
  if (targetNorm === "AMPOULE" && rawNorm === "AMPOULES") return true;
  if (targetNorm === "LIQUID" && rawNorm === "LIQUIDS") return true;
  if (targetNorm === "SUSPENSION" && rawNorm === "SUSPENSIONS") return true;
  if (targetNorm === "UNIT" && rawNorm === "UNITS") return true;
  return false;
}

export interface MedicineTypeUsageInfo {
  medicineCount: number;
  medicines: Medicine[];
  ruleCount: number;
  rules: StorageRule[];
  inUse: boolean;
}

export function getMedicineTypeUsage(
  typeName: string,
  medicines: Medicine[],
  rules: StorageRule[]
): MedicineTypeUsageInfo {
  const matchedMeds = medicines.filter((m) =>
    medicineMatchesTargetType(m.type, typeName)
  );
  const matchedRules = rules.filter((r) => {
    const list = Array.isArray(r.medicine_types) ? r.medicine_types : [];
    return list.some((entry) => medicineMatchesTargetType(entry, typeName));
  });
  return {
    medicineCount: matchedMeds.length,
    medicines: matchedMeds,
    ruleCount: matchedRules.length,
    rules: matchedRules,
    inUse: matchedMeds.length > 0 || matchedRules.length > 0,
  };
}

export function validateTenantMedicineTypeInput(
  name: string,
  existingTypes: TenantMedicineType[],
  excludeId?: string
): { valid: boolean; error: string | null; cleanName: string; normalizedName: string } {
  const cleanName = formatMedicineTypeDisplayName(name);
  const normalizedName = normalizeMedicineTypeName(cleanName);

  if (!cleanName) {
    return { valid: false, error: "Medicine type name is required.", cleanName, normalizedName };
  }
  if (!normalizedName) {
    return {
      valid: false,
      error: "Medicine type name must contain letters or numbers.",
      cleanName,
      normalizedName,
    };
  }
  if (normalizedName === "ALL") {
    return {
      valid: false,
      error: '"ALL" is a reserved wildcard token and cannot be added as a medicine type.',
      cleanName,
      normalizedName,
    };
  }

  const dup = existingTypes.find(
    (t) => t.id !== excludeId && normalizeMedicineTypeName(t.name) === normalizedName
  );
  if (dup) {
    return {
      valid: false,
      error: `Medicine type "${dup.name}" already exists in this store.`,
      cleanName,
      normalizedName,
    };
  }

  return { valid: true, error: null, cleanName, normalizedName };
}

// ── Supabase CRUD (Tenant-Isolated) ───────────────────────────────────────────

export async function sb_fetchTenantMedicineTypes(
  tenantId: string
): Promise<{ types: TenantMedicineType[]; error: string | null }> {
  const cleanTenant = (tenantId || "").trim();
  const fallback = buildDefaultTenantMedicineTypes(cleanTenant);
  if (!cleanTenant) return { types: fallback, error: null };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
    if (!sessionCheck.ok) {
      const cached = getCachedTypes(cleanTenant);
      return { types: cached && cached.length > 0 ? cached : fallback, error: null };
    }

    let { data, error } = await supabase
      .from("tenant_medicine_types")
      .select("*")
      .eq("tenant_id", cleanTenant)
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });

    // Seed defaults into Supabase on first visit if empty
    if (!error && Array.isArray(data) && data.length === 0) {
      await supabase.rpc("fn_seed_tenant_medicine_types", { p_tenant_id: cleanTenant });
      const refetched = await supabase
        .from("tenant_medicine_types")
        .select("*")
        .eq("tenant_id", cleanTenant)
        .order("is_default", { ascending: false })
        .order("name", { ascending: true });
      data = refetched.data;
      error = refetched.error;
    }

    if (!error && Array.isArray(data) && data.length > 0) {
      const rows = data as TenantMedicineType[];
      setCachedTypes(cleanTenant, rows);
      return { types: rows, error: null };
    }

    if (error) {
      const cached = getCachedTypes(cleanTenant);
      return { types: cached && cached.length > 0 ? cached : fallback, error: error.message };
    }
  } catch (err: any) {
    const cached = getCachedTypes(cleanTenant);
    return { types: cached && cached.length > 0 ? cached : fallback, error: err?.message || null };
  }

  const cached = getCachedTypes(cleanTenant);
  return { types: cached && cached.length > 0 ? cached : fallback, error: null };
}

export async function sb_createTenantMedicineType(
  tenantId: string,
  input: { name: string; category?: string; description?: string },
  existingTypes: TenantMedicineType[]
): Promise<{ type: TenantMedicineType | null; error: string | null }> {
  const cleanTenant = (tenantId || "").trim();
  if (!cleanTenant) return { type: null, error: "Tenant ID is required." };

  const validation = validateTenantMedicineTypeInput(input.name, existingTypes);
  if (!validation.valid) {
    return { type: null, error: validation.error };
  }

  const now = new Date().toISOString();
  const payload = {
    tenant_id: cleanTenant,
    name: validation.cleanName,
    normalized_name: validation.normalizedName,
    category: (input.category || "General Products").trim() || "General Products",
    description: input.description?.trim() || null,
    is_default: false,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
    if (!sessionCheck.ok) {
      return { type: null, error: sessionCheck.error || "Invalid authentication session." };
    }

    const { data, error } = await supabase
      .from("tenant_medicine_types")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { type: null, error: `Medicine type "${validation.cleanName}" already exists.` };
      }
      return { type: null, error: error.message };
    }

    const created = data as TenantMedicineType;
    const nextCache = [...existingTypes.filter((t) => t.id !== created.id), created];
    setCachedTypes(cleanTenant, nextCache);
    return { type: created, error: null };
  } catch (err: any) {
    return { type: null, error: err?.message || "Failed to create medicine type." };
  }
}

export async function sb_updateTenantMedicineType(
  tenantId: string,
  id: string,
  patch: { name?: string; category?: string; description?: string; is_active?: boolean },
  existingTypes: TenantMedicineType[]
): Promise<{ type: TenantMedicineType | null; error: string | null }> {
  const cleanTenant = (tenantId || "").trim();
  if (!cleanTenant) return { type: null, error: "Tenant ID is required." };

  const existing = existingTypes.find((t) => t.id === id);
  if (!existing) return { type: null, error: "Medicine type not found." };
  if (existing.tenant_id && existing.tenant_id !== cleanTenant) {
    return { type: null, error: "Unauthorized cross-tenant modification blocked." };
  }

  const updateData: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (patch.name !== undefined && patch.name.trim() !== existing.name) {
    if (existing.is_default) {
      return { type: null, error: `Predefined type "${existing.name}" cannot be renamed. You can change its category or disable it.` };
    }
    const validation = validateTenantMedicineTypeInput(patch.name, existingTypes, id);
    if (!validation.valid) {
      return { type: null, error: validation.error };
    }
    updateData.name = validation.cleanName;
    updateData.normalized_name = validation.normalizedName;
  }

  if (patch.category !== undefined) {
    updateData.category = patch.category.trim() || "General Products";
  }
  if (patch.description !== undefined) {
    updateData.description = patch.description.trim() || null;
  }
  if (patch.is_active !== undefined) {
    updateData.is_active = Boolean(patch.is_active);
  }

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
    if (!sessionCheck.ok) {
      return { type: null, error: sessionCheck.error || "Invalid authentication session." };
    }

    const { data, error } = await supabase
      .from("tenant_medicine_types")
      .update(updateData)
      .eq("tenant_id", cleanTenant)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { type: null, error: `Medicine type "${updateData.name}" already exists.` };
      }
      return { type: null, error: error.message };
    }

    const updated = data as TenantMedicineType;
    const nextCache = existingTypes.map((t) => (t.id === id ? updated : t));
    setCachedTypes(cleanTenant, nextCache);
    return { type: updated, error: null };
  } catch (err: any) {
    return { type: null, error: err?.message || "Failed to update medicine type." };
  }
}

export async function sb_deleteTenantMedicineType(
  tenantId: string,
  id: string,
  existingTypes: TenantMedicineType[],
  medicines: Medicine[],
  rules: StorageRule[]
): Promise<{ error: string | null }> {
  const cleanTenant = (tenantId || "").trim();
  if (!cleanTenant) return { error: "Tenant ID is required." };

  const target = existingTypes.find((t) => t.id === id);
  if (!target) return { error: "Medicine type not found." };
  if (target.tenant_id && target.tenant_id !== cleanTenant) {
    return { error: "Unauthorized cross-tenant deletion blocked." };
  }

  if (target.is_default) {
    return {
      error: `Predefined type "${target.name}" cannot be deleted. Use Disable/Archive instead.`,
    };
  }

  const usage = getMedicineTypeUsage(target.name, medicines, rules);
  if (usage.inUse) {
    return {
      error: `Cannot delete "${target.name}": currently used by ${usage.medicineCount} medicine(s) and ${usage.ruleCount} rack rule(s). Disable/archive it instead.`,
    };
  }

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
    if (!sessionCheck.ok) {
      return { error: sessionCheck.error || "Invalid authentication session." };
    }

    const { error } = await supabase
      .from("tenant_medicine_types")
      .delete()
      .eq("tenant_id", cleanTenant)
      .eq("id", id);

    if (error) return { error: error.message };

    const nextCache = existingTypes.filter((t) => t.id !== id);
    setCachedTypes(cleanTenant, nextCache);
    return { error: null };
  } catch (err: any) {
    return { error: err?.message || "Failed to delete medicine type." };
  }
}
