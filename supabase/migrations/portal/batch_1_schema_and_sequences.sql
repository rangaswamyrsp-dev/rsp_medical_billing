-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION — BATCH 1: SCHEMA FOUNDATION & SEQUENCES
-- File: supabase/migrations/portal/batch_1_schema_and_sequences.sql
-- Execution Order: Batch 1 of 4 (Combines Files 001 & 002)
-- Purpose:
--   1. Ensures referral_partners has an auth_user_id column linked to Supabase auth.users(id).
--   2. Defines public.is_admin() and public.get_auth_partner_id() with fixed search_path.
--   3. Creates sequences for portal entities (seq_partner_id, seq_withdrawal_id, seq_commission_id, seq_client_id).
--   4. Synchronizes sequences monotonically using GREATEST(table_max, pg_sequences.last_value, base).
--   5. Implements role-restricted generator functions (fn_generate_partner_id, fn_generate_client_id, etc.).
--   6. Enforces robust whitespace-normalized partial unique indexes for phone and email.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Ensure referral_partners has auth_user_id column
-- ------------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_referral_partners_auth_user_id 
  ON public.referral_partners(auth_user_id);

-- ------------------------------------------------------------------------------
-- 2. Secure Identity Verification Functions (Fixed search_path)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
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

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_auth_partner_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id text;
BEGIN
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

REVOKE ALL ON FUNCTION public.get_auth_partner_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_auth_partner_id() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. Portal Sequences
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_partner_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_withdrawal_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_commission_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_client_id START WITH 1001 INCREMENT BY 1;

-- Concurrency-Safe Sequence Synchronization (Monotonic)
DO $$
DECLARE
  v_max_partner_table int;
  v_curr_partner_seq bigint;
  v_target_partner bigint;

  v_max_withdrawal_table int;
  v_curr_withdrawal_seq bigint;
  v_target_withdrawal bigint;

  v_max_commission_table int;
  v_curr_commission_seq bigint;
  v_target_commission bigint;

  v_max_client_table int;
  v_curr_client_seq bigint;
  v_target_client bigint;
BEGIN
  LOCK TABLE public.referral_partners IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.withdrawal_requests IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.referral_commissions IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.clients IN SHARE ROW EXCLUSIVE MODE;

  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000) INTO v_max_partner_table FROM public.referral_partners;
  SELECT last_value INTO v_curr_partner_seq FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'seq_partner_id';
  v_target_partner := GREATEST(v_max_partner_table, COALESCE(v_curr_partner_seq, 1000), 1003);
  PERFORM setval('public.seq_partner_id', v_target_partner, true);

  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000) INTO v_max_withdrawal_table FROM public.withdrawal_requests;
  SELECT last_value INTO v_curr_withdrawal_seq FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'seq_withdrawal_id';
  v_target_withdrawal := GREATEST(v_max_withdrawal_table, COALESCE(v_curr_withdrawal_seq, 1000), 1000);
  PERFORM setval('public.seq_withdrawal_id', v_target_withdrawal, true);

  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000) INTO v_max_commission_table FROM public.referral_commissions;
  SELECT last_value INTO v_curr_commission_seq FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'seq_commission_id';
  v_target_commission := GREATEST(v_max_commission_table, COALESCE(v_curr_commission_seq, 1000), 1000);
  PERFORM setval('public.seq_commission_id', v_target_commission, true);

  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000) INTO v_max_client_table FROM public.clients;
  SELECT last_value INTO v_curr_client_seq FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'seq_client_id';
  v_target_client := GREATEST(v_max_client_table, COALESCE(v_curr_client_seq, 1000), 1000);
  PERFORM setval('public.seq_client_id', v_target_client, true);
END $$;

-- ------------------------------------------------------------------------------
-- 4. Role-Restricted Generator Functions
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_generate_partner_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'Unauthorized: Only Main Admin can generate Partner IDs.';
  END IF;
  RETURN 'RP' || nextval('public.seq_partner_id')::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_generate_client_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.is_admin() OR public.get_auth_partner_id() IS NOT NULL OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'Unauthorized: Client IDs can only be generated by authenticated Main Admins or active Referral Partners.';
  END IF;
  RETURN 'CL' || nextval('public.seq_client_id')::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_generate_withdrawal_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN 'WD' || nextval('public.seq_withdrawal_id')::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_generate_commission_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN 'COMM' || nextval('public.seq_commission_id')::text;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Sequence & Generator Permissions
-- ------------------------------------------------------------------------------
REVOKE ALL ON SEQUENCE 
  public.seq_partner_id, 
  public.seq_withdrawal_id, 
  public.seq_commission_id, 
  public.seq_client_id 
FROM PUBLIC, anon, authenticated;

GRANT USAGE, SELECT ON SEQUENCE 
  public.seq_partner_id, 
  public.seq_withdrawal_id, 
  public.seq_commission_id, 
  public.seq_client_id 
TO service_role;

REVOKE ALL ON FUNCTION public.fn_generate_partner_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_client_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_withdrawal_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_commission_id() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_generate_partner_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_client_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_withdrawal_id() TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_commission_id() TO service_role;

-- ------------------------------------------------------------------------------
-- 6. Partial Unique Indexes with Whitespace Normalization
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_dup_phone_count int;
  v_dup_email_count int;
  r RECORD;
BEGIN
  SELECT COUNT(*) INTO v_dup_phone_count
  FROM (
    SELECT REGEXP_REPLACE(phone, '\s+', '', 'g') AS clean_phone
    FROM public.referral_partners 
    WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> ''
    GROUP BY REGEXP_REPLACE(phone, '\s+', '', 'g') HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_phone_count > 0 THEN
    RAISE WARNING 'Cannot add unique index on referral_partners.phone: % duplicate phone groups exist.', v_dup_phone_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_phone
      ON public.referral_partners (REGEXP_REPLACE(phone, '\s+', '', 'g'))
      WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> '';
  END IF;

  SELECT COUNT(*) INTO v_dup_email_count
  FROM (
    SELECT LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) AS clean_email
    FROM public.referral_partners 
    WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> ''
    GROUP BY LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_email_count > 0 THEN
    RAISE WARNING 'Cannot add case-insensitive unique index on referral_partners.email: % duplicate email groups exist.', v_dup_email_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_email_lower
      ON public.referral_partners (LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')))
      WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> '';
  END IF;
END $$;

