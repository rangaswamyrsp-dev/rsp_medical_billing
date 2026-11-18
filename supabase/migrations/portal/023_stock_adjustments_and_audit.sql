-- =============================================================================
-- MIGRATION 023: STOCK ADJUSTMENTS & AUDIT WORKFLOW
-- Project: RSP MediBill
-- Target Database: PostgreSQL (Supabase Production)
--
-- CORE CHANGES:
--   1. Schema Creation:
--      - Creates public.stock_adjustments table for inventory reconciliation
--   2. Performance & Security Indexes:
--      - stock_adjustments(tenant_id, status)
--      - stock_adjustments(tenant_id, created_at DESC)
--      - stock_adjustments(tenant_id, medicine_id)
--   3. Row Level Security (RLS):
--      - Super Admin full access
--      - Tenant-scoped SELECT & INSERT for authenticated staff
--      - Tenant-scoped UPDATE (Approval / Rejection) strictly restricted to Shop Admin
--   4. Atomic RPC:
--      - fn_approve_stock_adjustment: atomically applies stock adjustment to
--        public.medicines without double-counting and records audit log.
--
-- SAFETY & COMPATIBILITY:
--   - 100% transactional (BEGIN ... COMMIT).
--   - Idempotent and non-destructive: zero rows dropped.
-- =============================================================================

BEGIN;

-- 1. Create stock_adjustments table
CREATE TABLE IF NOT EXISTS public.stock_adjustments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  adjustment_no TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  medicine_name TEXT NOT NULL,
  manufacturer TEXT,
  batch TEXT,
  expiry TEXT,
  previous_stock NUMERIC NOT NULL DEFAULT 0,
  adjustment_qty NUMERIC NOT NULL,
  new_stock NUMERIC NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('excess', 'shortage')),
  reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requested_by_name TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by TEXT,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejected_by TEXT,
  rejected_by_name TEXT,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  applied_to_stock BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Indexes
CREATE INDEX IF NOT EXISTS idx_stock_adjustments_tenant_status
  ON public.stock_adjustments (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_tenant_created
  ON public.stock_adjustments (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_tenant_med
  ON public.stock_adjustments (tenant_id, medicine_id);

-- 3. Row Level Security
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_adjustments_superadmin_all" ON public.stock_adjustments;
DROP POLICY IF EXISTS "stock_adjustments_tenant_select" ON public.stock_adjustments;
DROP POLICY IF EXISTS "stock_adjustments_tenant_insert" ON public.stock_adjustments;
DROP POLICY IF EXISTS "stock_adjustments_tenant_update" ON public.stock_adjustments;

CREATE POLICY "stock_adjustments_superadmin_all"
ON public.stock_adjustments
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "stock_adjustments_tenant_select"
ON public.stock_adjustments
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "stock_adjustments_tenant_insert"
ON public.stock_adjustments
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "stock_adjustments_tenant_update"
ON public.stock_adjustments
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin']
  )
);

-- 4. Atomic Approval RPC function
CREATE OR REPLACE FUNCTION public.fn_approve_stock_adjustment(
  p_adjustment_id TEXT,
  p_approver_id TEXT,
  p_approver_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_adj public.stock_adjustments%ROWTYPE;
  v_current_stock NUMERIC;
  v_final_stock NUMERIC;
BEGIN
  -- 1. Fetch and lock adjustment record
  SELECT * INTO v_adj
  FROM public.stock_adjustments
  WHERE id = p_adjustment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Adjustment record not found');
  END IF;

  IF v_adj.status = 'approved' OR v_adj.applied_to_stock THEN
    RETURN jsonb_build_object('success', false, 'error', 'Adjustment already approved and applied');
  END IF;

  IF v_adj.status = 'rejected' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cannot approve a rejected adjustment');
  END IF;

  -- 2. Verify caller is authorized Shop Admin for tenant
  IF NOT public.is_authorized_tenant_user(v_adj.tenant_id, ARRAY['Admin']) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Only Shop Admin can approve adjustments');
  END IF;

  -- 3. Fetch and lock medicine record
  SELECT stock INTO v_current_stock
  FROM public.medicines
  WHERE id = v_adj.medicine_id AND tenant_id = v_adj.tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target medicine record not found in inventory');
  END IF;

  -- 4. Check negative stock prevention
  IF (v_current_stock + v_adj.adjustment_qty) < 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Insufficient stock: adjustment would result in negative stock (' || (v_current_stock + v_adj.adjustment_qty) || ')'
    );
  END IF;

  -- 5. Calculate final stock
  v_final_stock := v_current_stock + v_adj.adjustment_qty;

  -- 6. Update medicine stock
  UPDATE public.medicines
  SET stock = v_final_stock,
      updated_at = NOW()
  WHERE id = v_adj.medicine_id AND tenant_id = v_adj.tenant_id;

  -- 5. Update adjustment record
  UPDATE public.stock_adjustments
  SET status = 'approved',
      applied_to_stock = TRUE,
      new_stock = v_final_stock,
      approved_by = p_approver_id,
      approved_by_name = p_approver_name,
      approved_at = NOW(),
      updated_at = NOW()
  WHERE id = p_adjustment_id;

  -- 6. Record audit log
  INSERT INTO public.audit_logs (
    id,
    tenant_id,
    actor,
    action,
    module,
    target,
    detail,
    created_at
  ) VALUES (
    'AUD' || substr(md5(random()::text || clock_timestamp()::text), 1, 10),
    v_adj.tenant_id,
    p_approver_name,
    'stock.adjust_approve',
    'Inventory',
    v_adj.medicine_name,
    v_adj.adjustment_no || ' approved. Adjusted: ' || v_adj.adjustment_qty || ' -> Final Stock: ' || v_final_stock,
    NOW()
  );

  RETURN jsonb_build_object(
    'success', true,
    'adjustment_id', p_adjustment_id,
    'new_stock', v_final_stock
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_approve_stock_adjustment(TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
