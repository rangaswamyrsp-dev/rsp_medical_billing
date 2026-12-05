// ── Suppliers Supabase Service (Tenant-isolated) ────────────────────────────
//
// Interacts with `public.suppliers` in Supabase.
// Every query is strictly filtered/scoped by `tenant_id` and active session.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import { ensureShopSupabaseSession } from "@/lib/shop-auth-supabase";
import type { Supplier } from "@/lib/store";

type DbSupplierRow = {
  id: string;
  tenant_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  created_at: string;
  updated_at: string;
};

export interface SupplierInput {
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
}

export function normalizeSupplierName(name: string | null | undefined): string {
  return String(name || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function normalizeSupplierGstin(gstin: string | null | undefined): string {
  return String(gstin || "").trim().toUpperCase();
}

/**
 * Validates supplier creation/update inputs on frontend before DB round-trip.
 */
export function validateSupplierInput(input: SupplierInput): string | null {
  const cleanName = String(input.name || "").trim().replace(/\s+/g, " ");
  if (!cleanName) {
    return "Supplier Name is required.";
  }
  if (cleanName.length > 150) {
    return "Supplier Name cannot exceed 150 characters.";
  }

  const rawPhone = String(input.phone || "").trim();
  if (rawPhone) {
    const compactPhone = rawPhone.replace(/[\s\-()]/g, "");
    if (!/^\+?[0-9]{10,15}$/.test(compactPhone)) {
      return "Enter a valid 10–15 digit phone number.";
    }
  }

  const rawEmail = String(input.email || "").trim();
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return "Enter a valid email address.";
  }

  const cleanGstin = normalizeSupplierGstin(input.gstin);
  if (
    cleanGstin &&
    !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)
  ) {
    return "Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5).";
  }

  const cleanAddr = String(input.address || "").trim();
  if (cleanAddr.length > 500) {
    return "Address cannot exceed 500 characters.";
  }

  return null;
}

/**
 * Deduplicates suppliers by ID and normalized (name + gstin) while sorting A-Z.
 */
export function deduplicateSuppliers(suppliers: Supplier[]): Supplier[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const unique: Supplier[] = [];

  for (const s of suppliers || []) {
    const cleanName = String(s?.name || "").trim();
    if (!cleanName) continue;
    const idKey = String(s.id || "").trim();
    if (idKey && seenIds.has(idKey)) continue;

    const normName = normalizeSupplierName(cleanName);
    const normGstin = normalizeSupplierGstin(s.gstin);
    const compositeKey = `${normName}|${normGstin}`;
    if (seenKeys.has(compositeKey)) continue;

    if (idKey) seenIds.add(idKey);
    seenKeys.add(compositeKey);
    unique.push({ ...s, name: cleanName, gstin: normGstin || undefined });
  }

  return unique.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Checks whether a supplier already exists in the current tenant.
 * Uses normalized GSTIN (exact if provided) and normalized Name
 * (without blocking legitimately distinct branches that have different GSTINs).
 */
export function findDuplicateSupplier(
  existingSuppliers: Supplier[],
  candidate: SupplierInput
): { duplicate: Supplier; reason: "gstin" | "name" } | null {
  const normName = normalizeSupplierName(candidate.name);
  const normGstin = normalizeSupplierGstin(candidate.gstin);

  if (normGstin) {
    const gstDup = existingSuppliers.find(
      (s) => normalizeSupplierGstin(s.gstin) === normGstin
    );
    if (gstDup) {
      return { duplicate: gstDup, reason: "gstin" };
    }
  }

  if (normName) {
    const nameDup = existingSuppliers.find((s) => {
      if (normalizeSupplierName(s.name) !== normName) return false;
      const existingGstin = normalizeSupplierGstin(s.gstin);
      // Do not block if both records carry distinct valid GSTINs
      if (normGstin && existingGstin && normGstin !== existingGstin) {
        return false;
      }
      return true;
    });
    if (nameDup) {
      return { duplicate: nameDup, reason: "name" };
    }
  }

  return null;
}

function rowToSupplier(row: DbSupplierRow): Supplier {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone ?? undefined,
    email: row.email ?? undefined,
    address: row.address ?? undefined,
    gstin: row.gstin ?? undefined,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function supplierToRow(tenantId: string, s: Supplier): Record<string, any> {
  return {
    id: s.id,
    tenant_id: tenantId,
    name: s.name.trim(),
    phone: s.phone?.trim() || null,
    email: s.email?.trim() || null,
    address: s.address?.trim() || null,
    gstin: normalizeSupplierGstin(s.gstin) || null,
    created_at: s.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

// ── READ ──────────────────────────────────────────────────────────────────────

export async function sb_fetchSuppliers(tenantId: string): Promise<{ suppliers: Supplier[]; error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { suppliers: [], error: "Tenant ID required" };

  const { data, error } = await supabase
    .from("suppliers")
    .select("*")
    .eq("tenant_id", cleanTenant)
    .order("name", { ascending: true });

  if (error) return { suppliers: [], error: error.message };
  return {
    suppliers: deduplicateSuppliers((data ?? []).map((r) => rowToSupplier(r as DbSupplierRow))),
    error: null,
  };
}

// ── CREATE ────────────────────────────────────────────────────────────────────

export async function sb_insertSupplier(tenantId: string, supplier: Supplier): Promise<{ error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const row = supplierToRow(cleanTenant, supplier);
  const { error } = await supabase
    .from("suppliers")
    .insert(row);

  return { error: error?.message ?? null };
}

/**
 * Validated, tenant-isolated, duplicate-safe supplier creation service.
 * Uses authenticated tenant RPC when deployed, with RLS-protected fallback.
 */
export async function sb_createSupplierSecure(
  tenantId: string,
  input: SupplierInput,
  localExisting: Supplier[] = []
): Promise<{ supplier?: Supplier; error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { error: "Active store tenant ID is required." };

  const validationErr = validateSupplierInput(input);
  if (validationErr) return { error: validationErr };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Please sign in again to add suppliers." };
  }

  // Refresh current tenant suppliers from DB to guarantee accurate duplicate detection
  const remoteRes = await sb_fetchSuppliers(cleanTenant);
  const pool =
    !remoteRes.error && remoteRes.suppliers.length >= 0
      ? remoteRes.suppliers
      : localExisting;

  const dup = findDuplicateSupplier(pool, input);
  if (dup) {
    return {
      error:
        dup.reason === "gstin"
          ? `A supplier ("${dup.duplicate.name}") with GSTIN "${normalizeSupplierGstin(input.gstin)}" already exists.`
          : `Supplier "${dup.duplicate.name}" already exists for your store.`,
    };
  }

  const cleanName = input.name.trim().replace(/\s+/g, " ");
  const cleanGstin = normalizeSupplierGstin(input.gstin) || undefined;
  const cleanPhone = input.phone?.trim() || undefined;
  const cleanEmail = input.email?.trim() || undefined;
  const cleanAddress = input.address?.trim() || undefined;

  // 1. Prefer server-verified RPC (verifies tenant from auth.uid() & prevents race duplicates)
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc(
      "fn_create_supplier_for_current_tenant",
      {
        p_tenant_id: cleanTenant,
        p_name: cleanName,
        p_phone: cleanPhone || null,
        p_email: cleanEmail || null,
        p_gstin: cleanGstin || null,
        p_address: cleanAddress || null,
      }
    );

    if (!rpcErr && rpcData && typeof rpcData === "object") {
      if ((rpcData as any).success === true && (rpcData as any).supplier) {
        const created = rowToSupplier((rpcData as any).supplier as DbSupplierRow);
        return { supplier: created, error: null };
      }
      if ((rpcData as any).success === false && (rpcData as any).error) {
        return { error: String((rpcData as any).error) };
      }
    }
  } catch {
    // RPC may not be deployed yet; proceed with RLS-protected table insert below
  }

  // 2. Direct RLS-protected insert fallback (enforced by suppliers_tenant_insert policy)
  const newSupplier: Supplier = {
    id: "S" + Date.now().toString().slice(-6),
    name: cleanName,
    phone: cleanPhone,
    email: cleanEmail,
    gstin: cleanGstin,
    address: cleanAddress,
    balance: 0,
    createdAt: new Date().toISOString(),
  };

  const { error } = await supabase
    .from("suppliers")
    .insert(supplierToRow(cleanTenant, newSupplier));

  if (error) {
    return { error: error.message || "Failed to save supplier." };
  }

  return { supplier: newSupplier, error: null };
}

// ── UPDATE ────────────────────────────────────────────────────────────────────

export async function sb_updateSupplier(
  tenantId: string,
  id: string,
  patch: Partial<Supplier>,
): Promise<{ error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const updateData: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) updateData.name = patch.name.trim();
  if (patch.phone !== undefined) updateData.phone = patch.phone?.trim() || null;
  if (patch.email !== undefined) updateData.email = patch.email?.trim() || null;
  if (patch.address !== undefined) updateData.address = patch.address?.trim() || null;
  if (patch.gstin !== undefined) updateData.gstin = normalizeSupplierGstin(patch.gstin) || null;

  const { error } = await supabase
    .from("suppliers")
    .update(updateData)
    .eq("id", id)
    .eq("tenant_id", cleanTenant);

  return { error: error?.message ?? null };
}

// ── DELETE ────────────────────────────────────────────────────────────────────

export async function sb_deleteSupplier(tenantId: string, id: string): Promise<{ error: string | null }> {
  const cleanTenant = tenantId?.trim();
  if (!cleanTenant) return { error: "Tenant ID required" };

  const sessionCheck = await ensureShopSupabaseSession(cleanTenant);
  if (!sessionCheck.ok) {
    return { error: sessionCheck.error || "Invalid Shop Admin authentication session." };
  }

  const { error } = await supabase
    .from("suppliers")
    .delete()
    .eq("id", id)
    .eq("tenant_id", cleanTenant);

  return { error: error?.message ?? null };
}
