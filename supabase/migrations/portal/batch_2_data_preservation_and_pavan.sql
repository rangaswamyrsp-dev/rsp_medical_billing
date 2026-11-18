-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION — BATCH 2: DATA PRESERVATION & PAVAN MIGRATION
-- File: supabase/migrations/portal/batch_2_data_preservation_and_pavan.sql
-- Execution Order: Batch 2 of 4 (Combines File 003)
-- Purpose:
--   1. Safely migrates partner Pavan from legacy RP-1003 to RP1003.
--   2. Prevents duplicating Pavan's phone, email, or auth_user_id.
--   3. Re-points all foreign keys across dependent tables:
--      clients, partner_bank_details, referral_commissions, withdrawal_requests,
--      portal_notifications, portal_audit_logs.
--   4. Keeps Pavan's status strictly 'suspended' (admin must activate manually).
--   5. Safe on reruns if RP1003 already exists.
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
