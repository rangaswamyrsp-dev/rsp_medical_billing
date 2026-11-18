-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION — BATCH 4: ROW LEVEL SECURITY & LEAST PRIVILEGE GRANTS
-- File: supabase/migrations/portal/batch_4_rls_and_permissions.sql
-- Execution Order: Batch 4 of 4 (Combines Files 006 & 007)
-- Purpose:
--   1. Enables Row Level Security on all 13 portal tables.
--   2. Dynamically purges all existing/conflicting policies across the 13 portal tables.
--      Guaranteed non-interference: does not touch tenants, storage_rules, or any billing tables.
--   3. Granular RLS policies:
--      - Main Admin: Full access via public.is_admin().
--      - Notifications: Admin notifications readable ONLY by public.is_admin() (no OR recipient_role = 'admin').
--      - Referral Partner: Strict row isolation via public.get_auth_partner_id().
--      - Anonymous: Zero access to private portal records.
--   4. Defensive column protection triggers:
--      - referral_partners: freezes auth_user_id, status, commission settings.
--      - partner_bank_details: forces is_verified = false on partner submission.
--      - clients: freezes installation stage and account status on partner updates.
--   5. Least-Privilege Table Grants:
--      - Revokes all permissions from anon and PUBLIC across all portal tables.
--      - Grants only minimum required operations to authenticated users.
--      - RPC-managed tables (commissions, withdrawals) grant SELECT only; writes via RPC.
--      - Preserves completely public.tenants, public.storage_rules, and all MediBill billing tables.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Enable RLS and Dynamically Purge Existing Policies on the 13 Portal Tables
-- ------------------------------------------------------------------------------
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

-- (1) portal_admin_users
CREATE POLICY "admin_all_portal_admin_users" ON public.portal_admin_users
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- (2) referral_settings
CREATE POLICY "admin_all_referral_settings" ON public.referral_settings
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_settings" ON public.referral_settings
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (3) subscription_plans
CREATE POLICY "admin_all_subscription_plans" ON public.subscription_plans
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_subscription_plans" ON public.subscription_plans
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (4) working_locations
CREATE POLICY "admin_all_working_locations" ON public.working_locations
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_working_locations" ON public.working_locations
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (5) referral_terms_versions
CREATE POLICY "admin_all_referral_terms_versions" ON public.referral_terms_versions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_terms_versions" ON public.referral_terms_versions
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- (6) referral_partners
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

-- (7) partner_bank_details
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

-- (8) clients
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

-- (9) client_installation_logs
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

-- (10) referral_commissions
CREATE POLICY "admin_all_referral_commissions" ON public.referral_commissions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_commissions" ON public.referral_commissions
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

-- (11) withdrawal_requests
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

-- (13) portal_audit_logs
CREATE POLICY "admin_select_portal_audit_logs" ON public.portal_audit_logs
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "admin_insert_portal_audit_logs" ON public.portal_audit_logs
FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 3. Column-Level Defensive Triggers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_guard_partner_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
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

CREATE OR REPLACE FUNCTION public.fn_guard_bank_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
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

CREATE OR REPLACE FUNCTION public.fn_guard_client_stages()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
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

-- ------------------------------------------------------------------------------
-- 4. Minimum Required Table Grants
-- ------------------------------------------------------------------------------
DO $$
DECLARE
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
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, PUBLIC;', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', tbl);
  END LOOP;
END $$;

GRANT SELECT, UPDATE ON public.referral_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.working_locations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.referral_terms_versions TO authenticated;
GRANT SELECT ON public.portal_admin_users TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.referral_partners TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.partner_bank_details TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clients TO authenticated;
GRANT SELECT, INSERT ON public.client_installation_logs TO authenticated;
GRANT SELECT, INSERT ON public.portal_audit_logs TO authenticated;
GRANT SELECT ON public.referral_commissions TO authenticated;
GRANT SELECT ON public.withdrawal_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.portal_notifications TO authenticated;

-- Sequences: Grant usage ONLY on the 4 portal sequences
REVOKE ALL ON SEQUENCE 
  public.seq_partner_id, 
  public.seq_withdrawal_id, 
  public.seq_commission_id, 
  public.seq_client_id 
FROM anon, PUBLIC;

GRANT USAGE, SELECT ON SEQUENCE 
  public.seq_partner_id, 
  public.seq_withdrawal_id, 
  public.seq_commission_id, 
  public.seq_client_id 
TO authenticated, service_role;
