-- ==============================================================================
-- MIGRATION 014: Repair & Reconcile Partner RP6802 Wallet Commissions
-- Location: supabase/migrations/portal/014_repair_rp6802_wallet.sql
--
-- PURPOSE:
--   1. Reconcile the wallet balance and referral commissions strictly for
--      Partner RP6802 and verified eligible shops: CL1001, CL1002, CL1003, CL1004.
--   2. Strict business rule:
--        - Stages 1-4 and Stage 0: ₹0 bonus.
--        - Stage 5 (Active Customer): Exactly ₹1,000 once per referred shop.
--        - Expected credited amount for 4 eligible Stage 5 shops: ₹4,000.
--   3. Strict Idempotency & Safety:
--        - Restricts repair strictly to ('CL1001', 'CL1002', 'CL1003', 'CL1004').
--        - Verifies each client has partner_id = 'RP6802' and stage >= 5.
--        - Checks unique constraint uq_partner_wallet_ref_id ('BONUS-S5-{client_id}').
--        - Checks referral_commissions to ensure no duplicate or previously paid credits.
--        - Row-locks referral_partners record during transaction.
--
-- EXECUTION SAFETY:
--   - 100% idempotent: Can be executed multiple times without duplicate credits.
--   - READ-ONLY on unrelated partner or client records.
--   - Does NOT delete or overwrite any existing transaction history.
--   - STRICTLY STAGED: DO NOT EXECUTE on production without explicit administrative authorization.
-- ==============================================================================

DO $$
DECLARE
  v_partner_id CONSTANT text := 'RP6802';
  v_partner_exists boolean;
  v_current_wallet numeric(12,2);
  v_current_total numeric(12,2);
  v_client RECORD;
  v_ref_id text;
  v_bonus_amount CONSTANT numeric(12,2) := 1000.00;
  v_credited_count integer := 0;
  v_skipped_count integer := 0;
  v_total_added numeric(12,2) := 0.00;
  v_final_wallet numeric(12,2);
  v_final_total numeric(12,2);
  v_existing_comm_status text;
BEGIN
  -- 1. Ensure partner_wallet_transactions table has reference_id column and unique index
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'partner_wallet_transactions' 
      AND column_name = 'reference_id'
  ) THEN
    ALTER TABLE public.partner_wallet_transactions ADD COLUMN reference_id text;
  END IF;

  CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_wallet_ref_id
    ON public.partner_wallet_transactions (reference_id)
    WHERE reference_id IS NOT NULL;

  -- 2. Verify Partner RP6802 exists and row-lock for atomic balance update
  SELECT EXISTS(SELECT 1 FROM public.referral_partners WHERE id = v_partner_id)
  INTO v_partner_exists;

  IF NOT v_partner_exists THEN
    RAISE WARNING 'Partner % does not exist in referral_partners table. Repair aborted.', v_partner_id;
    RETURN;
  END IF;

  SELECT COALESCE(wallet_balance, 0), COALESCE(total_earnings, 0)
  INTO v_current_wallet, v_current_total
  FROM public.referral_partners
  WHERE id = v_partner_id
  FOR UPDATE;

  RAISE NOTICE 'Partner % initial state: wallet_balance=₹%, total_earnings=₹%',
    v_partner_id, v_current_wallet, v_current_total;

  -- 3. Iterate STRICTLY over the 4 verified eligible Stage 5 shops referred by RP6802
  FOR v_client IN
    SELECT id, shop_name, installation_status, installation_stage_idx, partner_id, created_at
    FROM public.clients
    WHERE partner_id = v_partner_id
      AND id IN ('CL1001', 'CL1002', 'CL1003', 'CL1004')
      AND (
        installation_stage_idx >= 5 
        OR installation_status = 'active_customer'
      )
    ORDER BY id ASC
  LOOP
    v_ref_id := 'BONUS-S5-' || TRIM(v_client.id);

    -- Safety Check A: Check if reference_id already exists in partner_wallet_transactions
    IF EXISTS (
      SELECT 1 FROM public.partner_wallet_transactions
      WHERE reference_id = v_ref_id
    ) THEN
      RAISE NOTICE 'Shop % (%) already has wallet transaction (Ref: %). Skipping.',
        v_client.id, v_client.shop_name, v_ref_id;
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    -- Safety Check B: Check existing referral_commissions for duplicate/paid status
    v_existing_comm_status := NULL;
    IF EXISTS (
      SELECT 1 FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = 'referral_commissions'
    ) THEN
      SELECT status INTO v_existing_comm_status
      FROM public.referral_commissions
      WHERE client_id = v_client.id;
    END IF;

    -- If commission was already paid or completed, never re-credit
    IF v_existing_comm_status IN ('paid', 'completed') THEN
      RAISE NOTICE 'Shop % (%) commission is already marked as % in referral_commissions. Skipping.',
        v_client.id, v_client.shop_name, v_existing_comm_status;
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    -- 3.1 Insert credit transaction into partner_wallet_transactions
    INSERT INTO public.partner_wallet_transactions (
      partner_id,
      amount,
      type,
      status,
      description,
      reference_id,
      created_at
    ) VALUES (
      v_partner_id,
      v_bonus_amount,
      'credit',
      'completed',
      'Stage 5 Installation Bonus - ' || COALESCE(v_client.shop_name, v_client.id),
      v_ref_id,
      NOW()
    );

    -- 3.2 Insert or update referral_commissions record with status 'available'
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
        v_partner_id,
        v_client.id,
        v_bonus_amount,
        'available',
        'stage5_bonus',
        'Reconciled ₹1,000 bonus on Stage 5 active customer conversion (Ref: ' || v_ref_id || ')',
        NOW()
      )
      ON CONFLICT (client_id) DO UPDATE
      SET status = 'available',
          amount = v_bonus_amount,
          updated_at = NOW()
      WHERE referral_commissions.status IN ('pending', 'approved');
    END IF;

    v_credited_count := v_credited_count + 1;
    v_total_added := v_total_added + v_bonus_amount;

    RAISE NOTICE 'SUCCESS: Credited ₹% for Shop % (%) [Ref: %]',
      v_bonus_amount, v_client.id, v_client.shop_name, v_ref_id;
  END LOOP;

  -- 4. Atomically update Partner RP6802 wallet_balance and total_earnings
  IF v_total_added > 0 THEN
    UPDATE public.referral_partners
    SET wallet_balance = COALESCE(wallet_balance, 0) + v_total_added,
        total_earnings = COALESCE(total_earnings, 0) + v_total_added,
        updated_at = NOW()
    WHERE id = v_partner_id;
  END IF;

  -- 5. Fetch final state and report reconciliation summary
  SELECT wallet_balance, total_earnings
  INTO v_final_wallet, v_final_total
  FROM public.referral_partners
  WHERE id = v_partner_id;

  RAISE NOTICE '=======================================================';
  RAISE NOTICE 'RECONCILIATION SUMMARY FOR PARTNER %:', v_partner_id;
  RAISE NOTICE '  - Allowed Target Shops Checked:     4 (CL1001, CL1002, CL1003, CL1004)';
  RAISE NOTICE '  - Newly Credited Bonuses:           % (₹%)', v_credited_count, v_total_added;
  RAISE NOTICE '  - Previously Credited (Skipped):    %', v_skipped_count;
  RAISE NOTICE '  - Previous Wallet Balance:          ₹%', v_current_wallet;
  RAISE NOTICE '  - Final Wallet Balance:             ₹%', v_final_wallet;
  RAISE NOTICE '  - Final Total Earnings:             ₹%', v_final_total;
  RAISE NOTICE '=======================================================';
END $$;
