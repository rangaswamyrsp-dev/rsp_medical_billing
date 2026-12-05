-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/033_tenant_medicine_types.sql
-- Phase 3: Medicine Target Types Management (Tenant-Isolated)
-- Depends On: 001_admin_identity_functions.sql, 015_medicines_tenant_rls.sql,
--             025_advanced_medicine_catalogue.sql, 20261023_storage_management.sql
-- Safety Guarantees:
--   1. Does NOT drop, truncate, or modify existing medicines, batches, or storage_rules.
--   2. Keeps global public.master_medicine_types separate and untouched.
--   3. Enforces tenant isolation via strict Supabase RLS (`is_admin()` / `is_authorized_tenant_user`).
--   4. Prevents deletion of predefined defaults or any type referenced by medicines or rules.
-- ==============================================================================

BEGIN;

-- 1. Canonical Medicine Type Name Normalizer
CREATE OR REPLACE FUNCTION public.fn_normalize_medicine_type_name(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT UPPER(REGEXP_REPLACE(BTRIM(COALESCE(p_name, '')), '[^A-Za-z0-9]+', '', 'g'));
$$;

REVOKE ALL ON FUNCTION public.fn_normalize_medicine_type_name(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_normalize_medicine_type_name(TEXT) TO authenticated, service_role;

-- 2. Tenant-Scoped Medicine Target Types Table
CREATE TABLE IF NOT EXISTS public.tenant_medicine_types (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'General Products',
  description     TEXT,
  is_default      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  master_type_id  UUID REFERENCES public.master_medicine_types(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

  CONSTRAINT chk_tenant_medicine_type_name_nonempty CHECK (BTRIM(name) <> ''),
  CONSTRAINT chk_tenant_medicine_type_norm_nonempty CHECK (BTRIM(normalized_name) <> ''),
  CONSTRAINT uq_tenant_medicine_type_norm UNIQUE (tenant_id, normalized_name)
);

CREATE INDEX IF NOT EXISTS idx_tenant_medicine_types_tenant_active
  ON public.tenant_medicine_types (tenant_id, is_active, name);

CREATE INDEX IF NOT EXISTS idx_tenant_medicine_types_category
  ON public.tenant_medicine_types (tenant_id, category);

-- 3. Auto-normalize Name & Protect Updated Timestamp Trigger
CREATE OR REPLACE FUNCTION public.fn_trg_tenant_medicine_types_normalize()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.name := REGEXP_REPLACE(BTRIM(COALESCE(NEW.name, '')), '\s+', ' ', 'g');
  IF NEW.name = '' THEN
    RAISE EXCEPTION 'Medicine type name cannot be blank.';
  END IF;

  NEW.normalized_name := public.fn_normalize_medicine_type_name(NEW.name);
  IF NEW.normalized_name = '' THEN
    RAISE EXCEPTION 'Medicine type name must contain alphanumeric characters.';
  END IF;

  NEW.category := COALESCE(NULLIF(BTRIM(NEW.category), ''), 'General Products');

  IF TG_OP = 'UPDATE' THEN
    IF OLD.tenant_id IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Cannot move medicine type between tenants.';
    END IF;
    NEW.updated_at := clock_timestamp();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenant_medicine_types_normalize ON public.tenant_medicine_types;
CREATE TRIGGER trg_tenant_medicine_types_normalize
  BEFORE INSERT OR UPDATE ON public.tenant_medicine_types
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_trg_tenant_medicine_types_normalize();

-- 4. Prevent Deletion When Type Is Default Or Referenced By Medicines / Rules / Assignments
CREATE OR REPLACE FUNCTION public.fn_trg_tenant_medicine_types_protect_in_use()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_used_by_med BOOLEAN := FALSE;
  v_used_by_rule BOOLEAN := FALSE;
  v_used_by_assign BOOLEAN := FALSE;
BEGIN
  IF OLD.is_default IS TRUE THEN
    RAISE EXCEPTION 'Predefined medicine type "%" cannot be deleted. Disable/archive it instead.', OLD.name;
  END IF;

  IF to_regclass('public.medicines') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.medicines m
      WHERE m.tenant_id = OLD.tenant_id
        AND (
          public.fn_normalize_medicine_type_name(COALESCE(to_jsonb(m) ->> 'type', m.units, '')) = OLD.normalized_name
          OR public.fn_normalize_medicine_type_name(m.units) = OLD.normalized_name
        )
    ) INTO v_used_by_med;
  END IF;

  IF to_regclass('public.storage_rules') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.storage_rules sr
      WHERE sr.tenant_id = OLD.tenant_id
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(sr.medicine_types, '[]'::jsonb)) elem
          WHERE public.fn_normalize_medicine_type_name(elem) = OLD.normalized_name
        )
    ) INTO v_used_by_rule;
  END IF;

  IF to_regclass('public.medicine_storage_assignments') IS NOT NULL THEN
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM public.medicine_storage_assignments a WHERE a.tenant_id = $1 AND public.fn_normalize_medicine_type_name(COALESCE(to_jsonb(a) ->> ''medicine_type'', '''')) = $2)'
    )
    INTO v_used_by_assign
    USING OLD.tenant_id, OLD.normalized_name;
  END IF;

  IF v_used_by_med OR v_used_by_rule OR v_used_by_assign THEN
    RAISE EXCEPTION 'Cannot delete medicine type "%": it is currently used by medicines, rack rules, or assignments. Disable/archive it instead.', OLD.name;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenant_medicine_types_protect_in_use ON public.tenant_medicine_types;
CREATE TRIGGER trg_tenant_medicine_types_protect_in_use
  BEFORE DELETE ON public.tenant_medicine_types
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_trg_tenant_medicine_types_protect_in_use();

-- 5. Safe Per-Tenant Seed Helper (Preserves Existing Custom & Disabled Types)
CREATE OR REPLACE FUNCTION public._seed_tenant_medicine_types_internal(p_tenant_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_tenant TEXT := BTRIM(COALESCE(p_tenant_id, ''));
  v_inserted INTEGER := 0;
  v_extra INTEGER := 0;
BEGIN
  IF v_clean_tenant = '' OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = v_clean_tenant) THEN
    RETURN 0;
  END IF;

  WITH defaults (name, category, description) AS (
    VALUES
      ('Tablet',           'Solid Oral',        'Standard solid tablet formulations'),
      ('Capsule',          'Solid Oral',        'Hard/soft gelatin capsule formulations'),
      ('Syrup',            'Liquids & Syrups',  'Oral liquid syrups and elixirs'),
      ('Liquid',           'Liquids & Syrups',  'Oral or external liquid solutions'),
      ('Suspension',       'Liquids & Syrups',  'Oral liquid suspensions'),
      ('Drops',            'Drops & Eye/Ear',   'Ophthalmic, ear, nasal, and pediatric drops'),
      ('Injection',        'Injectables',       'Sterile parenteral injections'),
      ('Ampoule',          'Injectables',       'Single-dose glass ampoules'),
      ('Vial',             'Injectables',       'Injectable sterile vials'),
      ('Powder',           'Powders',           'Sachets, dusting, and reconstitutable powders'),
      ('Ointment',         'Topicals',          'Semi-solid topical ointments'),
      ('Cream',            'Topicals',          'Topical medicinal creams'),
      ('Gel',              'Topicals',          'Topical medicated gels'),
      ('Unit',             'General Medical',   'Individually billed units and surgicals'),
      ('Baby Products',    'Baby Care',         'Pediatric, diaper, and baby care products'),
      ('Face Wash',        'Personal Care',     'Dermatological cleansers and face washes'),
      ('General Products', 'General Products',  'General pharmacy & OTC wellness items')
  )
  INSERT INTO public.tenant_medicine_types (
    tenant_id,
    name,
    normalized_name,
    category,
    description,
    is_default,
    is_active,
    master_type_id
  )
  SELECT
    v_clean_tenant,
    d.name,
    public.fn_normalize_medicine_type_name(d.name),
    d.category,
    d.description,
    TRUE,
    TRUE,
    m.id
  FROM defaults d
  LEFT JOIN public.master_medicine_types m
    ON public.fn_normalize_medicine_type_name(m.name) = public.fn_normalize_medicine_type_name(d.name)
  ON CONFLICT (tenant_id, normalized_name) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- Also pull any extra global types from public.master_medicine_types if present
  IF to_regclass('public.master_medicine_types') IS NOT NULL THEN
    INSERT INTO public.tenant_medicine_types (
      tenant_id,
      name,
      normalized_name,
      category,
      description,
      is_default,
      is_active,
      master_type_id
    )
    SELECT
      v_clean_tenant,
      BTRIM(m.name),
      public.fn_normalize_medicine_type_name(m.name),
      'General Products',
      m.description,
      TRUE,
      TRUE,
      m.id
    FROM public.master_medicine_types m
    WHERE BTRIM(COALESCE(m.name, '')) <> ''
    ON CONFLICT (tenant_id, normalized_name) DO NOTHING;

    GET DIAGNOSTICS v_extra = ROW_COUNT;
    v_inserted := v_inserted + v_extra;
  END IF;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public._seed_tenant_medicine_types_internal(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._seed_tenant_medicine_types_internal(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_seed_tenant_medicine_types(p_tenant_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_tenant TEXT := BTRIM(COALESCE(p_tenant_id, ''));
  v_uid UUID := auth.uid();
  v_jwt_role TEXT := LOWER(BTRIM(COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '')));
BEGIN
  IF v_clean_tenant = '' THEN
    RAISE EXCEPTION 'Tenant ID is required.';
  END IF;

  IF v_jwt_role <> 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Authentication required.';
    END IF;
    IF NOT public.is_admin()
       AND NOT public.is_authorized_tenant_user(v_clean_tenant, ARRAY['Admin', 'Manager', 'Pharmacist']) THEN
      RAISE EXCEPTION 'Unauthorized: You cannot manage medicine types for tenant %.', v_clean_tenant;
    END IF;
  END IF;

  RETURN public._seed_tenant_medicine_types_internal(v_clean_tenant);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_seed_tenant_medicine_types(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_seed_tenant_medicine_types(TEXT) TO authenticated, service_role;

-- 6. Strict Tenant-Isolated RLS Policies & Grants
ALTER TABLE public.tenant_medicine_types ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tenant_medicine_types FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tenant_medicine_types TO authenticated, service_role;

DROP POLICY IF EXISTS tenant_medicine_types_superadmin_all ON public.tenant_medicine_types;
DROP POLICY IF EXISTS tenant_medicine_types_tenant_select ON public.tenant_medicine_types;
DROP POLICY IF EXISTS tenant_medicine_types_tenant_insert ON public.tenant_medicine_types;
DROP POLICY IF EXISTS tenant_medicine_types_tenant_update ON public.tenant_medicine_types;
DROP POLICY IF EXISTS tenant_medicine_types_tenant_delete ON public.tenant_medicine_types;

CREATE POLICY tenant_medicine_types_superadmin_all
  ON public.tenant_medicine_types
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY tenant_medicine_types_tenant_select
  ON public.tenant_medicine_types
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_tenant_user(
      tenant_id,
      ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
    )
  );

CREATE POLICY tenant_medicine_types_tenant_insert
  ON public.tenant_medicine_types
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_authorized_tenant_user(
      tenant_id,
      ARRAY['Admin', 'Manager', 'Pharmacist']
    )
  );

CREATE POLICY tenant_medicine_types_tenant_update
  ON public.tenant_medicine_types
  FOR UPDATE
  TO authenticated
  USING (
    public.is_authorized_tenant_user(
      tenant_id,
      ARRAY['Admin', 'Manager', 'Pharmacist']
    )
  )
  WITH CHECK (
    public.is_authorized_tenant_user(
      tenant_id,
      ARRAY['Admin', 'Manager', 'Pharmacist']
    )
  );

CREATE POLICY tenant_medicine_types_tenant_delete
  ON public.tenant_medicine_types
  FOR DELETE
  TO authenticated
  USING (
    public.is_authorized_tenant_user(
      tenant_id,
      ARRAY['Admin', 'Manager', 'Pharmacist']
    )
  );

-- 7. Non-Destructive Backfill for Existing Tenants
DO $$
DECLARE
  v_tid TEXT;
BEGIN
  FOR v_tid IN SELECT id FROM public.tenants LOOP
    PERFORM public._seed_tenant_medicine_types_internal(v_tid);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
