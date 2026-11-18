-- ==============================================================================
-- RSP MEDIBILL STAGED MIGRATION 2 OF 5
-- File: supabase/migrations/portal/017_fix_sales_and_history_authenticated_rls.sql
-- Depends On: 016_revoke_unsafe_grants.sql
-- Purpose:
--   1. Production currently only has `sales_tenant_insert` and `sale_items_tenant_insert`
--      for role `authenticated` — blocking Sales History, Held Bills, Returns, and
--      Billing Cancellation/Updates for authenticated Shop Admins.
--   2. Adds complete tenant-scoped `authenticated` SELECT, INSERT, UPDATE, DELETE
--      policies + Super Admin (`public.is_admin()`) access on:
--        - public.sales
--        - public.sale_items
--        - public.sales_returns
--        - public.sales_return_items
--        - public.customers
--   3. Preserves existing `anon_*` policies for unmigrated shops and Shop Employees.
--
-- Safety Guarantees:
--   - Does NOT disable RLS or create USING (true) / WITH CHECK (true) policies.
--   - Does NOT revoke `anon` CRUD on billing tables yet.
-- ==============================================================================

-- 1. public.sales (Billing & Sales History)
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales_superadmin_all" ON public.sales;
DROP POLICY IF EXISTS "sales_tenant_select" ON public.sales;
DROP POLICY IF EXISTS "sales_tenant_insert" ON public.sales;
DROP POLICY IF EXISTS "sales_tenant_update" ON public.sales;
DROP POLICY IF EXISTS "sales_tenant_delete" ON public.sales;

CREATE POLICY "sales_superadmin_all"
ON public.sales
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "sales_tenant_select"
ON public.sales
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sales_tenant_insert"
ON public.sales
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sales_tenant_update"
ON public.sales
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sales_tenant_delete"
ON public.sales
FOR DELETE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- 2. public.sale_items (Bill Line Items & History)
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sale_items_superadmin_all" ON public.sale_items;
DROP POLICY IF EXISTS "sale_items_tenant_select" ON public.sale_items;
DROP POLICY IF EXISTS "sale_items_tenant_insert" ON public.sale_items;
DROP POLICY IF EXISTS "sale_items_tenant_update" ON public.sale_items;
DROP POLICY IF EXISTS "sale_items_tenant_delete" ON public.sale_items;

CREATE POLICY "sale_items_superadmin_all"
ON public.sale_items
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "sale_items_tenant_select"
ON public.sale_items
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sale_items_tenant_insert"
ON public.sale_items
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sale_items_tenant_update"
ON public.sale_items
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sale_items_tenant_delete"
ON public.sale_items
FOR DELETE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- 3. public.sales_returns & public.sales_return_items
ALTER TABLE public.sales_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_return_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales_returns_superadmin_all" ON public.sales_returns;
DROP POLICY IF EXISTS "sales_returns_tenant_all" ON public.sales_returns;
DROP POLICY IF EXISTS "sales_return_items_superadmin_all" ON public.sales_return_items;
DROP POLICY IF EXISTS "sales_return_items_tenant_all" ON public.sales_return_items;

CREATE POLICY "sales_returns_superadmin_all"
ON public.sales_returns
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "sales_returns_tenant_all"
ON public.sales_returns
FOR ALL
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "sales_return_items_superadmin_all"
ON public.sales_return_items
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "sales_return_items_tenant_all"
ON public.sales_return_items
FOR ALL
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

-- 4. public.customers (Billing Customer Lookup & Credit Balance Sync)
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customers_superadmin_all" ON public.customers;
DROP POLICY IF EXISTS "customers_tenant_select" ON public.customers;
DROP POLICY IF EXISTS "customers_tenant_insert" ON public.customers;
DROP POLICY IF EXISTS "customers_tenant_update" ON public.customers;
DROP POLICY IF EXISTS "customers_tenant_delete" ON public.customers;

CREATE POLICY "customers_superadmin_all"
ON public.customers
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "customers_tenant_select"
ON public.customers
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "customers_tenant_insert"
ON public.customers
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "customers_tenant_update"
ON public.customers
FOR UPDATE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "customers_tenant_delete"
ON public.customers
FOR DELETE
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- ==============================================================================
-- VERIFICATION QUERIES:
--   SELECT tablename, policyname, roles, cmd
--   FROM pg_policies
--   WHERE schemaname = 'public'
--     AND tablename IN ('sales','sale_items','sales_returns','sales_return_items','customers')
--   ORDER BY tablename, policyname;
--
-- ROLLBACK GUIDANCE:
--   DROP POLICY IF EXISTS "sales_superadmin_all" ON public.sales;
--   DROP POLICY IF EXISTS "sales_tenant_select" ON public.sales;
--   DROP POLICY IF EXISTS "sales_tenant_update" ON public.sales;
--   DROP POLICY IF EXISTS "sales_tenant_delete" ON public.sales;
--   -- (Restore INSERT-only state if required; do not drop `anon_*` policies.)
-- ==============================================================================

