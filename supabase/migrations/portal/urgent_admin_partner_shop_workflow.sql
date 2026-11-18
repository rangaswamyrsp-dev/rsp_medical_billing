-- ==============================================================================
-- RSP MEDIBILL — URGENT WORKFLOW MIGRATION: ADMIN -> PARTNER -> SHOP
-- File: supabase/migrations/portal/urgent_admin_partner_shop_workflow.sql
-- Purpose:
--   Minimal, standalone SQL migration covering ONLY the urgent workflow:
--   1. Main Admin adds Partner (sequences, auth_user_id link, unique indexes)
--   2. Partner Login (is_admin, get_auth_partner_id, status check)
--   3. Partner Dashboard (RLS for profile, clients, notifications, plans, locations)
--   4. Partner adds Shop (fn_partner_register_shop with server-side partner_id derivation)
--   5. Main Admin sees shops (unrestricted admin read/write on clients)
--
-- Excluded:
--   - Pavan ID migration (excluded per instructions)
--   - Withdrawal request processing and payouts (excluded per instructions)
--   - Commission release RPCs (excluded per instructions)
--   - Any changes to core MediBill billing, inventory, tenants or storage_rules
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Schema Extensions (auth_user_id, business_type)
-- ------------------------------------------------------------------------------

-- Ensure referral_partners has auth_user_id linked to Supabase auth.users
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
    RAISE NOTICE 'Added auth_user_id to referral_partners';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_referral_partners_auth_user_id 
  ON public.referral_partners(auth_user_id);

-- Ensure clients has business_type column
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'clients' 
      AND column_name = 'business_type'
  ) THEN
    ALTER TABLE public.clients 
      ADD COLUMN business_type text DEFAULT 'retail_pharmacy';
    RAISE NOTICE 'Added business_type to clients';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. Identity & Role Verification Functions (Fixed search_path)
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
-- 3. Sequences for Partner ID and Client ID
-- ------------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.seq_partner_id START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_client_id START WITH 1001 INCREMENT BY 1;

-- Concurrency-Safe Monotonic Sequence Synchronization
DO $$
DECLARE
  v_max_partner_table int;
  v_curr_partner_seq bigint;
  v_target_partner bigint;

  v_max_client_table int;
  v_curr_client_seq bigint;
  v_target_client bigint;
BEGIN
  LOCK TABLE public.referral_partners IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.clients IN SHARE ROW EXCLUSIVE MODE;

  SELECT COALESCE(MAX(SUBSTRING(id FROM '[0-9]+')::int), 1000) INTO v_max_partner_table FROM public.referral_partners;
  SELECT last_value INTO v_curr_partner_seq FROM pg_sequences WHERE schemaname = 'public' AND sequencename = 'seq_partner_id';
  v_target_partner := GREATEST(v_max_partner_table, COALESCE(v_curr_partner_seq, 1000), 1000);
  PERFORM setval('public.seq_partner_id', v_target_partner, true);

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

REVOKE ALL ON FUNCTION public.fn_generate_partner_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_generate_client_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_generate_partner_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_generate_client_id() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. Whitespace-Normalized Partial Unique Indexes for Referral Partners
-- ------------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_phone
  ON public.referral_partners (REGEXP_REPLACE(phone, '\s+', '', 'g'))
  WHERE phone IS NOT NULL AND REGEXP_REPLACE(phone, '\s+', '', 'g') <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_referral_partners_clean_email_lower
  ON public.referral_partners (LOWER(REGEXP_REPLACE(email, '\s+', '', 'g')))
  WHERE email IS NOT NULL AND REGEXP_REPLACE(email, '\s+', '', 'g') <> '';

-- ------------------------------------------------------------------------------
-- 5. Server-Side Shop Registration RPC (Partner ID Derived Strictly on Server)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_partner_register_shop(
  p_shop_name TEXT,
  p_owner_name TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_state TEXT DEFAULT 'Karnataka',
  p_pincode TEXT DEFAULT NULL,
  p_business_type TEXT DEFAULT 'retail_pharmacy',
  p_plan_id TEXT DEFAULT 'standard_monthly',
  p_preferred_demo_date TEXT DEFAULT NULL,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partner_id TEXT;
  v_new_client_id TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_demo_expiry TIMESTAMPTZ := NOW() + INTERVAL '5 days';
  v_client_record public.clients%ROWTYPE;
BEGIN
  -- 1. Server-side identity extraction (cannot be spoofed by client)
  v_partner_id := public.get_auth_partner_id();

  IF v_partner_id IS NULL THEN
    IF NOT public.is_admin() THEN
      RETURN jsonb_build_object('success', false, 'message', 'Unauthorized: A valid, active Referral Partner session is required.');
    END IF;
  END IF;

  -- 2. Validation
  IF p_shop_name IS NULL OR TRIM(p_shop_name) = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Shop name is required.');
  END IF;

  IF p_owner_name IS NULL OR TRIM(p_owner_name) = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Owner name is required.');
  END IF;

  IF p_phone IS NULL OR TRIM(p_phone) = '' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Mobile phone number is required.');
  END IF;

  -- 3. Sequence client ID
  v_new_client_id := public.fn_generate_client_id();

  -- 4. Insert shop record
  INSERT INTO public.clients (
    id, shop_name, owner_name, phone, email, address, city, state, pincode,
    business_type, partner_id, plan_id, account_status, installation_status,
    installation_stage_idx, preferred_demo_date, demo_start_date, demo_expiry_date,
    admin_notes, created_at, updated_at
  ) VALUES (
    v_new_client_id,
    TRIM(p_shop_name),
    TRIM(p_owner_name),
    TRIM(p_phone),
    NULLIF(TRIM(p_email), ''),
    NULLIF(TRIM(p_address), ''),
    NULLIF(TRIM(p_city), ''),
    COALESCE(NULLIF(TRIM(p_state), ''), 'Karnataka'),
    NULLIF(TRIM(p_pincode), ''),
    COALESCE(NULLIF(TRIM(p_business_type), ''), 'retail_pharmacy'),
    v_partner_id, -- DERIVED SERVER-SIDE FROM auth.uid()!
    COALESCE(NULLIF(TRIM(p_plan_id), ''), 'standard_monthly'),
    'demo',
    'new_registration',
    1,
    NULLIF(TRIM(p_preferred_demo_date), ''),
    v_now::text,
    v_demo_expiry::text,
    NULLIF(TRIM(p_admin_notes), ''),
    v_now,
    v_now
  )
  RETURNING * INTO v_client_record;

  -- 5. Insert initial installation log
  INSERT INTO public.client_installation_logs (
    id, client_id, stage_key, stage_idx, performed_by, notes, created_at
  ) VALUES (
    'LOG-' || EXTRACT(EPOCH FROM NOW())::bigint::text,
    v_new_client_id,
    'new_registration',
    1,
    COALESCE(v_partner_id, 'Admin'),
    'Shop registered for 5-day evaluation trial.',
    v_now
  );

  -- 6. Insert Main Admin notification
  INSERT INTO public.portal_notifications (
    id, recipient_role, recipient_id, title, message, link, is_read, type, created_at
  ) VALUES (
    gen_random_uuid()::text,
    'admin',
    NULL,
    'New Shop Registration: ' || TRIM(p_shop_name),
    TRIM(p_shop_name) || ' registered by Partner ' || COALESCE(v_partner_id, 'Direct') || ' in ' || COALESCE(p_city, p_state),
    '/superadmin?tab=clients',
    false,
    'info',
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'client_id', v_new_client_id,
    'shop_name', v_client_record.shop_name,
    'partner_id', v_partner_id,
    'message', 'Shop successfully registered with 5-day demo.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_partner_register_shop(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_partner_register_shop(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- Direct insert fallback trigger: guarantees partner_id is always public.get_auth_partner_id() for partners
CREATE OR REPLACE FUNCTION public.fn_guard_client_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.partner_id := public.get_auth_partner_id();
    NEW.account_status := 'demo';
    NEW.installation_status := 'new_registration';
    NEW.installation_stage_idx := 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_client_insert ON public.clients;
CREATE TRIGGER trg_guard_client_insert
BEFORE INSERT ON public.clients
FOR EACH ROW
EXECUTE FUNCTION public.fn_guard_client_insert();

-- ------------------------------------------------------------------------------
-- 6. Targeted RLS Policies (Workflow Scope)
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  pol RECORD;
  tables text[] := ARRAY[
    'portal_admin_users',
    'referral_partners',
    'clients',
    'client_installation_logs',
    'portal_notifications',
    'subscription_plans',
    'working_locations'
  ];
  tbl text;
BEGIN
  -- Enable RLS
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;

  -- Purge conflicting policies on these tables
  FOR pol IN 
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public' 
      AND tablename = ANY(tables)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

-- (1) portal_admin_users
CREATE POLICY "admin_all_portal_admin_users" ON public.portal_admin_users
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- (2) referral_partners
CREATE POLICY "admin_all_referral_partners" ON public.referral_partners
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_referral_partners" ON public.referral_partners
FOR SELECT TO authenticated
USING (id = public.get_auth_partner_id());

CREATE POLICY "partner_update_referral_partners" ON public.referral_partners
FOR UPDATE TO authenticated
USING (id = public.get_auth_partner_id())
WITH CHECK (id = public.get_auth_partner_id());

-- (3) clients
CREATE POLICY "admin_all_clients" ON public.clients
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_clients" ON public.clients
FOR SELECT TO authenticated
USING (partner_id = public.get_auth_partner_id());

CREATE POLICY "partner_insert_clients" ON public.clients
FOR INSERT TO authenticated
WITH CHECK (
  partner_id = public.get_auth_partner_id() AND
  account_status = 'demo' AND
  installation_status = 'new_registration'
);

-- (4) client_installation_logs
CREATE POLICY "admin_all_client_installation_logs" ON public.client_installation_logs
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_client_installation_logs" ON public.client_installation_logs
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = client_installation_logs.client_id
      AND c.partner_id = public.get_auth_partner_id()
  )
);

CREATE POLICY "partner_insert_client_installation_logs" ON public.client_installation_logs
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.clients c
    WHERE c.id = client_installation_logs.client_id
      AND c.partner_id = public.get_auth_partner_id()
  )
);

-- (5) portal_notifications
CREATE POLICY "admin_all_portal_notifications" ON public.portal_notifications
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_portal_notifications" ON public.portal_notifications
FOR SELECT TO authenticated
USING (
  recipient_role = 'partner' AND 
  (recipient_id = public.get_auth_partner_id() OR recipient_id IS NULL)
);

CREATE POLICY "partner_update_portal_notifications" ON public.portal_notifications
FOR UPDATE TO authenticated
USING (
  recipient_role = 'partner' AND 
  recipient_id = public.get_auth_partner_id()
)
WITH CHECK (
  recipient_role = 'partner' AND 
  recipient_id = public.get_auth_partner_id()
);

-- (6) subscription_plans & working_locations
CREATE POLICY "admin_all_subscription_plans" ON public.subscription_plans
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_subscription_plans" ON public.subscription_plans
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

CREATE POLICY "admin_all_working_locations" ON public.working_locations
FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "partner_select_working_locations" ON public.working_locations
FOR SELECT TO authenticated
USING (public.get_auth_partner_id() IS NOT NULL);

-- ------------------------------------------------------------------------------
-- 7. Least-Privilege Grants
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  tables text[] := ARRAY[
    'portal_admin_users',
    'referral_partners',
    'clients',
    'client_installation_logs',
    'portal_notifications',
    'subscription_plans',
    'working_locations'
  ];
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, PUBLIC;', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', tbl);
  END LOOP;
END $$;

GRANT SELECT ON public.portal_admin_users TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.referral_partners TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.clients TO authenticated;
GRANT SELECT, INSERT ON public.client_installation_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.portal_notifications TO authenticated;
GRANT SELECT ON public.subscription_plans TO authenticated;
GRANT SELECT ON public.working_locations TO authenticated;

-- Portal Sequences
REVOKE ALL ON SEQUENCE public.seq_partner_id, public.seq_client_id FROM anon, PUBLIC;
GRANT USAGE, SELECT ON SEQUENCE public.seq_partner_id, public.seq_client_id TO authenticated, service_role;

COMMIT;

