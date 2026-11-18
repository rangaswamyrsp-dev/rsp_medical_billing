-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/015_medicines_tenant_rls.sql
-- Purpose:
--   1. Fixes "new row violates row-level security policy for table medicines"
--      for Supabase-authenticated Shop Admins (authenticated Postgres role).
--   2. Adds strict tenant-isolated RLS policies for role `authenticated` on
--      `public.medicines` and companion shop tables (`suppliers`, `purchases`,
--      `purchase_items`, `customers`, `sales`, `sale_items`, `sales_returns`,
--      `sales_return_items`, `finance_entries`, `loans`, `loan_transactions`,
--      and `tenants`) while preserving Super Admin (`public.is_admin()`) access
--      and keeping existing legacy unmigrated policies intact.
--
-- Security Guarantees:
--   - Does NOT disable RLS on any table.
--   - Does NOT create USING (true) or WITH CHECK (true) policies.
--   - Does NOT grant `anon` any new or unrestricted insert access.
--   - Strictly verifies `auth.uid()`, `public.profiles (id = auth.uid() AND active)`,
--     `public.tenants (id = tenant_id AND active)`, role membership, and matching
--     JWT `app_metadata.tenant_id` (when present).
-- ==============================================================================

-- 1. Strict Tenant Membership & Role Helper for Authenticated Shop Users
CREATE OR REPLACE FUNCTION public.is_authorized_tenant_user(
  p_tenant_id text,
  p_allowed_roles text[] DEFAULT ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND NULLIF(btrim(p_tenant_id), '') IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.tenants t ON t.id = p.tenant_id
      WHERE p.id = auth.uid()
        AND p.active IS TRUE
        AND t.active IS TRUE
        AND p.tenant_id = p_tenant_id
        AND (
          p_allowed_roles IS NULL
          OR lower(p.role) = ANY (SELECT lower(r) FROM unnest(p_allowed_roles) AS r)
        )
    )
    AND (
      NULLIF(btrim(COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')), '') IS NULL
      OR (auth.jwt() -> 'app_metadata' ->> 'tenant_id') = p_tenant_id
    );
$$;

REVOKE ALL ON FUNCTION public.is_authorized_tenant_user(text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_authorized_tenant_user(text, text[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_authorized_tenant_user(text, text[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.is_authorized_tenant_user(text, text[]) IS
  'Returns true only if auth.uid() has an active profile for the specified active tenant_id (with allowed role) and matches JWT app_metadata.tenant_id when set.';

-- Helpful lookup index on profiles(tenant_id, active)
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_active
  ON public.profiles(tenant_id, active);

-- 2. Strict Authenticated RLS Policies on `public.medicines`
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "medicines_superadmin_all" ON public.medicines;
DROP POLICY IF EXISTS "medicines_tenant_select" ON public.medicines;
DROP POLICY IF EXISTS "medicines_tenant_insert" ON public.medicines;
DROP POLICY IF EXISTS "medicines_tenant_update" ON public.medicines;
DROP POLICY IF EXISTS "medicines_tenant_delete" ON public.medicines;

CREATE POLICY "medicines_superadmin_all"
ON public.medicines
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "medicines_tenant_select"
ON public.medicines
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "medicines_tenant_insert"
ON public.medicines
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist']
  )
);

CREATE POLICY "medicines_tenant_update"
ON public.medicines
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist']
  )
);

CREATE POLICY "medicines_tenant_delete"
ON public.medicines
FOR DELETE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist']
  )
);

-- 3. Strict Authenticated RLS Policies on Companion Import & Shop Tables
-- Ensures Shop Admins logged in via Supabase Auth can complete Excel/Purchase
-- imports, POS billing, customer sync, and session tenant validation without
-- falling back to `anon`.

-- 3a. Tenants (Authenticated Super Admin full access; Shop user SELECT own tenant only)
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenants_superadmin_all" ON public.tenants;
DROP POLICY IF EXISTS "tenants_tenant_select_own" ON public.tenants;

CREATE POLICY "tenants_superadmin_all"
ON public.tenants
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "tenants_tenant_select_own"
ON public.tenants
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

-- 3b. Suppliers, Purchases, Purchase Items (Used by Medicine Import & Purchases)
DO $$
DECLARE
  tbl text;
  import_tables text[] := ARRAY['suppliers', 'purchases', 'purchase_items'];
BEGIN
  FOREACH tbl IN ARRAY import_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_superadmin_all" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_select" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_insert" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_update" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_delete" ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "%s_superadmin_all" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_select" ON public.%I FOR SELECT TO authenticated USING (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'', ''Cashier'']));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'']));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_update" ON public.%I FOR UPDATE TO authenticated USING (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist''])) WITH CHECK (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'']));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_delete" ON public.%I FOR DELETE TO authenticated USING (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'']));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 3c. Customers, Sales, Sale Items, Sales Returns (Billing & POS Operations)
DO $$
DECLARE
  tbl text;
  pos_tables text[] := ARRAY['customers', 'sales', 'sale_items', 'sales_returns', 'sales_return_items'];
BEGIN
  FOREACH tbl IN ARRAY pos_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_superadmin_all" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_all" ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "%s_superadmin_all" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_all" ON public.%I FOR ALL TO authenticated USING (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'', ''Cashier''])) WITH CHECK (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'', ''Pharmacist'', ''Cashier'']));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 3d. Finance & Loans (Admin & Manager Shop Ledger)
DO $$
DECLARE
  tbl text;
  finance_tables text[] := ARRAY['finance_entries', 'loans', 'loan_transactions'];
BEGIN
  FOREACH tbl IN ARRAY finance_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_superadmin_all" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_tenant_all" ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "%s_superadmin_all" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_tenant_all" ON public.%I FOR ALL TO authenticated USING (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager''])) WITH CHECK (public.is_authorized_tenant_user(tenant_id, ARRAY[''Admin'', ''Manager'']));',
      tbl, tbl
    );
  END LOOP;
END $$;

