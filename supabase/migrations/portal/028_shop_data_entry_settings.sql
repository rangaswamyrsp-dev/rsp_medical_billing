-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/028_shop_data_entry_settings.sql
-- Depends On: 001_admin_identity_functions.sql, 006_portal_rls_policies.sql
-- Purpose:
--   1. Aligns with existing `public.shop_data_entry_settings` table:
--        tenant_id TEXT (PK / UNIQUE)
--        settings JSONB
--        updated_by UUID
--        updated_at TIMESTAMPTZ
--   2. Sets secure RLS policies ensuring each shop can only view and modify its own settings.
--   3. Grants necessary table permissions to `authenticated`, `service_role`, and `anon`.
--   4. Notifies PostgREST to reload schema cache.
-- ==============================================================================

-- ── 1. Create shop_data_entry_settings Table (Exact 4 Columns) ───────────────

CREATE TABLE IF NOT EXISTS public.shop_data_entry_settings (
  tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{
    "show_code": true,
    "show_name": true,
    "show_manufacturer": true,
    "edit_manufacturer": true,
    "show_type": true,
    "edit_type": true,
    "show_category": true,
    "edit_category": true,
    "show_hsn": true,
    "edit_hsn": true,
    "require_hsn": false,
    "show_batch": true,
    "edit_batch": true,
    "require_batch": true,
    "show_expiry": true,
    "edit_expiry": true,
    "require_expiry": true,
    "show_pack": true,
    "edit_pack": true,
    "show_cost": true,
    "edit_cost": true,
    "require_cost": true,
    "show_mrp": true,
    "edit_mrp": true,
    "require_mrp": true,
    "show_quantity": true,
    "edit_quantity": true,
    "require_quantity": true,
    "show_strength": true,
    "edit_strength": true,
    "require_strength": false,
    "show_extra_qty": true,
    "edit_extra_qty": true
  }'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_shop_data_entry_settings_tenant UNIQUE (tenant_id)
);

-- Idempotent column check in case table was created with partial schema
ALTER TABLE public.shop_data_entry_settings
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.shop_data_entry_settings
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- ── 2. Create Index ──────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_shop_data_entry_settings_tenant
  ON public.shop_data_entry_settings(tenant_id);

-- ── 3. Enable Row Level Security ─────────────────────────────────────────────

ALTER TABLE public.shop_data_entry_settings ENABLE ROW LEVEL SECURITY;

-- ── 4. RLS Policies ──────────────────────────────────────────────────────────

-- Drop existing policies if any
DROP POLICY IF EXISTS "data_entry_settings_superadmin_all" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_select" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_insert" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_update" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_delete" ON public.shop_data_entry_settings;

-- 4A. Super Admin Full Access
CREATE POLICY "data_entry_settings_superadmin_all"
ON public.shop_data_entry_settings
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 4B. Shop Users: Read their own shop's settings
CREATE POLICY "data_entry_settings_tenant_select"
ON public.shop_data_entry_settings
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

-- 4C. Shop Admin & Manager: Insert their own shop's settings
CREATE POLICY "data_entry_settings_tenant_insert"
ON public.shop_data_entry_settings
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- 4D. Shop Admin & Manager: Update their own shop's settings
CREATE POLICY "data_entry_settings_tenant_update"
ON public.shop_data_entry_settings
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- ── 5. Grants ────────────────────────────────────────────────────────────────

GRANT SELECT, INSERT, UPDATE, DELETE ON public.shop_data_entry_settings TO authenticated, service_role;
GRANT SELECT ON public.shop_data_entry_settings TO anon;

-- ── 6. Refresh PostgREST Schema Cache ────────────────────────────────────────

NOTIFY pgrst, 'reload schema';

-- ── 7. Verification Query ────────────────────────────────────────────────────
-- SELECT column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'shop_data_entry_settings'
-- ORDER BY ordinal_position;
