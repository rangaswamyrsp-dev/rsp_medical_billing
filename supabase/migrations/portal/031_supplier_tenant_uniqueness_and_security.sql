-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/031_supplier_tenant_uniqueness_and_security.sql
-- Depends On: 015_medicines_tenant_rls.sql, 018_shop_admin_authenticated_rls.sql
-- Purpose:
--   1. Adds fast tenant-scoped normalized lookup indexes on public.suppliers
--      for name and GSTIN duplicate checks (non-destructive, safe on legacy data).
--   2. Re-affirms strict tenant-isolated RLS policies on public.suppliers.
--   3. Provides server-verified RPC public.fn_create_supplier_for_current_tenant
--      that validates active tenant membership from auth.uid(), prevents
--      cross-tenant inserts, checks duplicate normalized name/GSTIN within the
--      tenant under an advisory xact lock, and inserts safely.
-- ==============================================================================

BEGIN;

-- ── 1. Normalized Tenant Lookup Indexes (Non-destructive) ────────────────────

CREATE INDEX IF NOT EXISTS idx_suppliers_tenant_name_norm
  ON public.suppliers (tenant_id, LOWER(TRIM(name)));

CREATE INDEX IF NOT EXISTS idx_suppliers_tenant_gstin_norm
  ON public.suppliers (tenant_id, UPPER(TRIM(gstin)))
  WHERE gstin IS NOT NULL AND TRIM(gstin) <> '';

-- ── 2. Confirm Strict Row Level Security on public.suppliers ─────────────────

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.suppliers FROM PUBLIC, anon, authenticated;

-- ── 3. Server-Verified Supplier Creation RPC ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.fn_create_supplier_for_current_tenant(
  p_tenant_id TEXT DEFAULT NULL,
  p_name TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_gstin TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile_tenant TEXT;
  v_profile_role TEXT;
  v_target_tenant TEXT;
  v_clean_name TEXT;
  v_norm_name TEXT;
  v_clean_phone TEXT;
  v_clean_email TEXT;
  v_clean_gstin TEXT;
  v_clean_address TEXT;
  v_dup_id TEXT;
  v_new_id TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_uid IS NULL AND NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Authentication required.');
  END IF;

  -- Resolve tenant directly from authenticated profile (never trust client-only tenant IDs)
  SELECT p.tenant_id, p.role
  INTO v_profile_tenant, v_profile_role
  FROM public.profiles p
  JOIN public.tenants t ON t.id = p.tenant_id
  WHERE p.id = v_uid
    AND p.active IS TRUE
    AND t.active IS TRUE
  LIMIT 1;

  IF public.is_admin() THEN
    v_target_tenant := COALESCE(NULLIF(TRIM(p_tenant_id), ''), v_profile_tenant);
  ELSE
    v_target_tenant := v_profile_tenant;
    IF p_tenant_id IS NOT NULL AND TRIM(p_tenant_id) <> '' AND TRIM(p_tenant_id) <> v_target_tenant THEN
      RETURN jsonb_build_object('success', false, 'error', 'Unauthorized tenant access.');
    END IF;
    IF COALESCE(LOWER(v_profile_role), '') NOT IN ('admin', 'manager', 'pharmacist') THEN
      RETURN jsonb_build_object('success', false, 'error', 'Insufficient role permissions to add suppliers.');
    END IF;
  END IF;

  IF NULLIF(TRIM(v_target_tenant), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Active authorized tenant not found.');
  END IF;

  -- Check JWT app_metadata.tenant_id binding if present
  IF NOT public.is_admin()
     AND NULLIF(TRIM(COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')), '') IS NOT NULL
     AND (auth.jwt() -> 'app_metadata' ->> 'tenant_id') <> v_target_tenant THEN
    RETURN jsonb_build_object('success', false, 'error', 'Session tenant mismatch.');
  END IF;

  -- Validate inputs
  v_clean_name := LEFT(REGEXP_REPLACE(TRIM(COALESCE(p_name, '')), '\s+', ' ', 'g'), 150);
  IF v_clean_name = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Supplier name is required.');
  END IF;
  v_norm_name := LOWER(v_clean_name);

  v_clean_phone := NULLIF(LEFT(TRIM(COALESCE(p_phone, '')), 25), '');
  v_clean_email := NULLIF(LEFT(TRIM(COALESCE(p_email, '')), 150), '');
  v_clean_gstin := NULLIF(LEFT(UPPER(TRIM(COALESCE(p_gstin, ''))), 15), '');
  v_clean_address := NULLIF(LEFT(TRIM(COALESCE(p_address, '')), 500), '');

  IF v_clean_gstin IS NOT NULL
     AND v_clean_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid 15-character GSTIN format.');
  END IF;

  -- Transaction-scoped concurrency lock per tenant for duplicate safety
  PERFORM pg_advisory_xact_lock(hashtext('supplier_create:' || v_target_tenant));

  -- Check duplicate GSTIN inside same tenant
  IF v_clean_gstin IS NOT NULL THEN
    SELECT id INTO v_dup_id
    FROM public.suppliers
    WHERE tenant_id = v_target_tenant
      AND UPPER(TRIM(COALESCE(gstin, ''))) = v_clean_gstin
    LIMIT 1;

    IF v_dup_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'A supplier with this GSTIN already exists for your store.'
      );
    END IF;
  END IF;

  -- Check duplicate normalized name inside same tenant
  -- Allow genuinely distinct branches with different non-empty GSTINs
  SELECT id INTO v_dup_id
  FROM public.suppliers
  WHERE tenant_id = v_target_tenant
    AND LOWER(REGEXP_REPLACE(TRIM(name), '\s+', ' ', 'g')) = v_norm_name
    AND (
      v_clean_gstin IS NULL
      OR NULLIF(TRIM(COALESCE(gstin, '')), '') IS NULL
      OR UPPER(TRIM(gstin)) = v_clean_gstin
    )
  LIMIT 1;

  IF v_dup_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'A supplier with this name already exists for your store.'
    );
  END IF;

  v_new_id := 'S' || RIGHT(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT::TEXT, 8);

  INSERT INTO public.suppliers (
    id, tenant_id, name, phone, email, gstin, address, created_at, updated_at
  )
  VALUES (
    v_new_id, v_target_tenant, v_clean_name, v_clean_phone, v_clean_email, v_clean_gstin, v_clean_address, v_now, v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'supplier', jsonb_build_object(
      'id', v_new_id,
      'tenant_id', v_target_tenant,
      'name', v_clean_name,
      'phone', v_clean_phone,
      'email', v_clean_email,
      'gstin', v_clean_gstin,
      'address', v_clean_address,
      'created_at', v_now
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_create_supplier_for_current_tenant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_create_supplier_for_current_tenant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
