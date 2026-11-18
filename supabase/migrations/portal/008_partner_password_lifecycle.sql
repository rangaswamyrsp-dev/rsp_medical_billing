-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/008_partner_password_lifecycle.sql
-- Execution Order: 8 of 8
-- Purpose:
--   1. Creates table public.portal_partner_password_resets for tracking partner
--      password reset requests and administrator approval lifecycle.
--   2. Enables Row Level Security (RLS) with strict administrator and partner isolation.
--   3. Provides fn_partner_request_password_reset RPC for rate-limited reset submissions.
--   4. Provides fn_admin_review_password_reset RPC for administrator auditing.
--   5. Grants least-privilege permissions to authenticated and service_role.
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

-- Index for fast lookup by partner_id and status
CREATE INDEX IF NOT EXISTS idx_partner_pwd_resets_partner_status
  ON public.portal_partner_password_resets (partner_id, status);

CREATE INDEX IF NOT EXISTS idx_partner_pwd_resets_status_created
  ON public.portal_partner_password_resets (status, created_at DESC);

-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.portal_partner_password_resets ENABLE ROW LEVEL SECURITY;

-- Drop any conflicting legacy policies on this table
DROP POLICY IF EXISTS admin_all_password_resets ON public.portal_partner_password_resets;
DROP POLICY IF EXISTS partner_select_own_password_resets ON public.portal_partner_password_resets;
DROP POLICY IF EXISTS partner_insert_own_password_resets ON public.portal_partner_password_resets;

-- Main Admin has full access to all password reset records
CREATE POLICY admin_all_password_resets
  ON public.portal_partner_password_resets
  FOR ALL
  TO authenticated
  USING (public.is_admin() = true)
  WITH CHECK (public.is_admin() = true);

-- Referral Partners can view only their own password reset requests
CREATE POLICY partner_select_own_password_resets
  ON public.portal_partner_password_resets
  FOR SELECT
  TO authenticated
  USING (partner_id = public.get_auth_partner_id());

-- 3. RPC: fn_partner_request_password_reset
-- Allows a partner to request a password reset (callable prior to login or from account settings)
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

  -- 1. Locate partner record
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

  -- 2. Check if partner is suspended
  IF v_partner.status = 'suspended' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This partner account (' || v_partner.id || ') is suspended. Please contact RSP Softwares administration directly.'
    );
  END IF;

  -- 3. Rate-limiting: Check for existing pending request in last 24 hours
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

  -- 4. Generate ID and Insert reset request
  v_new_id := 'PRR-' || to_char(v_now, 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);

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

  -- 5. Notify Main Admin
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
    'NOTIF-' || extract(epoch from v_now)::bigint,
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

-- 4. Grants on Table and RPC Functions
GRANT SELECT, INSERT, UPDATE ON public.portal_partner_password_resets TO authenticated;
GRANT ALL ON public.portal_partner_password_resets TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_partner_request_password_reset(TEXT, TEXT) TO anon, authenticated, service_role;

