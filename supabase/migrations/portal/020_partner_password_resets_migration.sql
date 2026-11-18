-- ==============================================================================
-- RSP MEDIBILL STAGED MIGRATION 5 OF 5
-- File: supabase/migrations/portal/020_partner_password_resets_migration.sql
-- Depends On: 016_revoke_unsafe_grants.sql, 019_portal_missing_rls_and_guards.sql
-- Purpose:
--   1. Replaces the skipped duplicate `008_partner_password_lifecycle.sql`
--      migration (which collided with `008_partner_shop_leads_and_terms.sql`).
--   2. Creates `public.portal_partner_password_resets` with strict RLS & grants.
--   3. Creates `public.fn_partner_request_password_reset(TEXT, TEXT)` fixing the
--      UUID bug in the original `008_partner_password_lifecycle.sql` where
--      `portal_notifications.id` (UUID in production) was passed a TEXT value.
-- ==============================================================================

-- 1. Create table public.portal_partner_password_resets
CREATE TABLE IF NOT EXISTS public.portal_partner_password_resets (
  id TEXT PRIMARY KEY DEFAULT ('PRR-' || to_char(timezone('utc'::text, now()), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6)),
  partner_id TEXT NOT NULL REFERENCES public.referral_partners(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  phone TEXT,
  reason TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'completed')) DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  approved_at TIMESTAMPTZ,
  approved_by TEXT,
  rejected_at TIMESTAMPTZ,
  rejected_by TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_partner_pwd_resets_partner_status
  ON public.portal_partner_password_resets (partner_id, status);

CREATE INDEX IF NOT EXISTS idx_partner_pwd_resets_status_created
  ON public.portal_partner_password_resets (status, created_at DESC);

-- 2. Strict RLS (Main Admin ALL; Partner SELECT own only; NO anon table policies)
ALTER TABLE public.portal_partner_password_resets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_password_resets" ON public.portal_partner_password_resets;
DROP POLICY IF EXISTS "partner_select_own_password_resets" ON public.portal_partner_password_resets;
DROP POLICY IF EXISTS "partner_insert_own_password_resets" ON public.portal_partner_password_resets;

CREATE POLICY "admin_all_password_resets"
  ON public.portal_partner_password_resets
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_own_password_resets"
  ON public.portal_partner_password_resets
  FOR SELECT
  TO authenticated
  USING (partner_id = public.get_auth_partner_id());

-- 3. RPC: fn_partner_request_password_reset (Fixes portal_notifications.id UUID cast)
CREATE OR REPLACE FUNCTION public.fn_partner_request_password_reset(
  p_identifier TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_clean_ident TEXT;
  v_clean_reason TEXT;
  v_partner RECORD;
  v_pending_count INT;
  v_new_id TEXT;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
  v_clean_ident := lower(trim(coalesce(p_identifier, '')));
  v_clean_reason := trim(coalesce(p_reason, ''));

  IF v_clean_ident = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Registered email, mobile number, or Partner ID is required.'
    );
  END IF;

  SELECT id, name, email, phone, status, auth_user_id
  INTO v_partner
  FROM public.referral_partners
  WHERE lower(id) = v_clean_ident
     OR lower(email) = v_clean_ident
     OR phone = replace(v_clean_ident, ' ', '')
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No registered referral partner found matching "' || p_identifier || '".'
    );
  END IF;

  IF v_partner.status = 'suspended' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This partner account (' || v_partner.id || ') is suspended. Please contact RSP Softwares administration directly.'
    );
  END IF;

  SELECT COUNT(*)
  INTO v_pending_count
  FROM public.portal_partner_password_resets
  WHERE partner_id = v_partner.id
    AND status = 'pending'
    AND requested_at >= (v_now - INTERVAL '24 hours');

  IF v_pending_count > 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'A password reset request for ' || v_partner.name || ' (' || v_partner.id || ') is already pending review by Main Admin. Please wait for administrator approval.'
    );
  END IF;

  v_new_id := 'PRR-' || to_char(v_now, 'YYYYMMDD') || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);

  INSERT INTO public.portal_partner_password_resets (
    id,
    partner_id,
    email,
    phone,
    reason,
    status,
    requested_at,
    created_at,
    updated_at
  ) VALUES (
    v_new_id,
    v_partner.id,
    v_partner.email,
    v_partner.phone,
    NULLIF(v_clean_reason, ''),
    'pending',
    v_now,
    v_now,
    v_now
  );

  -- Production `portal_notifications.id` is UUID (auto-generated via gen_random_uuid())
  INSERT INTO public.portal_notifications (
    id,
    recipient_role,
    recipient_id,
    title,
    message,
    link,
    is_read,
    type,
    created_at
  ) VALUES (
    gen_random_uuid(),
    'admin',
    NULL,
    'Partner Password Reset Requested',
    v_partner.name || ' (' || v_partner.id || ') requested an administrator password reset.',
    '/superadmin?tab=resets',
    false,
    'warning',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_new_id,
    'partner_id', v_partner.id,
    'partner_name', v_partner.name,
    'email', v_partner.email,
    'message', 'Password reset request submitted successfully. RSP MediBill Main Admin will review and issue new credentials.'
  );
END;
$$;

-- 4. Least-privilege Grants (zero anon direct table access; RPC callable pre-login)
REVOKE ALL ON TABLE public.portal_partner_password_resets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.portal_partner_password_resets TO authenticated;
GRANT ALL ON TABLE public.portal_partner_password_resets TO service_role;

REVOKE ALL ON FUNCTION public.fn_partner_request_password_reset(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_partner_request_password_reset(TEXT, TEXT) TO anon, authenticated, service_role;

-- ==============================================================================
-- VERIFICATION QUERIES:
--   SELECT to_regclass('public.portal_partner_password_resets') AS table_exists;
--   SELECT policyname, roles, cmd FROM pg_policies
--   WHERE schemaname = 'public' AND tablename = 'portal_partner_password_resets';
--   SELECT grantee, privilege_type FROM information_schema.role_table_grants
--   WHERE table_schema = 'public' AND table_name = 'portal_partner_password_resets';
--
-- ROLLBACK GUIDANCE:
--   -- Only roll back if zero reset rows are needed (note: dropping deletes table rows):
--   -- REVOKE EXECUTE ON FUNCTION public.fn_partner_request_password_reset(TEXT, TEXT) FROM anon, authenticated;
--   -- DROP FUNCTION IF EXISTS public.fn_partner_request_password_reset(TEXT, TEXT);
--   -- Prefer keeping the table intact and disabling RPC access over DROP TABLE.
-- ==============================================================================

