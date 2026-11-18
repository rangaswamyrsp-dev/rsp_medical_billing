-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/002_partner_id_sequences.sql
-- Execution Order: 2 of 7
-- Purpose:
--   1. Creates concurrency-safe sequences for portal entities:
--      - seq_partner_id (starts above all existing partner IDs, min 1004)
--      - seq_withdrawal_id (starts above all existing withdrawal IDs, min 1001)
--      - seq_commission_id (starts above all existing commission IDs, min 1001)
--      - seq_client_id (starts above all existing client IDs, min 1001)
--   2. Synchronizes sequence values safely on initial run AND reruns:
--      - Never moves a sequence backward.
--      - Uses GREATEST(existing table max, current sequence last_value, minimum threshold).
--      - Holds SHARE ROW EXCLUSIVE table locks during synchronization to serialize writers.
--   3. Defines role-restricted generator functions producing unhyphenated IDs:
--      - fn_generate_partner_id(): Restricted strictly to Main Admin.
--      - fn_generate_client_id(): Restricted to Main Admin and active Referral Partners.
--      - fn_generate_withdrawal_id(): Strictly restricted to trusted database functions / service_role.
--        EXECUTE is revoked from authenticated and anon. Called by File 004 via SECURITY DEFINER.
--      - fn_generate_commission_id(): Strictly restricted to trusted database functions / service_role.
--        EXECUTE is revoked from authenticated and anon. Called by File 005 via SECURITY DEFINER.
--   4. Least-Privilege Sequence Permissions:
--      - Revokes USAGE and SELECT from authenticated users on sequences directly.
--      - Only service_role and sequence owner retain direct sequence privileges.
--      - Prevents unauthorized users from burning sequence numbers.
--   5. Scoped strictly to the 4 portal sequences. Never touches existing MediBill billing sequences!
--   6. Robust Whitespace Normalization & Partial Unique Constraints:
--      - Uses REGEXP_REPLACE(val, '\s+', '', 'g') to normalize spaces, tabs, and newlines.
--      - Enforces case-insensitive email uniqueness via partial index on LOWER(REGEXP_REPLACE(...)).
--      - Enforces trimmed phone uniqueness on REGEXP_REPLACE(phone, '\s+', '', 'g').
--      - Handles NULL, empty, and whitespace-only values safely.
--      - Preserves existing partner data; does not mutate any stored rows.
--      - Reports diagnostic warnings if duplicates exist instead of crashing migration.
--   7. Fully idempotent and safe to re-run.
--
-- How Unauthorized Users are Prevented from Consuming IDs:
--   - For Partner & Client IDs: The generator functions check public.is_admin() and
--     public.get_auth_partner_id() before calling nextval(). If the caller lacks permission,
--     an exception is raised and nextval() is never evaluated.
--   - For Withdrawal & Commission IDs: EXECUTE privilege is completely revoked from 'authenticated'.
--     Direct RPC calls from PostgREST/client are rejected with 403 Forbidden. Only authorized
--     SECURITY DEFINER routines (File 004 & File 005) or service_role can invoke them.
--
-- Controlled Maintenance Notice:
--   Table locks (SHARE ROW EXCLUSIVE) serialize concurrent writes during synchronization.
--   Run this migration during a low-traffic or maintenance window.
-- ==============================================================================

-- 1. Create Portal Sequences (Idempotent)
CREATE SEQUENCE IF NOT EXISTS public.seq_partner_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_withdrawal_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_commission_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_client_id START WITH 1001 INCREMENT BY 1;

-- 2. Concurrency-Safe, Monotonic Sequence Synchronization
-- Guarantees sequences never move backward on reruns.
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
  -- Acquire table locks in SHARE ROW EXCLUSIVE MODE to prevent concurrent inserts during synchronization
  LOCK TABLE public.referral_partners IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.withdrawal_requests IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.referral_commissions IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.clients IN SHARE ROW EXCLUSIVE MODE;

  -- 2.1 Partner Sequence Synchronization
  -- Maximum numeric suffix from existing partner records
  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000)
  INTO v_max_partner_table
  FROM public.referral_partners;

  -- Current sequence last_value from PostgreSQL catalog view
  SELECT last_value INTO v_curr_partner_seq
  FROM pg_sequences
  WHERE schemaname = 'public' AND sequencename = 'seq_partner_id';

  -- Target is the GREATEST of table max, sequence current value, and base 1003 (Pavan is RP-1003 / RP1003)
  v_target_partner := GREATEST(v_max_partner_table, COALESCE(v_curr_partner_seq, 1000), 1003);
  PERFORM setval('public.seq_partner_id', v_target_partner, true);
  RAISE NOTICE 'seq_partner_id set to % (next nextval will return %)', v_target_partner, v_target_partner + 1;

  -- 2.2 Withdrawal Sequence Synchronization
  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000)
  INTO v_max_withdrawal_table
  FROM public.withdrawal_requests;

  SELECT last_value INTO v_curr_withdrawal_seq
  FROM pg_sequences
  WHERE schemaname = 'public' AND sequencename = 'seq_withdrawal_id';

  v_target_withdrawal := GREATEST(v_max_withdrawal_table, COALESCE(v_curr_withdrawal_seq, 1000), 1000);
  PERFORM setval('public.seq_withdrawal_id', v_target_withdrawal, true);
  RAISE NOTICE 'seq_withdrawal_id set to % (next nextval will return %)', v_target_withdrawal, v_target_withdrawal + 1;

  -- 2.3 Commission Sequence Synchronization
  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000)
  INTO v_max_commission_table
  FROM public.referral_commissions;

  SELECT last_value INTO v_curr_commission_seq
  FROM pg_sequences
  WHERE schemaname = 'public' AND sequencename = 'seq_commission_id';

  v_target_commission := GREATEST(v_max_commission_table, COALESCE(v_curr_commission_seq, 1000), 1000);
  PERFORM setval('public.seq_commission_id', v_target_commission, true);
  RAISE NOTICE 'seq_commission_id set to % (next nextval will return %)', v_target_commission, v_target_commission + 1;

  -- 2.4 Client Sequence Synchronization
  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000)
  INTO v_max_client_table
  FROM public.clients;

  SELECT last_value INTO v_curr_client_seq
  FROM pg_sequences
  WHERE schemaname = 'public' AND sequencename = 'seq_client_id';

  v_target_client := GREATEST(v_max_client_table, COALESCE(v_curr_client_seq, 1000), 1000);
  PERFORM setval('public.seq_client_id', v_target_client, true);
  RAISE NOTICE 'seq_client_id set to % (next nextval will return %)', v_target_client, v_target_client + 1;
END $$;

-- 3. Role-Restricted Generator Functions (Fixed search_path)

-- 3.1 Partner ID Generator: Main Admin Only
CREATE OR REPLACE FUNCTION public.fn_generate_partner_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Authorization check executes before nextval to prevent sequence burning
  IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'Unauthorized: Only Main Admin can generate Partner IDs.';
  END IF;

  RETURN 'RP' || nextval('public.seq_partner_id')::text;
END;
$$;

COMMENT ON FUNCTION public.fn_generate_partner_id() IS 
  'Generates unique sequential Partner ID (e.g. RP1004). Restricted to Main Admin.';

-- 3.2 Client ID Generator: Authorized Client Creation Workflows Only
CREATE OR REPLACE FUNCTION public.fn_generate_client_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Authorization check executes before nextval to prevent sequence burning
  IF NOT (public.is_admin() OR public.get_auth_partner_id() IS NOT NULL OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'Unauthorized: Client IDs can only be generated by authenticated Main Admins or active Referral Partners.';
  END IF;

  RETURN 'CL' || nextval('public.seq_client_id')::text;
END;
$$;

COMMENT ON FUNCTION public.fn_generate_client_id() IS 
  'Generates unique sequential Client ID (e.g. CL1001). Restricted to Main Admin and active Referral Partners.';

-- 3.3 Withdrawal ID Generator: Trusted Payout Workflow Only
-- EXECUTE is NOT granted to authenticated users. Called internally by File 004 SECURITY DEFINER workflow.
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

COMMENT ON FUNCTION public.fn_generate_withdrawal_id() IS 
  'Generates unique sequential Withdrawal ID (e.g. WD1001). Restricted to trusted payout functions and service_role.';

-- 3.4 Commission ID Generator: Trusted Commission Workflow Only
-- EXECUTE is NOT granted to authenticated users. Called internally by File 005 SECURITY DEFINER workflow.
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

COMMENT ON FUNCTION public.fn_generate_commission_id() IS 
  'Generates unique sequential Commission ID (e.g. COMM1001). Restricted to trusted commission functions and service_role.';

-- 4. Least-Privilege Permissions Configuration

-- 4.1 Sequence Permissions:
-- Direct access revoked from PUBLIC, anon, and authenticated.
-- Sequences are accessed strictly through the controlled functions above.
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

-- 4.2 Generator Function Permissions:
-- Revoke all by default
REVOKE ALL ON FUNCTION public.fn_generate_partner_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_client_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_withdrawal_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_commission_id() FROM PUBLIC, anon, authenticated;

-- Grant Partner & Client ID generation to authenticated (guarded internally by role checks)
GRANT EXECUTE ON FUNCTION public.fn_generate_partner_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_client_id() TO authenticated, service_role;

-- Withdrawal & Commission ID generation: ONLY service_role
-- Authenticated users CANNOT call these directly. Trusted SECURITY DEFINER routines (File 004 & 005)
-- inherit owner privileges and execute them safely.
GRANT EXECUTE ON FUNCTION public.fn_generate_withdrawal_id() TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_commission_id() TO service_role;

-- 5. Robust Whitespace Normalization & Partial Unique Indexes
-- Normalizes spaces, tabs, and newlines via REGEXP_REPLACE(val, '\s+', '', 'g').
-- Preserves existing partner data without mutations.
DO $$
DECLARE
  v_dup_phone_count int;
  v_dup_email_count int;
  r RECORD;
BEGIN
  -- 5.1 Check duplicate phone numbers (ignoring NULL, empty, and whitespace-only values)
  SELECT COUNT(*) INTO v_dup_phone_count
  FROM (
    SELECT REGEXP_REPLACE(phone, '\s+', '', 'g') AS clean_phone
    FROM public.referral_partners 
    WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> ''
    GROUP BY REGEXP_REPLACE(phone, '\s+', '', 'g') HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_phone_count > 0 THEN
    RAISE WARNING 'Cannot add unique index on referral_partners.phone: % duplicate phone groups exist.', v_dup_phone_count;
    FOR r IN (
      SELECT REGEXP_REPLACE(phone, '\s+', '', 'g') AS val, COUNT(*) AS cnt
      FROM public.referral_partners
      WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> ''
      GROUP BY REGEXP_REPLACE(phone, '\s+', '', 'g') HAVING COUNT(*) > 1
    ) LOOP
      RAISE WARNING '  -> Duplicate phone: "%" (% occurrences)', r.val, r.cnt;
    END LOOP;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_phone
      ON public.referral_partners (REGEXP_REPLACE(phone, '\s+', '', 'g'))
      WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> '';
    RAISE NOTICE 'Normalized partial unique index uq_referral_partners_clean_phone ensured.';
  END IF;

  -- 5.2 Check duplicate emails (case-insensitive, ignoring NULL, empty, and whitespace-only values)
  SELECT COUNT(*) INTO v_dup_email_count
  FROM (
    SELECT LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) AS clean_email
    FROM public.referral_partners 
    WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> ''
    GROUP BY LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_email_count > 0 THEN
    RAISE WARNING 'Cannot add case-insensitive unique index on referral_partners.email: % duplicate email groups exist.', v_dup_email_count;
    FOR r IN (
      SELECT LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) AS val, COUNT(*) AS cnt
      FROM public.referral_partners
      WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> ''
      GROUP BY LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')) HAVING COUNT(*) > 1
    ) LOOP
      RAISE WARNING '  -> Duplicate email (case-insensitive): "%" (% occurrences)', r.val, r.cnt;
    END LOOP;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_email_lower
      ON public.referral_partners (LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')))
      WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> '';
    RAISE NOTICE 'Case-insensitive normalized partial unique index uq_referral_partners_clean_email_lower ensured.';
  END IF;
END $$;
