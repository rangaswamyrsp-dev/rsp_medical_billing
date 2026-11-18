-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/006_portal_rls_policies.sql
-- Execution Order: 6 of 7
-- Purpose:
--   1. Enables Row Level Security (RLS) on all 13 portal tables.
--   2. Safely removes legacy permissive policies (allow_all_%, anon_%).
--   3. Establishes granular, least-privilege policies:
--      - Main Admin: Full access across all tables via public.is_admin().
--      - Referral Partner: Strict row-level isolation via public.get_auth_partner_id().
--      - Anonymous: ZERO access to private portal records.
--   4. Adds defensive triggers protecting sensitive fields from tampering:
--      - referral_partners: auth_user_id, status, commission_plan, custom_bonus_amount
--      - partner_bank_details: is_verified (only admin can verify)
--      - clients: installation stages, account status (partner cannot self-advance)
--      - portal_audit_logs: blocks partner-side arbitrary audit injections
--
-- Affected Tables (13 Portal Tables):
--   referral_settings, referral_partners, partner_bank_details, subscription_plans,
--   clients, client_installation_logs, referral_commissions, withdrawal_requests,
--   working_locations, referral_terms_versions, portal_notifications, portal_audit_logs,
--   portal_admin_users
-- ==============================================================================

-- 1. Enable RLS and Dynamically Purge Existing Policies on the 13 Portal Tables
DO $$
DECLARE
  pol RECORD;
  tbl text;
  tables text[] := ARRAY[
    'referral_settings',
    'referral_partners',
    'partner_bank_details',
    'subscription_plans',
    'clients',
    'client_installation_logs',
    'referral_commissions',
    'withdrawal_requests',
    'working_locations',
    'referral_terms_versions',
    'portal_notifications',
    'portal_audit_logs',
    'portal_admin_users'
  ];
BEGIN
  -- 1. Enable RLS on all 13 portal tables
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;

  -- 2. Dynamically purge all existing policies on the 13 portal tables
  -- Strictly restricted to schema 'public' and the 13 portal tables.
  -- Guaranteed to NOT touch 'tenants', 'storage_rules', or any MediBill billing table.
  FOR pol IN 
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public' 
      AND tablename = ANY(tables)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
    RAISE NOTICE 'Dropped existing policy % on table %', pol.policyname, pol.tablename;
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 2. Granular Table Policies
-- ------------------------------------------------------------------------------

-- (1) portal_admin_users (Strictly Main Admin only)
CREATE POLICY "admin_all_portal_admin_users" ON public.portal_admin_users
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- (2) referral_settings (Admin full; Partner read-only)
CREATE POLICY "admin_all_referral_settings" ON public.referral_settings
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_settings" ON public.referral_settings
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (3) subscription_plans (Admin full; Partner read-only)
CREATE POLICY "admin_all_subscription_plans" ON public.subscription_plans
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_subscription_plans" ON public.subscription_plans
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (4) working_locations (Admin full; Partner read-only)
CREATE POLICY "admin_all_working_locations" ON public.working_locations
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_working_locations" ON public.working_locations
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (5) referral_terms_versions (Admin full; Partner read-only)
CREATE POLICY "admin_all_referral_terms_versions" ON public.referral_terms_versions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_terms_versions" ON public.referral_terms_versions
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (6) referral_partners (Admin full; Partner can only view & update their own record)
CREATE POLICY "admin_all_referral_partners" ON public.referral_partners
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_partners" ON public.referral_partners
FOR SELECT TO authenticated
USING (id = public.get_auth_partner_id());

CREATE POLICY "partner_update_referral_partners" ON public.referral_partners
FOR UPDATE TO authenticated
USING (id = public.get_auth_partner_id())
WITH CHECK (id = public.get_auth_partner_id());

-- (7) partner_bank_details (Admin full; Partner owns their record)
CREATE POLICY "admin_all_partner_bank_details" ON public.partner_bank_details
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_partner_bank_details" ON public.partner_bank_details
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_insert_partner_bank_details" ON public.partner_bank_details
FOR INSERT TO authenticated
WITH CHECK (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_update_partner_bank_details" ON public.partner_bank_details
FOR UPDATE TO authenticated
USING (partner_id = public.get_auth_partner_id())
WITH CHECK (partner_id = public.get_auth_partner_id());

-- (8) clients (Admin full; Partner manages referrals)
CREATE POLICY "admin_all_clients" ON public.clients
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_clients" ON public.clients
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_insert_clients" ON public.clients
FOR INSERT TO authenticated
WITH CHECK (
  partner_id = public.get_auth_partner_id() AND
  account_status = 'demo' AND
  installation_status = 'new_registration'
);

CREATE POLICY "partner_update_clients" ON public.clients
FOR UPDATE TO authenticated
USING (partner_id = public.get_auth_partner_id())
WITH CHECK (partner_id = public.get_auth_partner_id());

-- (9) client_installation_logs (Admin full; Partner read-only for own clients)
CREATE POLICY "admin_all_client_installation_logs" ON public.client_installation_logs
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_client_installation_logs" ON public.client_installation_logs
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = client_installation_logs.client_id
      AND c.partner_id = public.get_auth_partner_id()
  )
);

-- (10) referral_commissions (Admin full; Partner read-only for own commissions)
CREATE POLICY "admin_all_referral_commissions" ON public.referral_commissions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_commissions" ON public.referral_commissions
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

-- (11) withdrawal_requests (Admin full; Partner read-only; insert via fn_partner_request_withdrawal)
CREATE POLICY "admin_all_withdrawal_requests" ON public.withdrawal_requests
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_withdrawal_requests" ON public.withdrawal_requests
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

-- (12) portal_notifications (Admin: strictly public.is_admin(); Partner: strictly own notifications)
CREATE POLICY "admin_all_portal_notifications" ON public.portal_notifications
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_portal_notifications" ON public.portal_notifications
FOR SELECT TO authenticated
USING (
  recipient_role = 'partner' AND 
  (recipient_id = public.get_auth_partner_id() OR recipient_id IS NULL)
);

CREATE POLICY "partner_update_portal_notifications" ON public.portal_notifications
FOR UPDATE TO authenticated
USING (
  recipient_role = 'partner' AND 
  recipient_id = public.get_auth_partner_id()
)
WITH CHECK (
  recipient_role = 'partner' AND 
  recipient_id = public.get_auth_partner_id()
);

-- (13) portal_audit_logs (Admin read-only; insertions strictly via admin or service functions)
CREATE POLICY "admin_select_portal_audit_logs" ON public.portal_audit_logs
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "admin_insert_portal_audit_logs" ON public.portal_audit_logs
FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 3. Column-Level Defensive Triggers
-- ------------------------------------------------------------------------------

-- Protect sensitive partner fields from partner-side alteration
CREATE OR REPLACE FUNCTION public.fn_guard_partner_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    -- Partners cannot change their ID, auth link, status, or commission settings
    NEW.id := OLD.id;
    NEW.auth_user_id := OLD.auth_user_id;
    NEW.status := OLD.status;
    NEW.commission_plan := OLD.commission_plan;
    NEW.custom_bonus_amount := OLD.custom_bonus_amount;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_partner_fields ON public.referral_partners;
CREATE TRIGGER trg_guard_partner_fields
BEFORE UPDATE ON public.referral_partners
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_partner_fields();

-- Protect bank account verification
CREATE OR REPLACE FUNCTION public.fn_guard_bank_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    -- Any partner-submitted change resets verification to false
    NEW.is_verified := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_bank_verification ON public.partner_bank_details;
CREATE TRIGGER trg_guard_bank_verification
BEFORE INSERT OR UPDATE ON public.partner_bank_details
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_bank_verification();

-- Protect client stages and account status
CREATE OR REPLACE FUNCTION public.fn_guard_client_stages()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    -- Partners cannot advance installation stage or modify account status
    NEW.installation_status := OLD.installation_status;
    NEW.installation_stage_idx := OLD.installation_stage_idx;
    NEW.account_status := OLD.account_status;
    NEW.partner_id := OLD.partner_id;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_client_stages ON public.clients;
CREATE TRIGGER trg_guard_client_stages
BEFORE UPDATE ON public.clients
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_client_stages();

