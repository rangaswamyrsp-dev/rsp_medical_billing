-- ==============================================================================
-- RSP MEDIBILL STAGED MIGRATION 1 OF 5
-- File: supabase/migrations/portal/016_revoke_unsafe_grants.sql
-- Purpose:
--   1. Revokes TRUNCATE, TRIGGER, and REFERENCES privileges from `anon`,
--      `authenticated`, and `PUBLIC` across all existing `public` base tables.
--      (TRUNCATE bypasses RLS DELETE policies and is unsafe for client roles.)
--   2. Revokes all `anon` & `PUBLIC` privileges on portal/internal/unused tables
--      that have NO legacy shop or employee `anon` dependency.
--   3. Preserves `anon` SELECT/INSERT/UPDATE/DELETE on shop & QR tables still
--      used by unmigrated shops, Shop Employees, and /medicine-lookup.
--   4. Hardens `public.is_authorized_tenant_user(text, text[])` and ensures
--      least-privilege function execution grants + index on `profiles`.
--
-- Safety Guarantees:
--   - Zero tables or columns dropped. Zero production rows modified.
--   - Does NOT disable RLS or create USING (true) / WITH CHECK (true) policies.
--   - Preserves all legacy shop, employee, and /medicine-lookup workflows.
-- ==============================================================================

-- 1. Harden tenant authorization helper (already present in production; adds
--    whitespace/null safety without breaking existing dependent policies)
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

CREATE INDEX IF NOT EXISTS idx_profiles_tenant_active
  ON public.profiles(tenant_id, active);

-- 2. Revoke TRUNCATE, TRIGGER, REFERENCES across all public base tables
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.%I FROM PUBLIC, anon, authenticated;',
      r.tablename
    );
  END LOOP;
END $$;

-- 3. Revoke ALL anon & PUBLIC grants on Portal, Internal, Auth & Empty Legacy Tables
--    (None of these are accessed by legacy shop/employee anon flows.)
DO $$
DECLARE
  tbl text;
  portal_and_internal_tables text[] := ARRAY[
    'portal_admin_users',
    'profiles',
    'clients',
    'client_installation_logs',
    'referral_partners',
    'partner_leads',
    'partner_shop_leads',
    'partner_terms_acceptances',
    'portal_notifications',
    'referral_terms_versions',
    'subscription_plans',
    'working_locations',
    'partner_bank_details',
    'referral_commissions',
    'referral_settings',
    'withdrawal_requests',
    'portal_audit_logs',
    'auth_rate_limits',
    'shop_provisioning_locks',
    'employees',
    'store_backups'
  ];
BEGIN
  FOREACH tbl IN ARRAY portal_and_internal_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon;', tbl);
    END IF;
  END LOOP;
END $$;

-- 4. Lock direct client writes on `profiles` for `authenticated`
--    (Writes to `profiles` are strictly server-managed via Edge Functions / service_role.)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM authenticated;

-- 5. Preserve service_role maintenance access
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', r.tablename);
  END LOOP;
END $$;

-- ==============================================================================
-- VERIFICATION QUERIES (Run read-only after applying):
--
--   -- 1) Confirm zero TRUNCATE / TRIGGER / REFERENCES grants remain for anon or authenticated:
--   SELECT table_name, grantee, privilege_type
--   FROM information_schema.role_table_grants
--   WHERE table_schema = 'public'
--     AND grantee IN ('anon', 'authenticated')
--     AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES');
--
--   -- 2) Confirm zero anon grants remain on portal/internal tables:
--   SELECT table_name, grantee, privilege_type
--   FROM information_schema.role_table_grants
--   WHERE table_schema = 'public'
--     AND grantee = 'anon'
--     AND table_name IN (
--       'portal_admin_users','profiles','clients','client_installation_logs',
--       'referral_partners','partner_leads','partner_shop_leads',
--       'partner_terms_acceptances','portal_notifications','referral_terms_versions',
--       'subscription_plans','working_locations','partner_bank_details',
--       'referral_commissions','referral_settings','withdrawal_requests',
--       'portal_audit_logs','auth_rate_limits','shop_provisioning_locks',
--       'employees','store_backups'
--     );
--
-- ROLLBACK GUIDANCE:
--   -- Only if an unexpected client dependency is found, restore specific grant cleanly:
--   -- GRANT SELECT ON TABLE public.<table_name> TO anon;
--   -- Do NOT re-grant TRUNCATE, TRIGGER, or REFERENCES to anon or authenticated.
-- ==============================================================================

