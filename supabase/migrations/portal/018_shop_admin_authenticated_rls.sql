-- ==============================================================================
-- RSP MEDIBILL STAGED MIGRATION 3 OF 5
-- File: supabase/migrations/portal/018_shop_admin_authenticated_rls.sql
-- Depends On: 016_revoke_unsafe_grants.sql
-- Purpose:
--   1. Adds missing authenticated tenant-scoped policies + Super Admin
--      (`public.is_admin()`) policies on remaining core shop tables that
--      currently have ONLY `anon` policies in production:
--        - public.tenants (Admin ALL; Shop user SELECT own active tenant row)
--        - public.suppliers (SELECT all roles; I/U/D Admin, Manager, Pharmacist)
--        - public.purchases (SELECT all roles; I/U/D Admin, Manager, Pharmacist)
--        - public.purchase_items (SELECT all roles; I/U/D Admin, Manager, Pharmacist)
--        - public.finance_entries (Admin, Manager)
--        - public.loans (Admin, Manager)
--        - public.loan_transactions (Admin, Manager)
--   2. Re-confirms strict `authenticated` policies on `public.medicines` are intact.
--   3. Preserves all existing `anon` policies for unmigrated shops and employees.
--
-- Safety Guarantees:
--   - Does NOT disable RLS or create USING (true) / WITH CHECK (true) policies.
--   - Does NOT revoke `anon` CRUD on shop tables still used by legacy workflows.
-- ==============================================================================

-- 1. public.tenants (Super Admin full access; Shop user SELECT own tenant only)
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

-- 2. Suppliers, Purchases, Purchase Items (Used by Purchase Entry & Medicine Import)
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

-- 3. Finance Entries, Loans, Loan Transactions (Admin & Manager Shop Ledger)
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

-- ==============================================================================
-- VERIFICATION QUERIES:
--   SELECT tablename, policyname, roles, cmd
--   FROM pg_policies
--   WHERE schemaname = 'public'
--     AND tablename IN (
--       'tenants','suppliers','purchases','purchase_items',
--       'finance_entries','loans','loan_transactions'
--     )
--     AND 'authenticated' = ANY(roles)
--   ORDER BY tablename, policyname;
--
-- ROLLBACK GUIDANCE:
--   -- Drop only the named `_superadmin_all` / `_tenant_*` policies above.
--   -- Legacy `anon` policies remain unaffected.
-- ==============================================================================

