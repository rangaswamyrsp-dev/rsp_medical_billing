-- ==============================================================================
-- RSP MEDIBILL STAGED MIGRATION 4 OF 5
-- File: supabase/migrations/portal/019_portal_missing_rls_and_guards.sql
-- Depends On: 016_revoke_unsafe_grants.sql
-- Purpose:
--   1. Adds missing RLS policies on the 5 portal tables that currently have
--      `rls_enabled = true` and `policies = NONE` in production:
--        - public.partner_bank_details
--        - public.referral_commissions
--        - public.withdrawal_requests
--        - public.referral_settings
--        - public.portal_audit_logs
--   2. Adds missing `partner_update_portal_notifications` policy on
--      `public.portal_notifications` so partners can mark their own notices read.
--   3. Restores least-privilege `authenticated` grants on RPC-managed and
--      append-only portal tables.
--   4. Installs defensive column-guard triggers observed missing in production
--      (`trg_guard_partner_fields`, `trg_guard_bank_verification`,
--       `trg_guard_client_stages`).
-- ==============================================================================

-- 1. partner_bank_details
ALTER TABLE public.partner_bank_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_partner_bank_details" ON public.partner_bank_details;
DROP POLICY IF EXISTS "partner_select_partner_bank_details" ON public.partner_bank_details;
DROP POLICY IF EXISTS "partner_insert_partner_bank_details" ON public.partner_bank_details;
DROP POLICY IF EXISTS "partner_update_partner_bank_details" ON public.partner_bank_details;

CREATE POLICY "admin_all_partner_bank_details"
ON public.partner_bank_details
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_partner_bank_details"
ON public.partner_bank_details
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_insert_partner_bank_details"
ON public.partner_bank_details
FOR INSERT TO authenticated
WITH CHECK (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_update_partner_bank_details"
ON public.partner_bank_details
FOR UPDATE TO authenticated
USING (partner_id = public.get_auth_partner_id())
WITH CHECK (partner_id = public.get_auth_partner_id());

-- 2. referral_commissions (Admin ALL; Partner SELECT own; writes via RPC/Admin)
ALTER TABLE public.referral_commissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_referral_commissions" ON public.referral_commissions;
DROP POLICY IF EXISTS "partner_select_referral_commissions" ON public.referral_commissions;

CREATE POLICY "admin_all_referral_commissions"
ON public.referral_commissions
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_commissions"
ON public.referral_commissions
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

-- 3. withdrawal_requests (Admin ALL; Partner SELECT own; writes via RPC)
ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_withdrawal_requests" ON public.withdrawal_requests;
DROP POLICY IF EXISTS "partner_select_withdrawal_requests" ON public.withdrawal_requests;

CREATE POLICY "admin_all_withdrawal_requests"
ON public.withdrawal_requests
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_withdrawal_requests"
ON public.withdrawal_requests
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

-- 4. referral_settings (Admin ALL; Partner read-only)
ALTER TABLE public.referral_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_referral_settings" ON public.referral_settings;
DROP POLICY IF EXISTS "partner_select_referral_settings" ON public.referral_settings;

CREATE POLICY "admin_all_referral_settings"
ON public.referral_settings
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_settings"
ON public.referral_settings
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- 5. portal_audit_logs (Admin SELECT & INSERT only; append-only)
ALTER TABLE public.portal_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_select_portal_audit_logs" ON public.portal_audit_logs;
DROP POLICY IF EXISTS "admin_insert_portal_audit_logs" ON public.portal_audit_logs;

CREATE POLICY "admin_select_portal_audit_logs"
ON public.portal_audit_logs
FOR SELECT TO authenticated
USING (public.is_admin());

CREATE POLICY "admin_insert_portal_audit_logs"
ON public.portal_audit_logs
FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

-- 6. portal_notifications (Partner mark-as-read support)
DROP POLICY IF EXISTS "partner_update_portal_notifications" ON public.portal_notifications;
CREATE POLICY "partner_update_portal_notifications"
ON public.portal_notifications
FOR UPDATE TO authenticated
USING (
  recipient_role = 'partner' AND
  recipient_id = public.get_auth_partner_id()
)
WITH CHECK (
  recipient_role = 'partner' AND
  recipient_id = public.get_auth_partner_id()
);

-- 7. Least-privilege grants for authenticated on these portal tables
REVOKE DELETE ON public.partner_bank_details FROM authenticated;
REVOKE UPDATE, DELETE ON public.portal_audit_logs FROM authenticated;
REVOKE DELETE ON public.portal_notifications FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.portal_admin_users FROM authenticated;

-- 8. Defensive Column-Level Triggers (prevents partner tampering on allowed UPDATEs)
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

-- ==============================================================================
-- VERIFICATION QUERIES:
--   SELECT tablename, policyname, roles, cmd
--   FROM pg_policies
--   WHERE schemaname = 'public'
--     AND tablename IN (
--       'partner_bank_details','referral_commissions','withdrawal_requests',
--       'referral_settings','portal_audit_logs','portal_notifications'
--     )
--   ORDER BY tablename, policyname;
--
--   SELECT event_object_table, trigger_name
--   FROM information_schema.triggers
--   WHERE trigger_schema = 'public'
--     AND trigger_name LIKE 'trg_guard_%'
--   ORDER BY event_object_table;
--
-- ROLLBACK GUIDANCE:
--   DROP TRIGGER IF EXISTS trg_guard_partner_fields ON public.referral_partners;
--   DROP TRIGGER IF EXISTS trg_guard_bank_verification ON public.partner_bank_details;
--   DROP TRIGGER IF EXISTS trg_guard_client_stages ON public.clients;
--   -- Drop individual policies by name if rollback is required.
-- ==============================================================================

