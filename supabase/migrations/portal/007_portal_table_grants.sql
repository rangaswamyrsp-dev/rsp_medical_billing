-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/007_portal_table_grants.sql
-- Execution Order: 7 of 7
-- Purpose:
--   1. Implements strict least-privilege table grants across the 13 portal tables.
--   2. Revokes all permissions from anon and PUBLIC on all portal tables.
--   3. Grants only the minimum necessary operations to authenticated users:
--      - Append-only tables (client_installation_logs, portal_audit_logs): NO UPDATE or DELETE grants.
--      - RPC-managed tables (referral_commissions, withdrawal_requests): Only SELECT granted to authenticated users;
--        writes are executed exclusively through SECURITY DEFINER RPC functions.
--      - Identity table (portal_admin_users): Only SELECT granted; no client writes.
--      - Partner profile & banking: SELECT, INSERT, UPDATE; NO DELETE.
--   4. Grants USAGE and SELECT exclusively to the 4 portal sequences.
--      Never touches existing MediBill billing sequences or tenant tables!
--
-- Affected Tables:
--   - 13 Portal Tables: referral_settings, referral_partners, partner_bank_details,
--     subscription_plans, clients, client_installation_logs, referral_commissions,
--     withdrawal_requests, working_locations, referral_terms_versions,
--     portal_notifications, portal_audit_logs, portal_admin_users
--
-- Safety Guarantees:
--   - public.tenants, public.storage_rules, and all medical billing tables are untouched.
--   - Existing billing sequences are completely untouched.
-- ==============================================================================

-- 1. Revoke all permissions from anon and PUBLIC across all 13 portal tables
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
  END LOOP;
END $$;

-- 2. Minimum Required Grants to 'authenticated' (constrained by RLS policies)

-- Lookups & Settings
GRANT SELECT, UPDATE ON public.referral_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.working_locations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.referral_terms_versions TO authenticated;

-- Identity & Administration (Read-only for authenticated session verification)
GRANT SELECT ON public.portal_admin_users TO authenticated;

-- Partners & Banking (No DELETE)
GRANT SELECT, INSERT, UPDATE ON public.referral_partners TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.partner_bank_details TO authenticated;

-- Clients (No DELETE)
GRANT SELECT, INSERT, UPDATE ON public.clients TO authenticated;

-- Append-Only Logs (No UPDATE, No DELETE)
GRANT SELECT, INSERT ON public.client_installation_logs TO authenticated;
GRANT SELECT, INSERT ON public.portal_audit_logs TO authenticated;

-- RPC-Protected Financial Tables
-- Direct writes are blocked; all inserts & updates run through SECURITY DEFINER RPC functions:
-- (fn_partner_request_withdrawal, fn_admin_process_withdrawal, fn_trigger_stage7_commission, fn_release_commission_to_available)
GRANT SELECT ON public.referral_commissions TO authenticated;
GRANT SELECT ON public.withdrawal_requests TO authenticated;

-- Notifications (No DELETE)
GRANT SELECT, INSERT, UPDATE ON public.portal_notifications TO authenticated;

-- 3. Service Role full maintenance grants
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
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', tbl);
  END LOOP;
END $$;

-- 4. Target ONLY the 4 Portal Sequences (Never touch existing billing sequences)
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

