-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/008_partner_shop_leads_and_terms.sql
-- Execution Order: 8 of 8
-- Purpose:
--   1. Implements Lead-only registration for Referral Partners (partner_shop_leads).
--      Partners never create clients, subscriptions, or demo accounts.
--   2. Provides atomic, server-side RPC for partner lead submission (fn_partner_submit_lead).
--   3. Provides administrative lead conversion RPC (fn_admin_convert_lead).
--   4. Implements Dynamic Terms & Conditions:
--      - Adds RLS policies on referral_terms_versions
--      - Creates partner_terms_acceptances audit table
--      - Seeds baseline active terms v1.0
--      - Provides partner terms acceptance RPC (fn_partner_accept_terms)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Partner Shop Leads Sequence & ID Generator
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_lead_id START WITH 1001 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.fn_generate_lead_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN 'LEAD' || nextval('public.seq_lead_id')::text;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_generate_lead_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_generate_lead_id() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2. Partner Shop Leads Table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partner_shop_leads (
  id text PRIMARY KEY DEFAULT public.fn_generate_lead_id(),
  partner_id text NOT NULL REFERENCES public.referral_partners(id) ON DELETE RESTRICT,
  shop_name text NOT NULL,
  phone text NOT NULL,
  email text,
  shop_address text,
  google_maps_link text,
  owner_name text,
  city text,
  state text DEFAULT 'Karnataka',
  pincode text,
  follow_up_status text NOT NULL DEFAULT 'new'
    CHECK (follow_up_status IN (
      'new',
      'contacted',
      'demo_scheduled',
      'demo_completed',
      'interested',
      'not_interested',
      'converted'
    )),
  next_follow_up_date date,
  admin_notes text,
  converted_client_id text REFERENCES public.clients(id) ON DELETE SET NULL,
  converted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_leads_partner_id ON public.partner_shop_leads(partner_id);
CREATE INDEX IF NOT EXISTS idx_leads_follow_up_status ON public.partner_shop_leads(follow_up_status);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON public.partner_shop_leads(phone);
CREATE INDEX IF NOT EXISTS idx_leads_converted_client ON public.partner_shop_leads(converted_client_id);

-- Enable Row Level Security
ALTER TABLE public.partner_shop_leads ENABLE ROW LEVEL SECURITY;

-- Policies for partner_shop_leads
DROP POLICY IF EXISTS "admin_all_partner_shop_leads" ON public.partner_shop_leads;
CREATE POLICY "admin_all_partner_shop_leads" ON public.partner_shop_leads
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "partner_select_own_leads" ON public.partner_shop_leads;
CREATE POLICY "partner_select_own_leads" ON public.partner_shop_leads
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

DROP POLICY IF EXISTS "partner_insert_own_leads" ON public.partner_shop_leads;
CREATE POLICY "partner_insert_own_leads" ON public.partner_shop_leads
FOR INSERT TO authenticated
WITH CHECK (
  partner_id = public.get_auth_partner_id()
  AND follow_up_status = 'new'
  AND converted_client_id IS NULL
  AND admin_notes IS NULL
);

GRANT SELECT, INSERT, UPDATE ON public.partner_shop_leads TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. Simplified Partner Lead Submission RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_partner_submit_lead(
  p_shop_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_shop_address text DEFAULT NULL,
  p_google_maps_link text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id text;
  v_lead_id text;
  v_clean_phone text;
  v_partner_name text;
  v_now timestamptz := NOW();
BEGIN
  -- 1. Identify caller strictly from auth.uid()
  v_partner_id := public.get_auth_partner_id();
  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Active Referral Partner account required.');
  END IF;

  SELECT name INTO v_partner_name
  FROM public.referral_partners
  WHERE id = v_partner_id AND status = 'active';

  IF v_partner_name IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Your partner account is suspended or inactive.');
  END IF;

  -- 2. Validate required fields
  IF NULLIF(TRIM(p_shop_name), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Shop name is required.');
  END IF;

  v_clean_phone := TRIM(p_phone);
  -- Check 10-digit mobile number
  IF v_clean_phone IS NULL OR length(v_clean_phone) < 10 THEN
    RETURN jsonb_build_object('success', false, 'message', 'A valid 10-digit mobile number is required.');
  END IF;

  -- 3. Duplicate checks
  IF EXISTS (
    SELECT 1 FROM public.partner_shop_leads
    WHERE phone = v_clean_phone
      AND follow_up_status NOT IN ('not_interested')
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'A referral lead with this mobile number is already registered.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.clients WHERE phone = v_clean_phone) THEN
    RETURN jsonb_build_object('success', false, 'message', 'A medical shop with this mobile number is already an active MediBill client.');
  END IF;

  -- 4. Generate sequential Lead ID
  v_lead_id := public.fn_generate_lead_id();

  -- 5. Insert Lead Record
  INSERT INTO public.partner_shop_leads (
    id,
    partner_id,
    shop_name,
    phone,
    email,
    shop_address,
    google_maps_link,
    follow_up_status,
    created_at,
    updated_at
  ) VALUES (
    v_lead_id,
    v_partner_id,
    TRIM(p_shop_name),
    v_clean_phone,
    NULLIF(TRIM(p_email), ''),
    NULLIF(TRIM(p_shop_address), ''),
    NULLIF(TRIM(p_google_maps_link), ''),
    'new',
    v_now,
    v_now
  );

  -- 6. Insert Main Admin Notification
  INSERT INTO public.portal_notifications (
    recipient_role,
    recipient_id,
    title,
    message,
    link,
    is_read,
    type,
    created_at
  ) VALUES (
    'admin',
    NULL,
    'New Referral Lead: ' || TRIM(p_shop_name),
    TRIM(p_shop_name) || ' (Phone: ' || v_clean_phone || ') was submitted by Partner ' || v_partner_id || ' (' || v_partner_name || ').',
    '/superadmin?tab=leads',
    false,
    'info',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'lead_id', v_lead_id,
    'shop_name', TRIM(p_shop_name),
    'partner_id', v_partner_id,
    'message', 'Referral lead submitted successfully! Our sales team will follow up.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_partner_submit_lead FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_partner_submit_lead TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. Main Admin Lead Conversion RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_admin_convert_lead(
  p_lead_id text,
  p_client_id text,
  p_admin_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lead public.partner_shop_leads%ROWTYPE;
  v_now timestamptz := NOW();
BEGIN
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Main Admin required.');
  END IF;

  SELECT * INTO v_lead FROM public.partner_shop_leads WHERE id = p_lead_id;
  IF v_lead.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Lead record not found.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = p_client_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Target client does not exist.');
  END IF;

  -- Ensure client partner_id is mapped to referring partner for commission attribution
  UPDATE public.clients
  SET partner_id = COALESCE(partner_id, v_lead.partner_id),
      updated_at = v_now
  WHERE id = p_client_id;

  -- Mark lead as converted
  UPDATE public.partner_shop_leads
  SET follow_up_status = 'converted',
      converted_client_id = p_client_id,
      converted_at = v_now,
      admin_notes = COALESCE(NULLIF(TRIM(p_admin_notes), ''), admin_notes),
      updated_at = v_now
  WHERE id = p_lead_id;

  -- Notify the referring partner
  INSERT INTO public.portal_notifications (
    recipient_role,
    recipient_id,
    title,
    message,
    link,
    is_read,
    type,
    created_at
  ) VALUES (
    'partner',
    v_lead.partner_id,
    'Lead Converted to Client!',
    'Your referral "' || v_lead.shop_name || '" confirmed purchase and is now active client ' || p_client_id || '!',
    '/partner?tab=shops',
    false,
    'success',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'client_id', p_client_id,
    'partner_id', v_lead.partner_id,
    'message', 'Lead converted and linked successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_admin_convert_lead FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_convert_lead TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. Dynamic Terms & Conditions: Policies, Audit Table & Acceptance RPC
-- ------------------------------------------------------------------------------

-- RLS Policies on referral_terms_versions
DROP POLICY IF EXISTS "admin_all_referral_terms_versions" ON public.referral_terms_versions;
CREATE POLICY "admin_all_referral_terms_versions" ON public.referral_terms_versions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "partner_select_referral_terms_versions" ON public.referral_terms_versions;
CREATE POLICY "partner_select_referral_terms_versions" ON public.referral_terms_versions
FOR SELECT TO authenticated
USING (auth.uid() IS NOT NULL);

GRANT SELECT, INSERT, UPDATE ON public.referral_terms_versions TO authenticated, service_role;

-- Terms Acceptance Audit Table
CREATE TABLE IF NOT EXISTS public.partner_terms_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id text NOT NULL REFERENCES public.referral_partners(id) ON DELETE CASCADE,
  version text NOT NULL REFERENCES public.referral_terms_versions(version) ON DELETE CASCADE,
  accepted_at timestamptz NOT NULL DEFAULT NOW(),
  ip_address text,
  user_agent text
);

ALTER TABLE public.partner_terms_acceptances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_partner_terms_acceptances" ON public.partner_terms_acceptances;
CREATE POLICY "admin_all_partner_terms_acceptances" ON public.partner_terms_acceptances
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "partner_select_partner_terms_acceptances" ON public.partner_terms_acceptances;
CREATE POLICY "partner_select_partner_terms_acceptances" ON public.partner_terms_acceptances
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

DROP POLICY IF EXISTS "partner_insert_partner_terms_acceptances" ON public.partner_terms_acceptances;
CREATE POLICY "partner_insert_partner_terms_acceptances" ON public.partner_terms_acceptances
FOR INSERT TO authenticated
WITH CHECK (partner_id = public.get_auth_partner_id());

GRANT SELECT, INSERT ON public.partner_terms_acceptances TO authenticated, service_role;

-- Seed Baseline Terms Version v1.0
INSERT INTO public.referral_terms_versions (
  version,
  title,
  content,
  bonus_amount,
  min_withdrawal,
  demo_days,
  is_current,
  published_at
) VALUES (
  'v1.0',
  'RSP MediBill Referral Partner Agreement & Standard Operating Guidelines',
  '1. PROGRAM OVERVIEW & ELIGIBILITY:
- This program is exclusively open to verified Referral Partners authorized by RSP Softwares.
- Partners must provide accurate bank and identity details for payout verification.

2. REFERRAL LEAD SUBMISSION:
- Partners submit prospective medical shop leads (Shop Name, Mobile Number, Location).
- Partners do NOT create software subscriptions or MediBill billing accounts.
- RSP Softwares sales team conducts demos, product orientation, and commercial closing.

3. COMMISSIONS & PAYOUTS:
- A fixed bonus of ₹1,000 is credited in "pending" status upon Client License Confirmation (Stage 7).
- Bonus releases to "available" balance following admin audit and payment reconciliation.
- Minimum withdrawal threshold is ₹1,000 to verified bank accounts.

4. ANTI-FRAUD & INTEGRITY:
- Submission of fictitious shop leads, non-consensual phone numbers, or self-referrals is strictly prohibited.
- Accounts violating program rules are subject to immediate suspension and forfeiture of unreleased bonuses.',
  1000.00,
  1000.00,
  5,
  true,
  NOW()
) ON CONFLICT (version) DO UPDATE SET is_current = true;

-- Partner Acceptance RPC
CREATE OR REPLACE FUNCTION public.fn_partner_accept_terms(
  p_version text,
  p_ip_address text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id text;
  v_now timestamptz := NOW();
BEGIN
  v_partner_id := public.get_auth_partner_id();
  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Active partner account required.');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.referral_terms_versions WHERE version = p_version) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Terms version does not exist.');
  END IF;

  -- 1. Insert into acceptance audit history
  INSERT INTO public.partner_terms_acceptances (
    partner_id, version, accepted_at, ip_address, user_agent
  ) VALUES (
    v_partner_id, p_version, v_now, p_ip_address, p_user_agent
  );

  -- 2. Update current accepted version on referral_partners
  UPDATE public.referral_partners
  SET terms_accepted_version = p_version,
      terms_accepted_at = v_now,
      updated_at = v_now
  WHERE id = v_partner_id;

  RETURN jsonb_build_object(
    'success', true,
    'partner_id', v_partner_id,
    'version', p_version,
    'accepted_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_partner_accept_terms FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_partner_accept_terms TO authenticated, service_role;

