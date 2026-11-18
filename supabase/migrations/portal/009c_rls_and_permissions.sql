-- ==============================================================================
-- MIGRATION 009c: Row Level Security (RLS) Policies & Explicit Grants
-- Location: supabase/migrations/portal/009c_rls_and_permissions.sql
--
-- PURPOSE:
--   1. Secure subscription_plans table: Main Admin can manage all plans;
--      Partners and public can view ONLY active plans.
--   2. Enforce strict isolation on clients table: Partners can only view their
--      own referred clients.
--   3. Secure tenants table: Main Admin can manage tenants; desktop app can
--      read active tenant records for local shop login.
--   4. Grant least-privilege permissions across roles.
--
-- STRICT SAFETY RULES:
--   - Uses verified public.is_admin() and auth.role() = 'service_role'.
--   - Does NOT use CURRENT_USER.
--   - Preserves offline/desktop shop login and tenant isolation.
--   - DO NOT EXECUTE until explicitly approved by administrator.
-- ==============================================================================

-- ============================================================================
-- 1. SUBSCRIPTION PLANS RLS
-- ============================================================================
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_subscription_plans" ON public.subscription_plans;
DROP POLICY IF EXISTS "admin_all_subscription_plans" ON public.subscription_plans;
DROP POLICY IF EXISTS "partner_and_public_read_active_subscription_plans" ON public.subscription_plans;

-- Main Admin full access (SELECT, INSERT, UPDATE, DELETE)
CREATE POLICY "admin_all_subscription_plans"
  ON public.subscription_plans
  FOR ALL
  TO authenticated
  USING (public.is_admin() OR auth.role() = 'service_role')
  WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- Partners & Portal users read-only access to active plans
CREATE POLICY "partner_and_public_read_active_subscription_plans"
  ON public.subscription_plans
  FOR SELECT
  TO anon, authenticated
  USING (active = true OR public.is_admin() OR auth.role() = 'service_role');

-- ============================================================================
-- 2. CLIENTS TABLE RLS
-- ============================================================================
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_clients" ON public.clients;
DROP POLICY IF EXISTS "partner_select_own_clients" ON public.clients;

-- Main Admin full access to all clients
CREATE POLICY "admin_all_clients"
  ON public.clients
  FOR ALL
  TO authenticated
  USING (public.is_admin() OR auth.role() = 'service_role')
  WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- Partners can ONLY view clients attributed to their partner_id
CREATE POLICY "partner_select_own_clients"
  ON public.clients
  FOR SELECT
  TO authenticated
  USING (partner_id = public.get_auth_partner_id());

-- ============================================================================
-- 3. TENANTS TABLE RLS
-- ============================================================================
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_tenants" ON public.tenants;
DROP POLICY IF EXISTS "desktop_tenant_login_select" ON public.tenants;

-- Main Admin full management of tenants
CREATE POLICY "admin_all_tenants"
  ON public.tenants
  FOR ALL
  TO authenticated
  USING (public.is_admin() OR auth.role() = 'service_role')
  WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- Desktop billing application tenant resolution for shop login
CREATE POLICY "desktop_tenant_login_select"
  ON public.tenants
  FOR SELECT
  TO anon, authenticated
  USING (active = true);

-- ============================================================================
-- 4. EXPLICIT ROLE GRANTS
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Subscription plans
GRANT SELECT ON public.subscription_plans TO anon, authenticated;
GRANT ALL ON public.subscription_plans TO service_role;

-- Clients
GRANT SELECT, INSERT, UPDATE ON public.clients TO authenticated;
GRANT ALL ON public.clients TO service_role;

-- Tenants
GRANT SELECT, INSERT, UPDATE ON public.tenants TO anon, authenticated;
GRANT ALL ON public.tenants TO service_role;

-- Sequences
GRANT USAGE, SELECT ON SEQUENCE public.seq_client_id TO authenticated, service_role;

