// ── Stock Adjustments Supabase Service (Tenant-isolated) ──────────────────────
//
// Interacts with `public.stock_adjustments` in Supabase with tenant isolation.
// If the table is not yet deployed, it provides safe fallback with error logging.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";
import { ensureShopSupabaseSession } from "@/lib/shop-auth-supabase";
import type { StockAdjustment } from "@/lib/store";

export type DbStockAdjustmentRow = {
  id: string;
  tenant_id: string;
  adjustment_no: string;
  medicine_id: string;
  medicine_name: string;
  manufacturer: string;
  batch: string;
  expiry: string;
  previous_stock: number;
  adjustment_qty: number;
  new_stock: number;
  adjustment_type: "excess" | "shortage";
  reason: string;
  requested_by: string; // Supabase Auth UUID
  requested_by_name: string;
  requested_at: string;
  approved_by?: string | null; // Supabase Auth UUID
  approved_by_name?: string | null;
  approved_at?: string | null;
  rejected_by?: string | null; // Supabase Auth UUID
  rejected_by_name?: string | null;
  rejected_at?: string | null;
  rejection_reason?: string | null;
  status: "pending" | "approved" | "rejected";
  applied_to_stock: boolean;
  created_at?: string;
  updated_at?: string;
};

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(val?: string | null): boolean {
  if (!val) return false;
  return UUID_REGEX.test(val.trim());
}

// ── READ ──────────────────────────────────────────────────────────────────────

export async function sb_fetchStockAdjustments(
  tenantId: string
): Promise<{ adjustments: StockAdjustment[]; error: string | null; tableMissing?: boolean }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { adjustments: [], error: "Tenant ID required" };

  try {
    await ensureShopSupabaseSession(cleanTenantId);

    const { data, error } = await supabase
      .from("stock_adjustments")
      .select("*")
      .eq("tenant_id", cleanTenantId)
      .order("created_at", { ascending: false });

    if (error) {
      const isMissing = error.message?.includes("schema cache") || error.code === "42P01";
      return { adjustments: [], error: error.message, tableMissing: isMissing };
    }

    const adjustments: StockAdjustment[] = (data ?? []).map((r: DbStockAdjustmentRow) => ({
      id: r.id,
      tenantId: r.tenant_id,
      adjustmentNo: r.adjustment_no,
      medicineId: r.medicine_id,
      medicineName: r.medicine_name,
      manufacturer: r.manufacturer || "",
      batch: r.batch || "",
      expiry: r.expiry || "",
      previousStock: Math.trunc(Number(r.previous_stock) || 0),
      adjustmentQty: Math.abs(Math.trunc(Number(r.adjustment_qty) || 0)),
      newStock: Math.trunc(Number(r.new_stock) || 0),
      adjustmentType: r.adjustment_type,
      reason: r.reason,
      requestedBy: r.requested_by,
      requestedByName: r.requested_by_name || "Employee",
      requestedAt: r.requested_at || r.created_at || new Date().toISOString(),
      approvedBy: r.approved_by || null,
      approvedByName: r.approved_by_name || null,
      approvedAt: r.approved_at || null,
      rejectedBy: r.rejected_by || null,
      rejectedByName: r.rejected_by_name || null,
      rejectedAt: r.rejected_at || null,
      rejectionReason: r.rejection_reason || null,
      status: r.status,
      appliedToStock: Boolean(r.applied_to_stock),
      createdAt: r.created_at || new Date().toISOString(),
      updatedAt: r.updated_at || new Date().toISOString(),
    }));

    return { adjustments, error: null };
  } catch (err: any) {
    return { adjustments: [], error: err?.message ?? String(err) };
  }
}

// ── INSERT ────────────────────────────────────────────────────────────────────

export async function sb_insertStockAdjustment(
  tenantId: string,
  adj: StockAdjustment
): Promise<{ error: string | null; tableMissing?: boolean }> {
  return sb_bulkInsertStockAdjustments(tenantId, [adj]);
}

export async function sb_bulkInsertStockAdjustments(
  tenantId: string,
  adjustments: StockAdjustment[]
): Promise<{ error: string | null; tableMissing?: boolean }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required" };
  if (!adjustments || adjustments.length === 0) return { error: null };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
    if (!sessionCheck.ok) {
      return { error: sessionCheck.error || "Authenticated session required to submit stock adjustment." };
    }

    const sessionUid = sessionCheck.uid;

    const rows: DbStockAdjustmentRow[] = [];
    for (const adj of adjustments) {
      // Determine valid UUID for requested_by - Never allow application IDs (ADMIN, E4725, unknown)
      let requesterUuid = isValidUuid(adj.requestedBy) ? adj.requestedBy!.trim() : "";
      if (!requesterUuid) {
        if (isValidUuid(sessionUid)) {
          requesterUuid = sessionUid as string;
        } else {
          return {
            error: `Valid Supabase Auth UUID required for requested_by (got "${adj.requestedBy || "none"}"). Application identifiers (such as ADMIN or employee codes) cannot be used in UUID columns. Please ensure a valid Supabase session.`,
          };
        }
      }

      // Live DB requires positive integer for adjustment_qty
      const safeQty = Math.abs(Math.trunc(Number(adj.adjustmentQty) || 0));
      if (safeQty <= 0) {
        return { error: `Adjustment quantity must be a positive whole number (got "${adj.adjustmentQty}").` };
      }

      // Preserve adjustment_type as 'excess' or 'shortage'
      const adjType = adj.adjustmentType === "excess" ? "excess" : "shortage";

      const prevStock = Math.trunc(Number(adj.previousStock) || 0);
      const newStock = Math.trunc(Number(adj.newStock) || 0);

      rows.push({
        id: adj.id,
        tenant_id: cleanTenantId,
        adjustment_no: adj.adjustmentNo,
        medicine_id: adj.medicineId,
        medicine_name: adj.medicineName,
        manufacturer: adj.manufacturer || "",
        batch: adj.batch || "",
        expiry: adj.expiry || "",
        previous_stock: prevStock,
        adjustment_qty: safeQty, // strictly positive integer
        new_stock: newStock,
        adjustment_type: adjType,
        reason: adj.reason,
        requested_by: requesterUuid, // valid Supabase Auth UUID
        requested_by_name: (adj.requestedByName || "Employee").trim(), // separate display name
        requested_at: adj.requestedAt || new Date().toISOString(),
        approved_by: isValidUuid(adj.approvedBy) ? adj.approvedBy : null,
        approved_by_name: adj.approvedByName || null,
        approved_at: adj.approvedAt || null,
        rejected_by: isValidUuid(adj.rejectedBy) ? adj.rejectedBy : null,
        rejected_by_name: adj.rejectedByName || null,
        rejected_at: adj.rejectedAt || null,
        rejection_reason: adj.rejectionReason || null,
        status: adj.status || "pending",
        applied_to_stock: Boolean(adj.appliedToStock),
        created_at: adj.createdAt || new Date().toISOString(),
        updated_at: adj.updatedAt || new Date().toISOString(),
      });
    }

    const { data, error } = await supabase.from("stock_adjustments").insert(rows).select("id, adjustment_no");
    if (error) {
      const isMissing = error.message?.includes("schema cache") || error.code === "42P01";
      return { error: `Database insert failed: ${error.message} (${error.code || "unknown"})`, tableMissing: isMissing };
    }
    return { error: null };
  } catch (err: any) {
    return { error: err?.message ?? String(err) };
  }
}

// ── APPROVAL (SERVER-SIDE RPC) ────────────────────────────────────────────────

export async function sb_approveStockAdjustmentRpc(
  tenantId: string,
  adjustmentId: string
): Promise<{ success: boolean; error: string | null; newStock?: number }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { success: false, error: "Tenant ID required" };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
    if (!sessionCheck.ok) {
      return { success: false, error: sessionCheck.error || "Valid Shop Admin authentication session required." };
    }

    // Call atomic PostgreSQL RPC
    const { data, error } = await supabase.rpc("fn_approve_stock_adjustment", {
      p_adjustment_id: adjustmentId,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    if (data && typeof data === "object") {
      if (data.success) {
        return { success: true, error: null, newStock: Number(data.new_stock) };
      } else {
        return { success: false, error: data.error || "Approval rejected by server policy." };
      }
    }

    return { success: true, error: null };
  } catch (err: any) {
    return { success: false, error: err?.message ?? String(err) };
  }
}

// ── REJECTION ─────────────────────────────────────────────────────────────────

export async function sb_rejectStockAdjustmentStatus(
  tenantId: string,
  id: string,
  patch?: {
    status?: "rejected";
    applied_to_stock?: boolean;
    rejected_by_name?: string | null;
    rejection_reason?: string | null;
  }
): Promise<{ error: string | null }> {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) return { error: "Tenant ID required" };

  try {
    const sessionCheck = await ensureShopSupabaseSession(cleanTenantId);
    if (!sessionCheck.ok) {
      return { error: sessionCheck.error || "Valid Shop Admin authentication session required." };
    }

    // Call atomic PostgreSQL RPC for rejection (SECURITY DEFINER)
    const { data, error } = await supabase.rpc("fn_reject_stock_adjustment", {
      p_adjustment_id: id,
      p_rejection_reason: patch?.rejection_reason || "Rejected by Shop Admin",
    });

    if (error) {
      return { error: error.message };
    }

    if (data && typeof data === "object") {
      if (!data.success) {
        return { error: data.error || "Rejection rejected by server policy." };
      }
    }

    return { error: null };
  } catch (err: any) {
    return { error: err?.message ?? String(err) };
  }
}
