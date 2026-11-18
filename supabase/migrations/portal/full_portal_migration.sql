-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION — FULL CONSOLIDATED PRODUCTION RUNNER
-- File: supabase/migrations/portal/full_portal_migration.sql
-- Purpose:
--   Executes Batches 1, 2, 3, and 4 in strict chronological order within a safe transaction.
--   Enforces schema foundation, monotonic sequences, Pavan data migration (RP1003),
--   concurrency-safe withdrawal & commission RPCs, RLS policies, and least-privilege grants.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- BATCH 1: SCHEMA FOUNDATION & SEQUENCES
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
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_referral_partners_auth_user_id 
  ON public.referral_partners(auth_user_id);

-- 2. Secure Identity Verification Functions (Fixed search_path)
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

-- 3. Portal Sequences
CREATE SEQUENCE IF NOT EXISTS public.seq_partner_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_withdrawal_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_commission_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_client_id START WITH 1001 INCREMENT BY 1;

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

-- Generator Functions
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

-- Unique partial indexes
DO $$
DECLARE
  v_dup_phone_count int;
  v_dup_email_count int;
BEGIN
  SELECT COUNT(*) INTO v_dup_phone_count
  FROM (
    SELECT REGEXP_REPLACE(phone, '\s+', '', 'g') AS clean_phone
    FROM public.referral_partners 
    WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> ''
    GROUP BY REGEXP_REPLACE(phone, '\s+', '', 'g') HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_phone_count = 0 THEN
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

  IF v_dup_email_count = 0 THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_email_lower
      ON public.referral_partners (LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')))
      WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> '';
  END IF;
END $$;

-- ==============================================================================
-- BATCH 2: DATA PRESERVATION & PAVAN MIGRATION
-- ==============================================================================
DO $$
DECLARE
  v_old_exists boolean;
  v_new_exists boolean;
  v_pavan_record public.referral_partners%ROWTYPE;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.referral_partners WHERE id = 'RP-1003') INTO v_old_exists;
  SELECT EXISTS (SELECT 1 FROM public.referral_partners WHERE id = 'RP1003') INTO v_new_exists;

  -- Case A: Neither exists
  IF NOT v_old_exists AND NOT v_new_exists THEN
    RAISE NOTICE 'Neither RP-1003 nor RP1003 found in referral_partners. No action required.';
    RETURN;
  END IF;

  -- Case B: RP1003 already exists (whether RP-1003 exists or not)
  IF v_new_exists THEN
    -- Ensure RP1003 status is suspended
    UPDATE public.referral_partners 
    SET status = 'suspended', updated_at = NOW() 
    WHERE id = 'RP1003';

    -- If legacy RP-1003 still exists, re-point any remaining references and remove legacy row
    IF v_old_exists THEN
      UPDATE public.clients SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      
      IF NOT EXISTS (SELECT 1 FROM public.partner_bank_details WHERE partner_id = 'RP1003') THEN
        UPDATE public.partner_bank_details SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      ELSE
        DELETE FROM public.partner_bank_details WHERE partner_id = 'RP-1003';
      END IF;

      UPDATE public.referral_commissions SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.withdrawal_requests SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.portal_notifications SET recipient_id = 'RP1003' WHERE recipient_id = 'RP-1003';
      UPDATE public.portal_audit_logs SET entity_id = 'RP1003' WHERE entity_id = 'RP-1003' AND entity_type = 'partner';

      -- Remove legacy row to prevent phone/email/auth_user_id duplicate violations
      DELETE FROM public.referral_partners WHERE id = 'RP-1003';
      RAISE NOTICE 'Merged legacy RP-1003 into existing RP1003 without duplicating phone or email.';
    ELSE
      RAISE NOTICE 'RP1003 already exists and is active target. Kept suspended.';
    END IF;
    RETURN;
  END IF;

  -- Case C: RP-1003 exists and RP1003 does NOT exist
  IF v_old_exists AND NOT v_new_exists THEN
    SELECT * INTO v_pavan_record FROM public.referral_partners WHERE id = 'RP-1003';

    -- Try direct primary key update first (cleanest if ON UPDATE CASCADE is present)
    BEGIN
      UPDATE public.referral_partners 
      SET id = 'RP1003', status = 'suspended', updated_at = NOW() 
      WHERE id = 'RP-1003';
      RAISE NOTICE 'Successfully updated primary key RP-1003 to RP1003 directly.';
    EXCEPTION WHEN foreign_key_violation THEN
      -- If foreign keys are restrictive without cascade:
      -- 1. Temporarily clear unique fields on old row to avoid duplicate collision
      UPDATE public.referral_partners
      SET phone = phone || '_migrating_' || gen_random_uuid()::text,
          email = email || '.migrating.' || gen_random_uuid()::text,
          auth_user_id = NULL
      WHERE id = 'RP-1003';

      -- 2. Insert target RP1003 with Pavan's genuine phone, email, and suspended status
      INSERT INTO public.referral_partners (
        id, name, email, phone, auth_user_id, password_hash, avatar_url,
        status, working_locations, commission_plan, custom_bonus_amount,
        terms_accepted_version, terms_accepted_at, created_at, updated_at
      ) VALUES (
        'RP1003', v_pavan_record.name, v_pavan_record.email, v_pavan_record.phone,
        v_pavan_record.auth_user_id, v_pavan_record.password_hash, v_pavan_record.avatar_url,
        'suspended', COALESCE(v_pavan_record.working_locations, '["Bengaluru", "Hindupur"]'::jsonb),
        COALESCE(v_pavan_record.commission_plan, 'standard'), v_pavan_record.custom_bonus_amount,
        v_pavan_record.terms_accepted_version, v_pavan_record.terms_accepted_at,
        v_pavan_record.created_at, NOW()
      );

      -- 3. Re-point all child tables to RP1003
      UPDATE public.clients SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.partner_bank_details SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.referral_commissions SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.withdrawal_requests SET partner_id = 'RP1003' WHERE partner_id = 'RP-1003';
      UPDATE public.portal_notifications SET recipient_id = 'RP1003' WHERE recipient_id = 'RP-1003';
      UPDATE public.portal_audit_logs SET entity_id = 'RP1003' WHERE entity_id = 'RP-1003' AND entity_type = 'partner';

      -- 4. Delete the temporary old row so zero duplicate phone/email/auth_user_id exists
      DELETE FROM public.referral_partners WHERE id = 'RP-1003';
      RAISE NOTICE 'Successfully migrated RP-1003 to RP1003 and cleaned up legacy row.';
    END;
  END IF;
END $$;

-- ==============================================================================
-- BATCH 3: WITHDRAWAL & COMMISSION RPCS
-- ==============================================================================

-- 1. Partner Request Withdrawal
CREATE OR REPLACE FUNCTION public.fn_partner_request_withdrawal(
  p_amount NUMERIC,
  p_method TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id TEXT;
  v_partner_status TEXT;
  v_bank_details RECORD;
  v_total_earned NUMERIC := 0;
  v_total_deducted NUMERIC := 0;
  v_available NUMERIC := 0;
  v_min_withdrawal NUMERIC := 1000;
  v_new_id TEXT;
  v_details_json JSONB;
BEGIN
  v_partner_id := public.get_auth_partner_id();

  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: A valid, active Referral Partner session is required.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Withdrawal amount must be greater than zero.');
  END IF;

  SELECT status INTO v_partner_status
  FROM public.referral_partners
  WHERE id = v_partner_id
  FOR UPDATE;

  IF v_partner_status != 'active' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Partner account is not active (Status: ' || COALESCE(v_partner_status, 'unknown') || ').');
  END IF;

  IF p_method NOT IN ('bank', 'upi') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid payout method. Must be bank or upi.');
  END IF;

  SELECT * INTO v_bank_details
  FROM public.partner_bank_details
  WHERE partner_id = v_partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'No payout details on file. Please add and submit bank or UPI details first.');
  END IF;

  IF NOT COALESCE(v_bank_details.is_verified, false) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Your payout details are pending administrator verification.');
  END IF;

  IF p_method = 'bank' THEN
    IF v_bank_details.account_number IS NULL OR TRIM(v_bank_details.account_number) = '' OR
       v_bank_details.ifsc_code IS NULL OR TRIM(v_bank_details.ifsc_code) = '' THEN
      RETURN jsonb_build_object('success', false, 'message', 'Bank account number or IFSC code is incomplete.');
    END IF;

    v_details_json := jsonb_build_object(
      'payout_method', 'bank',
      'bank_name', v_bank_details.bank_name,
      'account_holder', v_bank_details.account_holder,
      'account_number_masked', '••••••••' || RIGHT(TRIM(v_bank_details.account_number), 4),
      'ifsc_code', UPPER(TRIM(v_bank_details.ifsc_code))
    );
  ELSE
    IF v_bank_details.upi_id IS NULL OR TRIM(v_bank_details.upi_id) = '' THEN
      RETURN jsonb_build_object('success', false, 'message', 'Verified UPI ID is missing.');
    END IF;

    v_details_json := jsonb_build_object('payout_method', 'upi', 'upi_id', TRIM(v_bank_details.upi_id));
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_total_earned
  FROM public.referral_commissions
  WHERE partner_id = v_partner_id AND status IN ('available', 'paid');

  SELECT COALESCE(SUM(amount), 0) INTO v_total_deducted
  FROM public.withdrawal_requests
  WHERE partner_id = v_partner_id AND status IN ('requested', 'under_review', 'approved', 'processing', 'paid');

  v_available := v_total_earned - v_total_deducted;

  SELECT COALESCE(min_withdrawal_amount, 1000) INTO v_min_withdrawal
  FROM public.referral_settings
  WHERE id = 'default';

  IF p_amount < v_min_withdrawal THEN
    RETURN jsonb_build_object('success', false, 'message', 'Requested amount (₹' || p_amount || ') is below the minimum threshold of ₹' || v_min_withdrawal);
  END IF;

  IF p_amount > v_available THEN
    RETURN jsonb_build_object('success', false, 'message', 'Insufficient available balance. Withdrawable balance: ₹' || v_available);
  END IF;

  v_new_id := public.fn_generate_withdrawal_id();

  INSERT INTO public.withdrawal_requests (
    id, partner_id, amount, status, payout_method, payout_details, created_at, updated_at
  ) VALUES (
    v_new_id, v_partner_id, p_amount, 'requested', p_method, v_details_json, NOW(), NOW()
  );

  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text, 'admin', NULL,
    'New Withdrawal Request: ' || v_new_id,
    'Partner ' || v_partner_id || ' requested payout of ₹' || p_amount || ' via ' || UPPER(p_method),
    '/superadmin?tab=withdrawals', false, 'action', NOW()
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_new_id,
    'requested_amount', p_amount,
    'remaining_balance', v_available - p_amount,
    'message', 'Withdrawal request submitted successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_partner_request_withdrawal(NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_partner_request_withdrawal(NUMERIC, TEXT) TO authenticated, service_role;

-- 2. Admin Process Withdrawal
CREATE OR REPLACE FUNCTION public.fn_admin_process_withdrawal(
  p_withdrawal_id TEXT,
  p_action TEXT,
  p_payment_ref TEXT DEFAULT NULL,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wd RECORD;
  v_new_status TEXT;
  v_admin_name TEXT := 'Administrator';
BEGIN
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Only Main Admin can process withdrawals.');
  END IF;

  SELECT * INTO v_wd FROM public.withdrawal_requests WHERE id = p_withdrawal_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Withdrawal record not found.');
  END IF;

  CASE p_action
    WHEN 'approve' THEN
      IF v_wd.status != 'requested' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Only requested withdrawals can be approved.');
      END IF;
      v_new_status := 'approved';
    WHEN 'processing' THEN
      IF v_wd.status NOT IN ('requested', 'approved') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Only requested or approved withdrawals can be moved to processing.');
      END IF;
      v_new_status := 'processing';
    WHEN 'paid' THEN
      IF v_wd.status NOT IN ('requested', 'approved', 'processing') THEN
        RETURN jsonb_build_object('success', false, 'message', 'Withdrawal is already ' || v_wd.status);
      END IF;
      IF p_payment_ref IS NULL OR TRIM(p_payment_ref) = '' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Payment reference (UTR / Transaction ID) is required to mark as paid.');
      END IF;
      v_new_status := 'paid';
    WHEN 'reject' THEN
      IF v_wd.status = 'paid' THEN
        RETURN jsonb_build_object('success', false, 'message', 'Cannot reject an already paid withdrawal.');
      END IF;
      v_new_status := 'rejected';
    ELSE
      RETURN jsonb_build_object('success', false, 'message', 'Invalid action. Must be approve, processing, paid, or reject.');
  END CASE;

  UPDATE public.withdrawal_requests
  SET status = v_new_status,
      payment_ref = CASE WHEN v_new_status = 'paid' THEN p_payment_ref ELSE payment_ref END,
      payment_date = CASE WHEN v_new_status = 'paid' THEN NOW() ELSE payment_date END,
      admin_notes = COALESCE(p_admin_notes, admin_notes),
      updated_at = NOW()
  WHERE id = p_withdrawal_id;

  SELECT COALESCE(admin_name, 'Admin') INTO v_admin_name FROM public.portal_admin_users WHERE user_id = auth.uid();

  INSERT INTO public.portal_audit_logs (
    id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, created_at
  ) VALUES (
    gen_random_uuid()::text, v_admin_name, 'superadmin', 'UPDATE_WITHDRAWAL_STATUS',
    'withdrawal_request', p_withdrawal_id, jsonb_build_object('status', v_wd.status),
    jsonb_build_object('status', v_new_status, 'payment_ref', p_payment_ref, 'admin_notes', p_admin_notes), NOW()
  );

  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text, 'partner', v_wd.partner_id,
    'Withdrawal Update: ' || UPPER(v_new_status),
    CASE 
      WHEN v_new_status = 'paid' THEN 'Payout of ₹' || v_wd.amount || ' has been disbursed. Ref: ' || p_payment_ref
      WHEN v_new_status = 'rejected' THEN 'Payout request of ₹' || v_wd.amount || ' was rejected. Reason: ' || COALESCE(p_admin_notes, 'None provided')
      ELSE 'Payout request of ₹' || v_wd.amount || ' is now ' || v_new_status
    END,
    '/partner?tab=earnings', false, 
    CASE WHEN v_new_status = 'paid' THEN 'success' WHEN v_new_status = 'rejected' THEN 'warning' ELSE 'info' END,
    NOW()
  );

  RETURN jsonb_build_object('success', true, 'withdrawal_id', p_withdrawal_id, 'status', v_new_status);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_admin_process_withdrawal(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_process_withdrawal(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 3. Stage 7 Commission Trigger Function
CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_commissions_client_id 
  ON public.referral_commissions(client_id);

CREATE OR REPLACE FUNCTION public.fn_trigger_stage7_commission(
  p_client_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client RECORD;
  v_partner RECORD;
  v_bonus_amount NUMERIC := 1000;
  v_new_comm_id TEXT;
BEGIN
  IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Only Main Admin or system workflow can trigger installation commissions.');
  END IF;

  SELECT * INTO v_client FROM public.clients WHERE id = p_client_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Client record not found.');
  END IF;

  IF COALESCE(v_client.installation_stage_idx, 0) < 7 THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Installation has not reached Stage 7 (Successfully Installed). Current stage index: ' || COALESCE(v_client.installation_stage_idx, 0)
    );
  END IF;

  IF v_client.partner_id IS NULL OR TRIM(v_client.partner_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Client has no referring partner associated.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.referral_commissions WHERE client_id = p_client_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Commission already recorded for this client.');
  END IF;

  SELECT * INTO v_partner FROM public.referral_partners WHERE id = v_client.partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner record not found.');
  END IF;

  IF v_partner.status != 'active' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner is not active (Status: ' || v_partner.status || ').');
  END IF;

  IF v_partner.custom_bonus_amount IS NOT NULL AND v_partner.custom_bonus_amount > 0 THEN
    v_bonus_amount := v_partner.custom_bonus_amount;
  ELSE
    SELECT COALESCE(default_partner_bonus, 1000) INTO v_bonus_amount FROM public.subscription_plans WHERE id = v_client.plan_id;
    IF v_bonus_amount IS NULL THEN
      SELECT COALESCE(default_bonus_amount, 1000) INTO v_bonus_amount FROM public.referral_settings WHERE id = 'default';
    END IF;
  END IF;

  v_new_comm_id := public.fn_generate_commission_id();

  INSERT INTO public.referral_commissions (
    id, partner_id, client_id, amount, status, trigger_reason, notes, created_at, updated_at
  ) VALUES (
    v_new_comm_id, v_client.partner_id, p_client_id, v_bonus_amount, 'pending',
    'Stage 7: Successfully Installed (Pending Subscription Payment / Admin Approval)',
    'Shop: ' || v_client.shop_name, NOW(), NOW()
  );

  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text, 'partner', v_client.partner_id,
    'Referral Bonus Recorded (Pending Verification)',
    '₹' || v_bonus_amount || ' bonus recorded for ' || v_client.shop_name || '. Unlocks upon verified first subscription payment.',
    '/partner?tab=earnings', false, 'info', NOW()
  );

  RETURN jsonb_build_object(
    'success', true, 'commission_id', v_new_comm_id, 'amount', v_bonus_amount, 'status', 'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_trigger_stage7_commission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_trigger_stage7_commission(TEXT) TO authenticated, service_role;

-- 4. Commission Release Function
CREATE OR REPLACE FUNCTION public.fn_release_commission_to_available(
  p_commission_id TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_comm RECORD;
  v_admin_name TEXT := 'Administrator';
BEGIN
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Only Main Admin can release commissions.');
  END IF;

  SELECT * INTO v_comm FROM public.referral_commissions WHERE id = p_commission_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Commission not found.');
  END IF;

  IF v_comm.status != 'pending' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Only commissions in pending status can be released to available. Current status: ' || v_comm.status);
  END IF;

  UPDATE public.referral_commissions
  SET status = 'available',
      approved_at = NOW(),
      approved_by = auth.uid()::text,
      notes = CASE WHEN p_notes IS NOT NULL THEN notes || ' | ' || p_notes ELSE notes END,
      updated_at = NOW()
  WHERE id = p_commission_id;

  SELECT COALESCE(admin_name, 'Admin') INTO v_admin_name FROM public.portal_admin_users WHERE user_id = auth.uid();

  INSERT INTO public.portal_audit_logs (
    id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, created_at
  ) VALUES (
    gen_random_uuid()::text, v_admin_name, 'superadmin', 'RELEASE_COMMISSION_AVAILABLE',
    'referral_commission', p_commission_id, jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'available', 'approved_by', auth.uid()::text, 'notes', p_notes), NOW()
  );

  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text, 'partner', v_comm.partner_id,
    'Bonus Available for Withdrawal!',
    '₹' || v_comm.amount || ' referral bonus is now available for payout request.',
    '/partner?tab=earnings', false, 'success', NOW()
  );

  RETURN jsonb_build_object('success', true, 'commission_id', p_commission_id, 'status', 'available');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_release_commission_to_available(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_release_commission_to_available(TEXT, TEXT) TO authenticated, service_role;

-- ==============================================================================
-- BATCH 4: ROW LEVEL SECURITY & LEAST PRIVILEGE GRANTS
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

-- 2. Granular Table Policies
CREATE POLICY "admin_all_portal_admin_users" ON public.portal_admin_users FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "admin_all_referral_settings" ON public.referral_settings FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_referral_settings" ON public.referral_settings FOR SELECT TO authenticated USING (public.get_auth_partner_id() IS NOT NULL);

CREATE POLICY "admin_all_subscription_plans" ON public.subscription_plans FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_subscription_plans" ON public.subscription_plans FOR SELECT TO authenticated USING (public.get_auth_partner_id() IS NOT NULL);

CREATE POLICY "admin_all_working_locations" ON public.working_locations FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_working_locations" ON public.working_locations FOR SELECT TO authenticated USING (public.get_auth_partner_id() IS NOT NULL);

CREATE POLICY "admin_all_referral_terms_versions" ON public.referral_terms_versions FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_referral_terms_versions" ON public.referral_terms_versions FOR SELECT TO authenticated USING (public.get_auth_partner_id() IS NOT NULL);

CREATE POLICY "admin_all_referral_partners" ON public.referral_partners FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_referral_partners" ON public.referral_partners FOR SELECT TO authenticated USING (id = public.get_auth_partner_id());
CREATE POLICY "partner_update_referral_partners" ON public.referral_partners FOR UPDATE TO authenticated USING (id = public.get_auth_partner_id()) WITH CHECK (id = public.get_auth_partner_id());

CREATE POLICY "admin_all_partner_bank_details" ON public.partner_bank_details FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_partner_bank_details" ON public.partner_bank_details FOR SELECT TO authenticated USING (partner_id = public.get_auth_partner_id());
CREATE POLICY "partner_insert_partner_bank_details" ON public.partner_bank_details FOR INSERT TO authenticated WITH CHECK (partner_id = public.get_auth_partner_id());
CREATE POLICY "partner_update_partner_bank_details" ON public.partner_bank_details FOR UPDATE TO authenticated USING (partner_id = public.get_auth_partner_id()) WITH CHECK (partner_id = public.get_auth_partner_id());

CREATE POLICY "admin_all_clients" ON public.clients FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_clients" ON public.clients FOR SELECT TO authenticated USING (partner_id = public.get_auth_partner_id());
CREATE POLICY "partner_insert_clients" ON public.clients FOR INSERT TO authenticated WITH CHECK (partner_id = public.get_auth_partner_id() AND account_status = 'demo' AND installation_status = 'new_registration');
CREATE POLICY "partner_update_clients" ON public.clients FOR UPDATE TO authenticated USING (partner_id = public.get_auth_partner_id()) WITH CHECK (partner_id = public.get_auth_partner_id());

CREATE POLICY "admin_all_client_installation_logs" ON public.client_installation_logs FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_client_installation_logs" ON public.client_installation_logs FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.clients c WHERE c.id = client_installation_logs.client_id AND c.partner_id = public.get_auth_partner_id()));

CREATE POLICY "admin_all_referral_commissions" ON public.referral_commissions FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_referral_commissions" ON public.referral_commissions FOR SELECT TO authenticated USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "admin_all_withdrawal_requests" ON public.withdrawal_requests FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_withdrawal_requests" ON public.withdrawal_requests FOR SELECT TO authenticated USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "admin_all_portal_notifications" ON public.portal_notifications FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "partner_select_portal_notifications" ON public.portal_notifications FOR SELECT TO authenticated USING (recipient_role = 'partner' AND (recipient_id = public.get_auth_partner_id() OR recipient_id IS NULL));
CREATE POLICY "partner_update_portal_notifications" ON public.portal_notifications FOR UPDATE TO authenticated USING (recipient_role = 'partner' AND recipient_id = public.get_auth_partner_id()) WITH CHECK (recipient_role = 'partner' AND recipient_id = public.get_auth_partner_id());

CREATE POLICY "admin_select_portal_audit_logs" ON public.portal_audit_logs FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "admin_insert_portal_audit_logs" ON public.portal_audit_logs FOR INSERT TO authenticated WITH CHECK (public.is_admin());

-- 3. Column-Level Defensive Triggers
CREATE OR REPLACE FUNCTION public.fn_guard_partner_fields()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
CREATE TRIGGER trg_guard_partner_fields BEFORE UPDATE ON public.referral_partners FOR EACH ROW EXECUTE FUNCTION public.fn_guard_partner_fields();

CREATE OR REPLACE FUNCTION public.fn_guard_bank_verification()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.is_verified := false;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_bank_verification ON public.partner_bank_details;
CREATE TRIGGER trg_guard_bank_verification BEFORE INSERT OR UPDATE ON public.partner_bank_details FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bank_verification();

CREATE OR REPLACE FUNCTION public.fn_guard_client_stages()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
CREATE TRIGGER trg_guard_client_stages BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.fn_guard_client_stages();

-- 4. Minimum Required Table Grants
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

COMMIT;

