-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/004_secure_withdrawal_function.sql
-- Execution Order: 4 of 7
-- Purpose:
--   1. Separates partner withdrawal requests from administrator processing workflows.
--   2. Partner Function (fn_partner_request_withdrawal):
--      - Derives partner identity strictly from auth.uid() via public.get_auth_partner_id().
--      - Validates amount > 0 and meets minimum threshold (₹1,000 default).
--      - Enforces verified bank or UPI details check.
--      - Locks the partner row (FOR UPDATE) to prevent concurrency overdraft races.
--      - Accurately deducts all active and already-paid withdrawals from available earnings:
--        Withdrawable = SUM(commissions in 'available', 'paid') - SUM(withdrawals in 'requested', 'under_review', 'approved', 'processing', 'paid')
--      - Generates sequence ID via fn_generate_withdrawal_id() (WD1001, WD1002...).
--   3. Admin Function (fn_admin_process_withdrawal):
--      - Authorized strictly by public.is_admin().
--      - Handles status transitions: approve, processing, paid, reject.
--      - Logs audit record in portal_audit_logs and notifies partner in portal_notifications.
--
-- Affected Tables:
--   - public.withdrawal_requests
--   - public.referral_commissions (read-only balance calculation)
--   - public.partner_bank_details (read-only verification check)
--   - public.portal_notifications (inserts notifications)
--   - public.portal_audit_logs (inserts administrative audit trail)
-- ==============================================================================

-- 1. Partner-Facing Withdrawal Request Function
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
  -- Strict identity derivation from Supabase Auth caller
  v_partner_id := public.get_auth_partner_id();

  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Unauthorized: A valid, active Referral Partner session is required.'
    );
  END IF;

  -- Validate amount is strictly positive
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Withdrawal amount must be greater than zero.');
  END IF;

  -- Concurrency control: Lock the partner row
  SELECT status INTO v_partner_status
  FROM public.referral_partners
  WHERE id = v_partner_id
  FOR UPDATE;

  IF v_partner_status != 'active' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Partner account is not active (Status: ' || COALESCE(v_partner_status, 'unknown') || ').');
  END IF;

  -- Validate payout method and verification status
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
    RETURN jsonb_build_object('success', false, 'message', 'Your payout details are pending administrator verification. Payout requests unlock once verified.');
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

    v_details_json := jsonb_build_object(
      'payout_method', 'upi',
      'upi_id', TRIM(v_bank_details.upi_id)
    );
  END IF;

  -- Ledger Balance Calculation
  -- 1. Total available earned commissions
  SELECT COALESCE(SUM(amount), 0)
  INTO v_total_earned
  FROM public.referral_commissions
  WHERE partner_id = v_partner_id 
    AND status IN ('available', 'paid');

  -- 2. Deduct all active and previously paid withdrawals
  SELECT COALESCE(SUM(amount), 0)
  INTO v_total_deducted
  FROM public.withdrawal_requests
  WHERE partner_id = v_partner_id 
    AND status IN ('requested', 'under_review', 'approved', 'processing', 'paid');

  v_available := v_total_earned - v_total_deducted;

  -- 3. Minimum withdrawal check
  SELECT COALESCE(min_withdrawal_amount, 1000)
  INTO v_min_withdrawal
  FROM public.referral_settings
  WHERE id = 'default';

  IF p_amount < v_min_withdrawal THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Requested amount (₹' || p_amount || ') is below the minimum threshold of ₹' || v_min_withdrawal
    );
  END IF;

  -- 4. Overdraft protection
  IF p_amount > v_available THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Insufficient available balance. Withdrawable balance: ₹' || v_available
    );
  END IF;

  -- Generate atomic sequence ID
  v_new_id := public.fn_generate_withdrawal_id();

  -- Insert withdrawal record
  INSERT INTO public.withdrawal_requests (
    id, partner_id, amount, status, payout_method, payout_details, created_at, updated_at
  ) VALUES (
    v_new_id, v_partner_id, p_amount, 'requested', p_method, v_details_json, NOW(), NOW()
  );

  -- Notify Administrator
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

-- 2. Admin-Facing Withdrawal Processing Function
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
  -- Strict Main Admin verification
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Only Main Admin can process withdrawals.');
  END IF;

  SELECT * INTO v_wd
  FROM public.withdrawal_requests
  WHERE id = p_withdrawal_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Withdrawal record not found.');
  END IF;

  -- Determine target status based on administrative action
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

  -- Update withdrawal record
  UPDATE public.withdrawal_requests
  SET status = v_new_status,
      payment_ref = CASE WHEN v_new_status = 'paid' THEN p_payment_ref ELSE payment_ref END,
      payment_date = CASE WHEN v_new_status = 'paid' THEN NOW() ELSE payment_date END,
      admin_notes = COALESCE(p_admin_notes, admin_notes),
      updated_at = NOW()
  WHERE id = p_withdrawal_id;

  -- Resolve admin name for audit
  SELECT COALESCE(admin_name, 'Admin') INTO v_admin_name
  FROM public.portal_admin_users
  WHERE user_id = auth.uid();

  -- Insert Audit Log
  INSERT INTO public.portal_audit_logs (
    id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, created_at
  ) VALUES (
    gen_random_uuid()::text,
    v_admin_name,
    'superadmin',
    'UPDATE_WITHDRAWAL_STATUS',
    'withdrawal_request',
    p_withdrawal_id,
    jsonb_build_object('status', v_wd.status),
    jsonb_build_object('status', v_new_status, 'payment_ref', p_payment_ref, 'admin_notes', p_admin_notes),
    NOW()
  );

  -- Notify Partner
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

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', p_withdrawal_id,
    'status', v_new_status,
    'message', 'Withdrawal updated to ' || v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_admin_process_withdrawal(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_process_withdrawal(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

