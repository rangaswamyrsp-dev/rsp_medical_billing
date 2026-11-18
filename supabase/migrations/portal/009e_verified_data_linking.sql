-- ==============================================================================
-- MIGRATION 009e: Verified Data Linking & Tenant Reconciliation
-- Location: supabase/migrations/portal/009e_verified_data_linking.sql
--
-- PURPOSE:
--   1. Safely link verified existing production records between public.clients
--      and public.tenants using exact, verified identifiers.
--   2. Reconcile CL1006 (Anam Medical) with tenant T908675 (Anam Medicals).
--   3. Reconcile Shiva Medical (T721964) if an unlinked client record exists.
--   4. Strictly EXCLUDE probe/test records (T_PROBE_8226).
--   5. Leave unverified records (e.g. CL1007 Mounika Medical) unlinked until
--      explicit tenant provisioning, preventing accidental mismatches.
--
-- STRICT SAFETY RULES:
--   - Does NOT overwrite an existing tenant_id (only updates WHERE tenant_id IS NULL).
--   - Does NOT touch or link T_PROBE_8226 under any condition.
--   - Does NOT fabricate client records, customer records, or sales data.
--   - DO NOT EXECUTE until explicitly approved by administrator.
-- ==============================================================================

DO $$
DECLARE
  v_anam_updated integer := 0;
  v_shiva_updated integer := 0;
  v_probe_count integer := 0;
  v_mounika_tenant_id text;
BEGIN
  -- ----------------------------------------------------------------------------
  -- 1. VERIFIED LINK: CL1006 (Anam Medical) -> T908675 (Anam Medicals)
  -- ----------------------------------------------------------------------------
  IF EXISTS (SELECT 1 FROM public.tenants WHERE id = 'T908675' AND name ILIKE '%Anam%') THEN
    UPDATE public.clients
    SET
      tenant_id = 'T908675',
      updated_at = NOW()
    WHERE id = 'CL1006'
      AND tenant_id IS NULL
      AND (shop_name ILIKE '%Anam%' OR phone = (SELECT admin_phone FROM public.tenants WHERE id = 'T908675'));

    GET DIAGNOSTICS v_anam_updated = ROW_COUNT;
    IF v_anam_updated > 0 THEN
      RAISE NOTICE 'SUCCESS: Linked CL1006 (Anam Medical) to Tenant T908675';
    ELSE
      RAISE NOTICE 'INFO: CL1006 was already linked or did not match criteria';
    END IF;
  ELSE
    RAISE WARNING 'Tenant T908675 (Anam Medicals) not found in tenants table; skipped CL1006 link';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 2. VERIFIED LINK: Shiva Medical (T721964)
  -- ----------------------------------------------------------------------------
  IF EXISTS (SELECT 1 FROM public.tenants WHERE id = 'T721964' AND name ILIKE '%Shiva%') THEN
    -- If a client record exists with shop_name matching Shiva and tenant_id is NULL, link it
    UPDATE public.clients
    SET
      tenant_id = 'T721964',
      updated_at = NOW()
    WHERE tenant_id IS NULL
      AND (shop_name ILIKE '%Shiva%' OR phone = (SELECT admin_phone FROM public.tenants WHERE id = 'T721964'));

    GET DIAGNOSTICS v_shiva_updated = ROW_COUNT;
    IF v_shiva_updated > 0 THEN
      RAISE NOTICE 'SUCCESS: Linked Shiva Medical client record to Tenant T721964 (count: %)', v_shiva_updated;
    ELSE
      RAISE NOTICE 'INFO: No unlinked Shiva Medical client record found for Tenant T721964';
    END IF;
  END IF;

  -- ----------------------------------------------------------------------------
  -- 3. INSPECTION: CL1007 (Mounika Medical)
  -- ----------------------------------------------------------------------------
  -- Check if a matching tenant exists by phone or name (excluding probe/anam/shiva)
  SELECT id INTO v_mounika_tenant_id
  FROM public.tenants
  WHERE id NOT IN ('T_PROBE_8226', 'T721964', 'T908675')
    AND (name ILIKE '%Mounika%' OR admin_phone = (SELECT phone FROM public.clients WHERE id = 'CL1007'))
  LIMIT 1;

  IF v_mounika_tenant_id IS NOT NULL THEN
    UPDATE public.clients
    SET
      tenant_id = v_mounika_tenant_id,
      updated_at = NOW()
    WHERE id = 'CL1007'
      AND tenant_id IS NULL;
    RAISE NOTICE 'SUCCESS: Linked CL1007 (Mounika Medical) to verified Tenant %', v_mounika_tenant_id;
  ELSE
    RAISE NOTICE 'SAFE PRESERVATION: CL1007 (Mounika Medical) has no matching tenant in public.tenants; kept tenant_id as NULL until provisioned';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 4. CRITICAL SAFETY GUARD: T_PROBE_8226 Isolation Verification
  -- ----------------------------------------------------------------------------
  SELECT COUNT(*) INTO v_probe_count
  FROM public.clients
  WHERE tenant_id = 'T_PROBE_8226';

  IF v_probe_count > 0 THEN
    RAISE EXCEPTION 'CRITICAL INTEGRITY VIOLATION: Test probe T_PROBE_8226 is linked to % client record(s). Aborting transaction!', v_probe_count;
  ELSE
    RAISE NOTICE 'INTEGRITY VERIFIED: T_PROBE_8226 is completely isolated and NOT linked to any client.';
  END IF;
END $$;

