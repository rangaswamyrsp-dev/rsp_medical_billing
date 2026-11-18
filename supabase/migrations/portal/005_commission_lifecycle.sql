-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/005_commission_lifecycle.sql
-- Execution Order: 5 of 7
-- Purpose:
--   1. Enforces single-commission guarantee per client (unique client_id check & constraint).
--   2. Stage 7 Commission Trigger Function (fn_trigger_stage7_commission):
--      - Caller restricted to Main Admin or service_role.
--      - Verifies client installation_stage_idx >= 7 (Stage 7: Successfully Installed).
--      - Verifies client referring partner is active.
--      - Prevents duplicate commission recording for the same client.
--      - Creates commission record strictly in 'pending' status (Option B).
--      - Generates sequence ID via fn_generate_commission_id() (COMM1001, COMM1002...).
--   3. Commission Release Function (fn_release_commission_to_available):
--      - Callable strictly by Main Admin.
--      - Releases commission ONLY from 'pending' status to 'available'.
--      - Records approval timestamp and administrator ID.
--      - Notifies partner and logs administrative audit record.
--
-- Affected Tables:
--   - public.referral_commissions
--   - public.clients (read-only verification of stage)
--   - public.referral_partners (read-only verification of status)
--   - public.portal_notifications (inserts notifications)
--   - public.portal_audit_logs (inserts administrative audit trail)
-- ==============================================================================

-- 1. Safe Duplicate Check & Unique Index on Commissions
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
    RAISE WARNING 'Cannot add unique constraint on referral_commissions.client_id: % duplicate groups exist. Resolve duplicates first.', v_dup_client_comm_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_commissions_client_id 
      ON public.referral_commissions(client_id);
    RAISE NOTICE 'Unique index uq_referral_commissions_client_id ensured.';
  END IF;
END $$;

-- 2. Stage 7 Commission Trigger Function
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
  -- Strict caller authorization: Main Admin or automated service_role
  IF NOT (public.is_admin() OR auth.role() = 'service_role') THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Unauthorized: Only Main Admin or system workflow can trigger installation commissions.'
    );
  END IF;

  -- Verify client exists
  SELECT * INTO v_client
  FROM public.clients
  WHERE id = p_client_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Client record not found.');
  END IF;

  -- Enforce verification: installation_stage_idx must be >= 7
  IF COALESCE(v_client.installation_stage_idx, 0) < 7 THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Installation has not reached Stage 7 (Successfully Installed). Current stage index: ' || COALESCE(v_client.installation_stage_idx, 0)
    );
  END IF;

  IF v_client.partner_id IS NULL OR TRIM(v_client.partner_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Client has no referring partner associated.');
  END IF;

  -- Prevent duplicate commissions for the same client
  IF EXISTS (SELECT 1 FROM public.referral_commissions WHERE client_id = p_client_id) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Commission already recorded for this client.');
  END IF;

  -- Verify referring partner is active
  SELECT * INTO v_partner
  FROM public.referral_partners
  WHERE id = v_client.partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner record not found.');
  END IF;

  IF v_partner.status != 'active' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Referring partner is not active (Status: ' || v_partner.status || ').');
  END IF;

  -- Determine commission amount hierarchy:
  -- 1. Partner custom_bonus_amount
  -- 2. Plan default_partner_bonus
  -- 3. System default_bonus_amount (₹1,000)
  IF v_partner.custom_bonus_amount IS NOT NULL AND v_partner.custom_bonus_amount > 0 THEN
    v_bonus_amount := v_partner.custom_bonus_amount;
  ELSE
    SELECT COALESCE(default_partner_bonus, 1000)
    INTO v_bonus_amount
    FROM public.subscription_plans
    WHERE id = v_client.plan_id;

    IF v_bonus_amount IS NULL THEN
      SELECT COALESCE(default_bonus_amount, 1000)
      INTO v_bonus_amount
      FROM public.referral_settings
      WHERE id = 'default';
    END IF;
  END IF;

  -- Generate atomic sequence ID
  v_new_comm_id := public.fn_generate_commission_id();

  -- Insert pending commission (Option B: Created in pending status)
  INSERT INTO public.referral_commissions (
    id,
    partner_id,
    client_id,
    amount,
    status,
    trigger_reason,
    notes,
    created_at,
    updated_at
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

  -- Notify Partner of pending commission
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

-- 3. Function to Release Pending Commission to Available (Admin Only)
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
  -- Strict Main Admin verification
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: Only Main Admin can release commissions.');
  END IF;

  SELECT * INTO v_comm
  FROM public.referral_commissions
  WHERE id = p_commission_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Commission not found.');
  END IF;

  -- Enforce strict rule: Release commissions ONLY from pending status
  IF v_comm.status != 'pending' THEN
    RETURN jsonb_build_object(
      'success', false, 
      'message', 'Only commissions in pending status can be released to available. Current status: ' || v_comm.status
    );
  END IF;

  -- Transition status to available
  UPDATE public.referral_commissions
  SET status = 'available',
      approved_at = NOW(),
      approved_by = auth.uid()::text,
      notes = CASE WHEN p_notes IS NOT NULL THEN notes || ' | ' || p_notes ELSE notes END,
      updated_at = NOW()
  WHERE id = p_commission_id;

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
    'RELEASE_COMMISSION_AVAILABLE',
    'referral_commission',
    p_commission_id,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'available', 'approved_by', auth.uid()::text, 'notes', p_notes),
    NOW()
  );

  -- Notify Partner
  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text, 'partner', v_comm.partner_id,
    'Bonus Available for Withdrawal!',
    '₹' || v_comm.amount || ' referral bonus is now available for payout request.',
    '/partner?tab=earnings', false, 'success', NOW()
  );

  RETURN jsonb_build_object(
    'success', true,
    'commission_id', p_commission_id,
    'status', 'available',
    'message', 'Commission released to available successfully.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_release_commission_to_available(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_release_commission_to_available(TEXT, TEXT) TO authenticated, service_role;

