-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/032_atomic_tenant_operational_data_reset.sql
-- Depends On: 001_admin_identity_functions.sql, 015_medicines_tenant_rls.sql,
--             021_employee_supabase_auth.sql, 023_stock_adjustments_and_audit.sql,
--             028_shop_data_entry_settings.sql, 029_medicine_unique_id_and_batch_barcodes.sql,
--             20261023_storage_management.sql
-- Purpose:
--   1. Creates public.fn_reset_tenant_operational_data(p_tenant_id TEXT, p_confirmation TEXT)
--      matching the Backup & Restore frontend RPC contract.
--   2. Atomically deletes ALL operational data for ONLY the authorized tenant in
--      strict child-first foreign-key order inside a single transaction.
--   3. Preserves:
--      - Tenant identity & shop profile (tenants, clients, gst_profiles)
--      - Shop login accounts & auth access (auth.users, profiles, linked login employees)
--      - Subscription & plan configuration
--      - Shop settings & configurations (shop_data_entry_settings, storage_settings, storage_rules)
--      - Global Medicine Catalogue & master reference data (medicine_catalogue, master_*)
--   4. Refreshes PostgREST schema cache via NOTIFY pgrst, 'reload schema'.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.fn_reset_tenant_operational_data(
  p_tenant_id TEXT,
  p_confirmation TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_conf TEXT := TRIM(COALESCE(p_confirmation, ''));
  v_uid UUID := auth.uid();
  v_jwt_claims JSONB := '{}'::JSONB;
  v_jwt_role TEXT := '';
  v_jwt_tenant TEXT := NULL;
  v_db_role TEXT := LOWER(COALESCE(NULLIF(BTRIM(current_setting('role', true)), ''), ''));
  v_is_superadmin BOOLEAN := FALSE;
  v_actor_name TEXT := 'Shop Admin';
  v_actor_role TEXT := 'admin';
  v_counts JSONB := '{}'::JSONB;
  v_total_deleted BIGINT := 0;
  v_row_count BIGINT := 0;
  v_tbl TEXT;
  v_rules_count INT := 0;
  v_storage_settings_ok BOOLEAN := FALSE;
  v_shop_entry_ok BOOLEAN := FALSE;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_operational_tables TEXT[] := ARRAY[
    'sale_items',
    'sales_return_items',
    'sales_returns',
    'loan_transactions',
    'loans',
    'sales',
    'purchase_return_items',
    'purchase_returns',
    'purchase_items',
    'purchases',
    'storage_movements',
    'stock_adjustments',
    'medicine_barcodes',
    'medicines',
    'tenant_medicine_masters',
    'tenant_sequences',
    'medicine_catalogue_requests',
    'attendance',
    'salary_payments',
    'customers',
    'suppliers',
    'finance_entries',
    'audit_logs'
  ];
BEGIN
  -- ── 1. Validate Inputs & Reject Probe / Fallback IDs ─────────────────────────
  IF v_tenant = '' OR v_tenant = 'T001' OR UPPER(v_tenant) LIKE 'T\_PROBE%' ESCAPE '\' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Invalid shop tenant ID. Operational reset aborted.'
    );
  END IF;

  IF v_conf <> 'DELETE' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Confirmation phrase "DELETE" (case-sensitive) is required.'
    );
  END IF;

  -- Verify tenant exists in public.tenants
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = v_tenant) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Target shop tenant does not exist.'
    );
  END IF;

  -- ── 2. Strict Supabase JWT Authentication & Server-Side Authorization ────────
  -- IMPORTANT: Inside a SECURITY DEFINER function, PostgreSQL `current_user` always
  -- evaluates to the function owner (e.g. `postgres`). NEVER inspect `current_user`
  -- to skip authorization; ALWAYS validate Supabase JWT context & `auth.uid()`.
  BEGIN
    v_jwt_claims := COALESCE(
      NULLIF(BTRIM(current_setting('request.jwt.claims', true)), '')::JSONB,
      '{}'::JSONB
    );
  EXCEPTION WHEN OTHERS THEN
    v_jwt_claims := '{}'::JSONB;
  END;

  v_jwt_role := LOWER(BTRIM(COALESCE(
    NULLIF(v_jwt_claims ->> 'role', ''),
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    ''
  )));
  v_jwt_tenant := NULLIF(BTRIM(COALESCE(v_jwt_claims -> 'app_metadata' ->> 'tenant_id', '')), '');

  -- Fail closed for unauthenticated, anon, or unrecognized JWT role contexts
  IF v_jwt_role = '' OR v_jwt_role = 'anon' OR v_jwt_role NOT IN ('authenticated', 'service_role') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Authentication required: valid Supabase JWT context is required to reset operational data.'
    );
  END IF;

  IF v_jwt_role = 'service_role' THEN
    -- Trusted server-side operations (e.g. Edge Functions using verified service_role JWT).
    -- Never allow an authenticated or anon Postgres connection role to enter service_role path.
    IF v_db_role IN ('authenticated', 'anon') THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Unauthorized: service_role JWT claim rejected under non-service database role.'
      );
    END IF;

    -- If a user subject (`auth.uid()`) is also present on the token, still enforce user scope.
    IF v_uid IS NOT NULL THEN
      v_is_superadmin := public.is_admin();
      IF NOT v_is_superadmin THEN
        IF v_jwt_tenant IS NOT NULL AND v_jwt_tenant <> v_tenant THEN
          RETURN jsonb_build_object(
            'success', false,
            'error', 'Unauthorized: Target shop tenant does not match authenticated user tenant scope.'
          );
        END IF;
        IF NOT public.is_authorized_tenant_user(v_tenant, ARRAY['Admin']) THEN
          RETURN jsonb_build_object(
            'success', false,
            'error', 'Unauthorized: Only an active Shop Admin of this exact store or Super Admin may reset operational data.'
          );
        END IF;
      END IF;
      SELECT COALESCE(NULLIF(TRIM(name), ''), CASE WHEN v_is_superadmin THEN 'Super Admin' ELSE 'Shop Admin' END)
      INTO v_actor_name
      FROM public.profiles
      WHERE id = v_uid
      LIMIT 1;
      v_actor_name := COALESCE(v_actor_name, CASE WHEN v_is_superadmin THEN 'Super Admin' ELSE 'Shop Admin' END);
    ELSE
      v_actor_name := 'System Service Role';
      v_actor_role := 'service_role';
    END IF;
  ELSE
    -- Authenticated RPC path: ALWAYS require verified auth.uid() and exact tenant authorization.
    IF v_uid IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Authentication required to reset shop operational data.'
      );
    END IF;

    v_is_superadmin := public.is_admin();

    IF NOT v_is_superadmin THEN
      IF v_jwt_tenant IS NOT NULL AND v_jwt_tenant <> v_tenant THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Unauthorized: Target shop tenant does not match authenticated user tenant scope.'
        );
      END IF;

      IF NOT public.is_authorized_tenant_user(v_tenant, ARRAY['Admin']) THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Unauthorized: Only an active Shop Admin of this exact store or Super Admin may reset operational data.'
        );
      END IF;
    END IF;

    SELECT COALESCE(NULLIF(TRIM(name), ''), CASE WHEN v_is_superadmin THEN 'Super Admin' ELSE 'Shop Admin' END)
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_uid
    LIMIT 1;
    v_actor_name := COALESCE(v_actor_name, CASE WHEN v_is_superadmin THEN 'Super Admin' ELSE 'Shop Admin' END);
  END IF;

  -- Serialize concurrent reset calls for the same tenant
  PERFORM pg_advisory_xact_lock(hashtext('tenant_op_reset:' || v_tenant));

  -- ── 3. Child-First Tenant-Scoped Operational Deletions ───────────────────────
  -- All deletions are strictly parameterized WHERE tenant_id = $1 inside this single tx.
  -- Notice ordering:
  --   * medicine_barcodes -> medicines -> tenant_medicine_masters -> tenant_sequences
  --     (respects any FK from medicines.medicine_master_id to tenant_medicine_masters)
  --   * sale_items -> sales_return_items -> sales_returns -> loan_transactions -> loans -> sales -> customers
  --   * purchase_return_items -> purchase_returns -> purchase_items -> purchases -> suppliers
  --   * attendance -> salary_payments (precedes operational employee cleanup)
  FOREACH v_tbl IN ARRAY v_operational_tables LOOP
    v_row_count := 0;
    IF to_regclass('public.' || v_tbl) IS NOT NULL
       AND EXISTS (
         SELECT 1
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = v_tbl
           AND column_name = 'tenant_id'
       ) THEN
      EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1', v_tbl) USING v_tenant;
      GET DIAGNOSTICS v_row_count = ROW_COUNT;
    END IF;
    v_counts := v_counts || jsonb_build_object(v_tbl, v_row_count);
    v_total_deleted := v_total_deleted + v_row_count;
  END LOOP;

  -- Delete ONLY standalone operational employee records NOT linked to any login profile
  -- (preserves ALL employees linked via auth_user_id, profile_id, or ANY profiles.employee_id,
  --  including inactive profiles, so Shop Staff accounts and profile FKs stay intact).
  v_row_count := 0;
  IF to_regclass('public.employees') IS NOT NULL THEN
    DELETE FROM public.employees e
    WHERE e.tenant_id = v_tenant
      AND NULLIF(BTRIM(COALESCE(to_jsonb(e) ->> 'auth_user_id', '')), '') IS NULL
      AND NULLIF(BTRIM(COALESCE(to_jsonb(e) ->> 'profile_id', '')), '') IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.employee_id = e.id
      );
    GET DIAGNOSTICS v_row_count = ROW_COUNT;
  END IF;
  v_counts := v_counts || jsonb_build_object('employees', v_row_count);
  v_total_deleted := v_total_deleted + v_row_count;

  -- ── 4. Preserve & Ensure Default Shop Settings (Never Delete Configs) ───────
  IF to_regclass('public.storage_settings') IS NOT NULL THEN
    INSERT INTO public.storage_settings (
      tenant_id,
      auto_assignment_enabled,
      rack_count,
      usable_boxes_per_rack,
      reserved_positions_per_rack,
      rack_prefix,
      box_prefix,
      rack_pad,
      box_pad,
      numbering_strategy,
      capacity_mode,
      capacity_per_box,
      medicine_type_rule,
      applicable_medicine_types
    )
    VALUES (
      v_tenant,
      TRUE,
      5,
      20,
      1,
      'R',
      'B',
      2,
      3,
      'rack_box',
      'items_count',
      1,
      'tablets_only',
      '["Tablet", "Tablets", "TAB", "Tabs"]'::jsonb
    )
    ON CONFLICT (tenant_id) DO NOTHING;

    SELECT EXISTS (
      SELECT 1 FROM public.storage_settings WHERE tenant_id = v_tenant
    ) INTO v_storage_settings_ok;
  END IF;

  IF to_regclass('public.storage_rules') IS NOT NULL THEN
    SELECT COUNT(*) INTO v_rules_count
    FROM public.storage_rules
    WHERE tenant_id = v_tenant;

    -- Seed all 6 default Rack Management rules with globally unique tenant-scoped IDs only if none exist
    IF v_rules_count = 0 THEN
      INSERT INTO public.storage_rules (
        id, tenant_id, name, description, priority, status, storage_mode,
        medicine_types, companies, manufacturers, categories, classification,
        rack_prefix, starting_rack_number, rack_count, allow_additional_racks, rack_pad,
        box_prefix, box_pad, usable_boxes_per_rack,
        capacity_mode, capacity_limit,
        reserved_positions_enabled, reserved_positions_per_rack, reserved_placement,
        auto_assignment_enabled, manual_override_enabled
      )
      VALUES
        ('RULE-' || v_tenant || '-TAB', v_tenant, 'Tablets Storage (Rack + Box)', 'Standard rack and box storage for tablet medications.', 1, 'active', 'rack_box', '["Tablet","Tablets","TAB","Tabs"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', 'R', 1, 5, TRUE, 2, 'B', 3, 20, 'items_count', 6, TRUE, 1, 'end', TRUE, TRUE),
        ('RULE-' || v_tenant || '-CAP', v_tenant, 'Capsules (Box-only)', 'Sequential numbered box storage.', 2, 'active', 'box_only', '["Capsule","Capsules","CAP","Caps"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', '', 1, 1, FALSE, 1, 'Box-', 1, 50, 'items_count', 6, TRUE, 3, 'custom', TRUE, TRUE),
        ('RULE-' || v_tenant || '-SYR', v_tenant, 'Syrups & Liquids (Rack-only)', 'Shelf/rack-only storage for syrups and liquids.', 3, 'active', 'rack_only', '["Syrup","Liquid","Suspension"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', 'R-SYR', 1, 3, TRUE, 2, '', 1, 0, 'unlimited', 0, FALSE, 0, 'end', TRUE, TRUE),
        ('RULE-' || v_tenant || '-INJ', v_tenant, 'Injections & Ampoules (Rack + Box)', 'Organized storage for injection ampoules and vials.', 4, 'active', 'rack_box', '["Injection","Vial","Ampoule","INJ"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', 'R-INJ', 1, 3, TRUE, 2, 'B', 3, 15, 'items_count', 6, TRUE, 1, 'end', TRUE, TRUE),
        ('RULE-' || v_tenant || '-GEN', v_tenant, 'Creams & Ointments (Rack-only)', 'Open shelf placement for topical ointments and creams.', 5, 'active', 'rack_only', '["Ointment","Cream","Powder","Gel","General"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', 'R-GEN', 1, 2, TRUE, 2, '', 1, 0, 'unlimited', 0, FALSE, 0, 'end', TRUE, TRUE),
        ('RULE-' || v_tenant || '-DRP', v_tenant, 'Drops (Box-only)', 'Box-only storage for eye, ear, and nasal drops.', 6, 'active', 'box_only', '["Drops","Drop","Eye Drop","Ear Drop"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, '["ALL"]'::jsonb, 'all', '', 1, 1, FALSE, 1, 'Box-', 1, 35, 'items_count', 6, FALSE, 0, 'end', TRUE, TRUE)
      ON CONFLICT (id) DO NOTHING;

      SELECT COUNT(*) INTO v_rules_count
      FROM public.storage_rules
      WHERE tenant_id = v_tenant;
    END IF;
  END IF;

  IF to_regclass('public.shop_data_entry_settings') IS NOT NULL THEN
    INSERT INTO public.shop_data_entry_settings (tenant_id)
    VALUES (v_tenant)
    ON CONFLICT (tenant_id) DO NOTHING;

    SELECT EXISTS (
      SELECT 1 FROM public.shop_data_entry_settings WHERE tenant_id = v_tenant
    ) INTO v_shop_entry_ok;
  END IF;

  -- ── 5. Record Fresh Audit Trail Event for Completed Reset ────────────────────
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      id, tenant_id, actor, action, module, target, detail, created_at
    ) VALUES (
      'AUD-RST-' || REPLACE(gen_random_uuid()::TEXT, '-', ''),
      v_tenant,
      v_actor_name,
      'tenant.operational_reset',
      'Backup & Restore',
      v_tenant,
      jsonb_build_object(
        'total_deleted', v_total_deleted,
        'deleted_counts', v_counts
      )::TEXT,
      v_now
    );
  END IF;

  IF to_regclass('public.portal_audit_logs') IS NOT NULL THEN
    IF v_is_superadmin THEN
      v_actor_role := 'superadmin';
    END IF;
    INSERT INTO public.portal_audit_logs (
      id, actor_name, actor_role, action, entity_type, entity_id, previous_value, new_value, created_at
    ) VALUES (
      gen_random_uuid(),
      v_actor_name,
      v_actor_role,
      'TENANT_OPERATIONAL_DATA_RESET',
      'tenant',
      v_tenant,
      NULL,
      jsonb_build_object('total_deleted', v_total_deleted, 'deleted_counts', v_counts),
      v_now
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'tenant_id', v_tenant,
    'total_deleted', v_total_deleted,
    'deleted_counts', v_counts,
    'storage_settings_restored', v_storage_settings_ok,
    'storage_rules_reseeded', v_rules_count,
    'shop_data_settings_restored', v_shop_entry_ok,
    'reset_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reset_tenant_operational_data(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_reset_tenant_operational_data(TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
