-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION — BATCH 3: WITHDRAWAL & COMMISSION RPC FUNCTIONS
-- File: supabase/migrations/portal/batch_3_payout_and_commission_rpc.sql
-- Execution Order: Batch 3 of 4 (Combines Files 004 & 005)
-- Purpose:
--   1. Partner Withdrawal Request RPC (fn_partner_request_withdrawal):
--      - Derives identity strictly from auth.uid().
--      - Validates amount > 0 and meets minimum threshold (₹1,000 default).
--      - Checks verified bank or UPI details.
--      - Locks partner row (FOR UPDATE) to prevent concurrency overdraft races.
--      - Accurate ledger deduction: Withdrawable = SUM(available, paid) - SUM(requested, under_review, approved, processing, paid).
--      - Generates sequence ID via fn_generate_withdrawal_id().
--   2. Admin Withdrawal Processing RPC (fn_admin_process_withdrawal):
--      - Authorized strictly by public.is_admin().
--      - Status transitions: approve, processing, paid (with UTR reference), reject.
--      - Inserts audit log and partner notification.
--   3. Unique client commission constraint & check.
--   4. Stage 7 Commission Trigger RPC (fn_trigger_stage7_commission):
--      - Caller restricted to Main Admin or service_role.
--      - Enforces installation_stage_idx >= 7 verification.
--      - Enforces Option B: creates commission strictly in 'pending' status.
--   5. Commission Release RPC (fn_release_commission_to_available):
--      - Admin only. Releases commission ONLY from 'pending' to 'available'.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Partner-Facing Withdrawal Request Function
-- ------------------------------------------------------------------------------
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

    v_details_json := jsonb_build_object(
      'payout_method', 'upi',
      'upi_id', TRIM(v_bank_details.upi_id)
    );
  END IF;

  -- Ledger Calculation: Earned minus all active and paid withdrawals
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

-- ------------------------------------------------------------------------------
-- 2. Admin Withdrawal Processing Function
-- ------------------------------------------------------------------------------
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

  SELECT * INTO v_wd
  FROM public.withdrawal_requests
  WHERE id = p_withdrawal_id;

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

  SELECT COALESCE(admin_name, 'Admin') INTO v_admin_name
  FROM public.portal_admin_users
  WHERE user_id = auth.uid();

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

-- ------------------------------------------------------------------------------
-- 3. Stage 7 Commission Trigger Function (Option B)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_dup_client_comm_count int;
BEGIN
  SELECT COUNT(*) INTO v_dup_client_comm_count
  FROM (
    SELECT client_id FROM public.referral_commissions
    WHERE client_id IS NOT NULL
    GROUP BY client_id HAVING COUNT(*) > 1
  ) dups;

  IF v_dup_client_comm_count > 0 THEN
    RAISE WARNING 'Cannot add unique constraint on referral_commissions.client_id: % duplicate groups exist.', v_dup_client_comm_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_commissions_client_id 
      ON public.referral_commissions(client_id);
  END IF;
END $$;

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

  SELECT * INTO v_client
  FROM public.clients
  WHERE id = p_client_id;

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

  SELECT * INTO v_partner
  FROM public.referral_partners
  WHERE id = v_client.partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner record not found.');
  END IF;

  IF v_partner.status != 'active' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner is not active (Status: ' || v_partner.status || ').');
  END IF;

  IF v_partner.custom_bonus_amount IS NOT NULL AND v_partner.custom_bonus_amount > 0 THEN
    v_bonus_amount := v_partner.custom_bonus_amount;
  ELSE
    SELECT COALESCE(default_partner_bonus, 1000) INTO v_bonus_amount
    FROM public.subscription_plans
    WHERE id = v_client.plan_id;

    IF v_bonus_amount IS NULL THEN
      SELECT COALESCE(default_bonus_amount, 1000) INTO v_bonus_amount
      FROM public.referral_settings
      WHERE id = 'default';
    END IF;
  END IF;

  v_new_comm_id := public.fn_generate_commission_id();

  INSERT INTO public.referral_commissions (
    id, partner_id, client_id, amount, status, trigger_reason, notes, created_at, updated_at
  ) VALUES (
    v_new_comm_id,
    v_client.partner_id,
    p_client_id,
    v_bonus_amount,
    'pending',
    'Stage 7: Successfully Installed (Pending Subscription Payment / Admin Approval)',
    'Shop: ' || v_client.shop_name,
    NOW(),
    NOW()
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
    'success', true,
    'commission_id', v_new_comm_id,
    'amount', v_bonus_amount,
    'status', 'pending',
    'message', 'Stage 7 commission created in pending status (Option B).'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_trigger_stage7_commission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_trigger_stage7_commission(TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. Commission Release to Available (Admin Only)
-- ------------------------------------------------------------------------------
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

  SELECT * INTO v_comm
  FROM public.referral_commissions
  WHERE id = p_commission_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Commission not found.');
  END IF;

  IF v_comm.status != 'pending' THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Only commissions in pending status can be released to available. Current status: ' || v_comm.status
    );
  END IF;

  UPDATE public.referral_commissions
  SET status = 'available',
      approved_at = NOW(),
      approved_by = auth.uid()::text,
      notes = CASE WHEN p_notes IS NOT NULL THEN notes || ' | ' || p_notes ELSE notes END,
      updated_at = NOW()
  WHERE id = p_commission_id;

  SELECT COALESCE(admin_name, 'Admin') INTO v_admin_name
  FROM public.portal_admin_users
  WHERE user_id = auth.uid();

  INSERT INTO public.portal_audit_logs (
    id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, created_at
  ) VALUES (
    gen_random_uuid()::text,
    v_admin_name,
    'superadmin',
    'RELEASE_COMMISSION_AVAILABLE',
    'referral_commission',
    p_commission_id,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'available', 'approved_by', auth.uid()::text, 'notes', p_notes),
    NOW()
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

