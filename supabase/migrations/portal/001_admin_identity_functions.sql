-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/001_admin_identity_functions.sql
-- Execution Order: 1 of 7
-- Purpose:
--   1. Ensures referral_partners has an auth_user_id column linked to Supabase auth.users(id).
--   2. Defines the secure public.is_admin() helper with fixed search_path to prevent hijacking.
--   3. Defines the secure public.get_auth_partner_id() helper mapping strictly via auth_user_id.
--      Email-based partner identity matching is completely eliminated.
--   4. Configures least-privilege function execution permissions (no PUBLIC/anon execute).
--
-- Affected Tables:
--   - public.referral_partners (adds auth_user_id column & index if not present)
--   - public.portal_admin_users (read-only verification of authenticated admin)
--
-- Safety Guarantees:
--   - Does NOT touch public.tenants or any existing medical shop billing tables.
--   - Does NOT reference any nonexistent 'role' column in portal_admin_users.
--   - Does NOT include any hardcoded email allowlists.
-- ==============================================================================

-- 1. Ensure referral_partners has auth_user_id column
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'referral_partners' 
      AND column_name = 'auth_user_id'
  ) THEN
    ALTER TABLE public.referral_partners 
      ADD COLUMN auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
    RAISE NOTICE 'Added column auth_user_id to public.referral_partners';
  ELSE
    RAISE NOTICE 'Column auth_user_id already exists in public.referral_partners';
  END IF;
END $$;

-- Create index on auth_user_id for high-performance session lookups
CREATE INDEX IF NOT EXISTS idx_referral_partners_auth_user_id 
  ON public.referral_partners(auth_user_id);

-- 2. Main Admin Identity Verification Function
-- Strict check against portal_admin_users: user_id = auth.uid() AND is_active = true
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- If caller is not authenticated, fail closed immediately
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.portal_admin_users
    WHERE user_id = auth.uid()
      AND is_active = true
  );
END;
$$;

-- Restrict function execution
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

COMMENT ON FUNCTION public.is_admin() IS 
  'Returns true if the authenticated user has an active record in public.portal_admin_users. Uses fixed search_path.';

-- 3. Referral Partner Identity Resolver
-- Resolves the authenticated partner ID strictly via auth_user_id = auth.uid()
-- Enforces that partner status must be active. No email allowlist or email-based matching.
CREATE OR REPLACE FUNCTION public.get_auth_partner_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id text;
BEGIN
  -- If caller is not authenticated, fail closed immediately
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_partner_id
  FROM public.referral_partners
  WHERE auth_user_id = auth.uid()
    AND status = 'active'
  LIMIT 1;

  RETURN v_partner_id;
END;
$$;

-- Restrict function execution
REVOKE ALL ON FUNCTION public.get_auth_partner_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_auth_partner_id() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_auth_partner_id() TO authenticated, service_role;

COMMENT ON FUNCTION public.get_auth_partner_id() IS 
  'Returns partner ID for the authenticated Supabase user matching referral_partners.auth_user_id with status active.';

-- ==============================================================================
-- VERIFICATION QUERIES (Run after executing to verify setup)
-- ==============================================================================
-- 1. Check functions exist with fixed search_path:
--    SELECT proname, prosecdef, proconfig FROM pg_proc WHERE proname IN ('is_admin', 'get_auth_partner_id');
-- 2. Verify column in referral_partners:
--    SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'referral_partners' AND column_name = 'auth_user_id';

