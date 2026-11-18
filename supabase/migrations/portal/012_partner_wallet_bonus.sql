-- ==============================================================================
-- MIGRATION 012: Partner Wallet ₹1,000 Stage 5 Bonus Atomic RPC
-- Location: supabase/migrations/portal/012_partner_wallet_bonus.sql
--
-- PURPOSE:
--   1. Provide an atomic, idempotent stored procedure to credit the ₹1,000
--      referral bonus to a partner's wallet when a referred shop completes
--      Stage 5 (Active Customer).
--   2. Strict business rule:
--        - Stages 1, 2, 3, 4: Zero bonus (₹0).
--        - Stage 0 (Cancelled): Zero bonus (₹0).
--        - Stage 5 (Active Customer): Exactly ₹1,000 once per referred shop.
--   3. Idempotency enforced via reference ID 'BONUS-S5-{client_id}'.
--
-- EXECUTION SAFETY:
--   - Fully additive and transactional.
--   - Does NOT delete or alter existing ledger entries.
--   - DO NOT EXECUTE on production without explicit administrative authorization.
-- ==============================================================================

-- 1. Ensure reference_id column and unique index exist on partner_wallet_transactions
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'partner_wallet_transactions' 
      AND column_name = 'reference_id'
  ) THEN
    ALTER TABLE public.partner_wallet_transactions ADD COLUMN reference_id text;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_wallet_ref_id
  ON public.partner_wallet_transactions (reference_id)
  WHERE reference_id IS NOT NULL;

-- 2. Atomic Stage 5 Referral Bonus Stored Procedure
CREATE OR REPLACE FUNCTION public.fn_credit_stage5_partner_bonus(
  p_client_id text,
  p_partner_id text,
  p_technician text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ref_id text;
  v_shop_name text;
  v_partner_active boolean;
  v_current_balance numeric(12,2);
  v_new_balance numeric(12,2);
  v_tx_id uuid;
  v_bonus_amount numeric(12,2) := 1000.00;
BEGIN
  -- Validate inputs
  IF p_client_id IS NULL OR TRIM(p_client_id) = '' THEN
    RETURN json_build_object('success', false, 'error', 'Client ID is required.');
  END IF;

  IF p_partner_id IS NULL OR TRIM(p_partner_id) = '' THEN
    RETURN json_build_object('success', false, 'error', 'Partner ID is required.');
  END IF;

  -- Build unique idempotency reference code
  v_ref_id := 'BONUS-S5-' || TRIM(p_client_id);

  -- Idempotency check: Has this shop's Stage 5 bonus already been credited?
  SELECT id INTO v_tx_id
  FROM public.partner_wallet_transactions
  WHERE reference_id = v_ref_id;

  IF v_tx_id IS NOT NULL THEN
    -- Already credited once. Return gracefully without re-crediting.
    SELECT wallet_balance INTO v_current_balance
    FROM public.referral_partners
    WHERE id = TRIM(p_partner_id);

    RETURN json_build_object(
      'success', true,
      'already_credited', true,
      'bonus_amount', v_bonus_amount,
      'reference_id', v_ref_id,
      'wallet_balance', COALESCE(v_current_balance, 0),
      'message', 'Stage 5 bonus was already credited previously for this shop.'
    );
  END IF;

  -- Verify Partner exists and is active
  SELECT (status = 'active'), COALESCE(wallet_balance, 0)
  INTO v_partner_active, v_current_balance
  FROM public.referral_partners
  WHERE id = TRIM(p_partner_id)
  FOR UPDATE; -- Row lock to prevent race conditions

  IF v_partner_active IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Partner record not found.');
  END IF;

  IF NOT v_partner_active THEN
    RETURN json_build_object('success', false, 'error', 'Partner account is not active.');
  END IF;

  -- Get client shop name for description
  SELECT shop_name INTO v_shop_name
  FROM public.clients
  WHERE id = TRIM(p_client_id);

  v_shop_name := COALESCE(v_shop_name, TRIM(p_client_id));

  -- 1. Insert Wallet Transaction record
  INSERT INTO public.partner_wallet_transactions (
    partner_id,
    amount,
    type,
    status,
    description,
    reference_id,
    created_at
  ) VALUES (
    TRIM(p_partner_id),
    v_bonus_amount,
    'credit',
    'completed',
    'Stage 5 Installation Bonus - ' || v_shop_name || COALESCE(' (Tech: ' || NULLIF(TRIM(p_technician), '') || ')', ''),
    v_ref_id,
    now()
  )
  RETURNING id INTO v_tx_id;

  -- 2. Atomically update Partner wallet balance and total earnings
  v_new_balance := v_current_balance + v_bonus_amount;

  UPDATE public.referral_partners
  SET wallet_balance = v_new_balance,
      total_earnings = COALESCE(total_earnings, 0) + v_bonus_amount,
      updated_at = now()
  WHERE id = TRIM(p_partner_id);

  -- 3. Record in referral_commissions if table exists
  IF EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'referral_commissions'
  ) THEN
    INSERT INTO public.referral_commissions (
      partner_id,
      client_id,
      amount,
      status,
      commission_type,
      notes,
      created_at
    ) VALUES (
      TRIM(p_partner_id),
      TRIM(p_client_id),
      v_bonus_amount,
      'approved',
      'stage5_bonus',
      'Automatic ₹1,000 bonus on Stage 5 active customer conversion',
      now()
    )
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN json_build_object(
    'success', true,
    'credited', true,
    'already_credited', false,
    'bonus_amount', v_bonus_amount,
    'reference_id', v_ref_id,
    'transaction_id', v_tx_id,
    'partner_id', TRIM(p_partner_id),
    'previous_balance', v_current_balance,
    'new_wallet_balance', v_new_balance
  );
END;
$$;

-- 3. Grants and Schema Notification
GRANT EXECUTE ON FUNCTION public.fn_credit_stage5_partner_bonus(text, text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

