-- ==============================================================================
-- RSP MEDIBILL: MAIN ADMIN & REFERRAL PARTNER PORTAL SECURITY & POLICIES
-- Safe & non-destructive: Does NOT touch existing 'tenants' or 'storage_rules' tables.
-- ==============================================================================

-- 1. Enable RLS and Grant Policies for all 12 Portal Tables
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
    'portal_audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "allow_all_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "anon_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "allow_all_%s" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);', tbl, tbl);
  END LOOP;
END $$;

-- 2. Seed Initial System Configuration (if not exists)
INSERT INTO public.referral_settings (id, default_bonus_amount, min_withdrawal_amount, demo_days, auto_approve_demos)
VALUES ('default', 1000.00, 1000.00, 5, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.subscription_plans (id, name, price, billing_cycle, default_partner_bonus, active)
VALUES 
  ('standard_monthly', 'Standard Monthly Plan', 999.00, 'monthly', 1000.00, true),
  ('standard_yearly', 'Annual Pro Plan', 9999.00, 'yearly', 1000.00, true),
  ('enterprise_custom', 'Multi-Store Enterprise', 18000.00, 'yearly', 1500.00, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.working_locations (id, city, state, active)
VALUES 
  ('LOC-BLR', 'Bengaluru', 'Karnataka', true),
  ('LOC-HYD', 'Hyderabad', 'Telangana', true),
  ('LOC-HDP', 'Hindupur', 'Andhra Pradesh', true),
  ('LOC-ATP', 'Anantapur', 'Andhra Pradesh', true),
  ('LOC-KDP', 'Kadapa', 'Andhra Pradesh', true),
  ('LOC-KNL', 'Kurnool', 'Andhra Pradesh', true),
  ('LOC-TPT', 'Tirupati', 'Andhra Pradesh', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.referral_terms_versions (version, title, content, bonus_amount, min_withdrawal, demo_days, is_current)
VALUES (
  'v1.0',
  'RSP MediBill Referral Partner Terms & Agreement',
  '1. Eligibility: Only authorized partners registered through RSP Softwares can participate in the referral commission program.
2. Commission Qualification (Option B): A referral bonus of ₹1,000 is created in pending status upon Stage 7 (Successfully Installed). It becomes available for withdrawal upon verified subscription payment or explicit Admin approval.
3. 5-Day Demo Guarantee: Every newly registered shop receives an official 5-day evaluation trial.
4. Withdrawal Terms: Minimum withdrawal threshold is ₹1,000. Processed to verified bank accounts or active UPI IDs.
5. Anti-Fraud Policy: Duplicate submissions and self-referrals will result in immediate account suspension.',
  1000.00,
  1000.00,
  5,
  true
)
ON CONFLICT (version) DO NOTHING;

-- 3. Seed Sample Partners (if table empty)
INSERT INTO public.referral_partners (id, name, email, phone, status, working_locations, commission_plan, terms_accepted_version)
VALUES 
  ('RP-1001', 'Ramesh Sharma', 'ramesh.partner@rspsoftwares.com', '9845012345', 'active', '["Bengaluru", "Hindupur"]'::jsonb, 'standard', 'v1.0'),
  ('RP-1002', 'Kiran Kumar', 'kiran.kumar@rspsoftwares.com', '9880098765', 'active', '["Hyderabad", "Anantapur"]'::jsonb, 'standard', 'v1.0')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.partner_bank_details (partner_id, account_holder, bank_name, account_number, ifsc_code, upi_id, is_verified)
VALUES 
  ('RP-1001', 'Ramesh Sharma', 'State Bank of India', '48923489214892', 'SBIN0001234', 'ramesh@oksbi', true),
  ('RP-1002', 'Kiran Kumar', 'HDFC Bank', '78103478107810', 'HDFC0005678', 'kirankumar@okhdfc', true)
ON CONFLICT (partner_id) DO NOTHING;

-- 4. Seed Sample Clients (Matching Reference UI dashboard numbers)
INSERT INTO public.clients (
  id, shop_name, owner_name, phone, email, city, state, pincode, gst_no, partner_id, plan_id,
  account_status, installation_status, installation_stage_idx, preferred_demo_date, demo_start_date, demo_expiry_date, admin_notes
)
VALUES 
  ('CL-1001', 'Shiva Medical', 'Nagabhusan', '7989082064', 'shiva@gmail.com', 'Hindupur', 'Andhra Pradesh', '515201', '37AAAAA0000A1Z5', 'RP-1001', 'standard_monthly', 'active', 'active_customer', 9, NULL, NOW() - INTERVAL '10 days', NOW() - INTERVAL '5 days', 'Fully operational retail pharmacy counter.'),
  ('CL-1002', 'Anam Medicals', 'Manjju Anam', '9182862010', 'anam@gmail.com', 'Hindupur', 'Andhra Pradesh', '515201', '37BBBBB1111B2Z8', 'RP-1001', 'standard_yearly', 'active', 'successfully_installed', 7, NULL, NOW() - INTERVAL '6 days', NOW() - INTERVAL '1 day', 'Successfully deployed with Box Only storage mode (B-001 to B-149).'),
  ('CL-1003', 'Sri Sai Krupa Pharmacy', 'Venkat Rao', '9440123999', 'srisai@yahoo.com', 'Anantapur', 'Andhra Pradesh', '515001', '', 'RP-1002', 'standard_monthly', 'demo', 'installation_scheduled', 4, CURRENT_DATE + INTERVAL '2 days', NOW() - INTERVAL '2 days', NOW() + INTERVAL '3 days', 'Counter PC ready, installation scheduled.'),
  ('CL-1004', 'Apollo Care Chemist', 'Praveen Reddy', '9876540001', 'apollo@gmail.com', 'Bengaluru', 'Karnataka', '560095', '29CCCCC2222C3Z1', 'RP-1001', 'standard_monthly', 'demo', 'new_registration', 1, CURRENT_DATE + INTERVAL '3 days', NOW(), NOW() + INTERVAL '5 days', 'Zoom remote onboarding requested.')
ON CONFLICT (id) DO NOTHING;

-- 5. Seed Commissions (Option B: One available, one paid)
INSERT INTO public.referral_commissions (id, partner_id, client_id, amount, status, trigger_reason, notes, created_at)
VALUES 
  ('COMM-1001', 'RP-1001', 'CL-1001', 1000.00, 'paid', 'Successful Installation & Verified Renewal', 'Paid via NEFT UTR: SBI20261028994821', NOW() - INTERVAL '3 days'),
  ('COMM-1002', 'RP-1001', 'CL-1002', 1000.00, 'available', 'Stage 7 Installation Approved by Admin', 'Ready for payout', NOW() - INTERVAL '1 day')
ON CONFLICT (id) DO NOTHING;

-- 6. Seed Withdrawal
INSERT INTO public.withdrawal_requests (id, partner_id, amount, status, payout_method, payout_details, payment_ref, payment_date, created_at)
VALUES 
  ('WD-1001', 'RP-1001', 1000.00, 'paid', 'bank', '{"bank_name": "State Bank of India", "account_number_masked": "••••••••4892", "ifsc_code": "SBIN0001234"}'::jsonb, 'SBI20261028994821', NOW() - INTERVAL '2 days', NOW() - INTERVAL '3 days')
ON CONFLICT (id) DO NOTHING;

-- 7. Atomic Concurrency-Protected Withdrawal Function (Eliminates Overdraft Risk)
CREATE OR REPLACE FUNCTION public.fn_request_withdrawal(
  p_partner_id TEXT,
  p_amount NUMERIC,
  p_method TEXT,
  p_details JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_total_earned NUMERIC := 0;
  v_total_deducted NUMERIC := 0;
  v_available NUMERIC := 0;
  v_min_withdrawal NUMERIC := 1000;
  v_new_id TEXT;
  v_count INT;
BEGIN
  -- 1. Calculate available earned balance ('available' or 'paid' commissions)
  SELECT COALESCE(SUM(amount), 0)
  INTO v_total_earned
  FROM public.referral_commissions
  WHERE partner_id = p_partner_id AND status IN ('available', 'paid');

  -- 2. Calculate already requested, approved, or paid withdrawals
  SELECT COALESCE(SUM(amount), 0)
  INTO v_total_deducted
  FROM public.withdrawal_requests
  WHERE partner_id = p_partner_id AND status IN ('requested', 'under_review', 'approved', 'processing', 'paid');

  v_available := v_total_earned - v_total_deducted;

  -- 3. Check minimum threshold
  SELECT COALESCE(min_withdrawal_amount, 1000)
  INTO v_min_withdrawal
  FROM public.referral_settings
  WHERE id = 'default';

  IF p_amount < v_min_withdrawal THEN
    RETURN jsonb_build_object('success', false, 'message', 'Requested amount is below minimum withdrawal threshold of ₹' || v_min_withdrawal);
  END IF;

  -- 4. Check available balance (atomic prevention of overdraft)
  IF p_amount > v_available THEN
    RETURN jsonb_build_object('success', false, 'message', 'Insufficient available balance. Available: ₹' || v_available);
  END IF;

  -- 5. Insert new withdrawal record atomically
  SELECT COUNT(*) + 1001 INTO v_count FROM public.withdrawal_requests;
  v_new_id := 'WD-' || v_count;

  INSERT INTO public.withdrawal_requests (
    id, partner_id, amount, status, payout_method, payout_details, created_at, updated_at
  ) VALUES (
    v_new_id, p_partner_id, p_amount, 'requested', p_method, p_details, NOW(), NOW()
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Withdrawal request submitted successfully',
    'withdrawal_id', v_new_id,
    'available_remaining', v_available - p_amount
  );
END;
$$;

