
-- =============================================================================
-- RSP MEDIBILL
-- MIGRATION 025: ADVANCED GLOBAL MEDICINE CATALOGUE & MASTER DATA
--
-- IMPORTANT:
-- 1. This migration does NOT reset or delete existing catalogue records.
-- 2. Reset happens ONLY when Super Admin explicitly calls the reset RPC.
-- 3. Existing shop inventory, billing, sales, purchases and stock adjustments
--    are not modified by this migration.
-- 4. Audit logging uses the verified existing audit_logs schema.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. MASTER DATA TABLES
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.master_companies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    code TEXT,
    country TEXT DEFAULT 'India',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.master_medicine_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.master_dosage_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.master_strength_units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    symbol TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 2. MASTER DATA INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_master_companies_name
ON public.master_companies(name);

CREATE INDEX IF NOT EXISTS idx_master_medicine_types_name
ON public.master_medicine_types(name);

CREATE INDEX IF NOT EXISTS idx_master_dosage_forms_name
ON public.master_dosage_forms(name);

CREATE INDEX IF NOT EXISTS idx_master_strength_units_name
ON public.master_strength_units(name);

-- =============================================================================
-- 3. MASTER DATA SECURITY AND RLS
-- =============================================================================

ALTER TABLE public.master_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_medicine_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_dosage_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_strength_units ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.master_companies FROM PUBLIC, anon;
REVOKE ALL ON public.master_medicine_types FROM PUBLIC, anon;
REVOKE ALL ON public.master_dosage_forms FROM PUBLIC, anon;
REVOKE ALL ON public.master_strength_units FROM PUBLIC, anon;

-- Remove policies created by this migration previously.

DROP POLICY IF EXISTS master_companies_admin_all
ON public.master_companies;

DROP POLICY IF EXISTS master_companies_auth_select
ON public.master_companies;

DROP POLICY IF EXISTS master_medicine_types_admin_all
ON public.master_medicine_types;

DROP POLICY IF EXISTS master_medicine_types_auth_select
ON public.master_medicine_types;

DROP POLICY IF EXISTS master_dosage_forms_admin_all
ON public.master_dosage_forms;

DROP POLICY IF EXISTS master_dosage_forms_auth_select
ON public.master_dosage_forms;

DROP POLICY IF EXISTS master_strength_units_admin_all
ON public.master_strength_units;

DROP POLICY IF EXISTS master_strength_units_auth_select
ON public.master_strength_units;

-- Super Admin full access.

CREATE POLICY master_companies_admin_all
ON public.master_companies
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY master_medicine_types_admin_all
ON public.master_medicine_types
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY master_dosage_forms_admin_all
ON public.master_dosage_forms
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY master_strength_units_admin_all
ON public.master_strength_units
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Authenticated shop users can read only.

CREATE POLICY master_companies_auth_select
ON public.master_companies
FOR SELECT
TO authenticated
USING (TRUE);

CREATE POLICY master_medicine_types_auth_select
ON public.master_medicine_types
FOR SELECT
TO authenticated
USING (TRUE);

CREATE POLICY master_dosage_forms_auth_select
ON public.master_dosage_forms
FOR SELECT
TO authenticated
USING (TRUE);

CREATE POLICY master_strength_units_auth_select
ON public.master_strength_units
FOR SELECT
TO authenticated
USING (TRUE);

-- SQL privileges. RLS controls which authenticated users can write.

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.master_companies
TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.master_medicine_types
TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.master_dosage_forms
TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON public.master_strength_units
TO authenticated, service_role;

-- =============================================================================
-- 4. RESET GLOBAL MEDICINE CATALOGUE RPC
-- =============================================================================
-- This function only deletes medicine_catalogue rows.
-- It does NOT execute automatically during this migration.
-- Audit failure causes the function transaction to roll back.

CREATE OR REPLACE FUNCTION public.fn_reset_medicine_catalogue(
    p_confirmation_phrase TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_uid UUID;
    v_caller_email TEXT;
    v_deleted_count BIGINT := 0;
    v_audit_id TEXT;
    v_reset_time TIMESTAMPTZ := NOW();
BEGIN

    -- Verify Super Admin authorization.

    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Unauthorized: Super Admin access required.'
        );
    END IF;

    -- Exact confirmation phrase required.

    IF p_confirmation_phrase IS DISTINCT FROM
       'RESET MEDICINE CATALOGUE' THEN

        RETURN jsonb_build_object(
            'success', FALSE,
            'error', 'Invalid confirmation phrase.'
        );
    END IF;

    v_caller_uid := auth.uid();

    SELECT email
    INTO v_caller_email
    FROM auth.users
    WHERE id = v_caller_uid;

    -- Count all catalogue records before deletion.

    SELECT COUNT(*)
    INTO v_deleted_count
    FROM public.medicine_catalogue;

    -- Delete ONLY global medicine catalogue records.
    -- Explicit WHERE clause ensures compatibility with PostgreSQL safeupdate policies.

    DELETE FROM public.medicine_catalogue
    WHERE medicine_id IS NOT NULL;

    -- Generate unique audit identifier.

    v_audit_id :=
        'AUD-CAT-RESET-' ||
        TO_CHAR(v_reset_time, 'YYYYMMDDHH24MISS') ||
        '-' ||
        SUBSTRING(gen_random_uuid()::TEXT FROM 1 FOR 8);

    -- Mandatory audit log.
    -- Do not remove this INSERT.
    -- If it fails, the DELETE above is rolled back.

    INSERT INTO public.audit_logs (
        id,
        tenant_id,
        actor,
        action,
        module,
        target,
        detail,
        created_at
    )
    VALUES (
        v_audit_id,
        'SYSTEM',
        COALESCE(v_caller_email, 'Super Admin'),
        'catalogue.reset_all',
        'medicine_catalogue',
        'ALL',
        jsonb_build_object(
            'deleted_records', v_deleted_count,
            'action', 'RESET_ENTIRE_CATALOGUE',
            'performed_by', v_caller_uid,
            'timestamp', v_reset_time
        )::TEXT,
        v_reset_time
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'message', 'Medicine catalogue reset successfully.',
        'deleted_count', v_deleted_count,
        'reset_at', v_reset_time
    );

END;
$$;

REVOKE ALL
ON FUNCTION public.fn_reset_medicine_catalogue(TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.fn_reset_medicine_catalogue(TEXT)
TO authenticated, service_role;

-- =============================================================================
-- 5. DYNAMIC CATALOGUE FILTER OPTIONS RPC
-- =============================================================================
-- All catalogue filter options come from database records.
-- Inactive and deleted catalogue records are excluded.
-- Master tables are included where applicable.

CREATE OR REPLACE FUNCTION public.fn_get_catalogue_filter_options()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_companies JSONB;
    v_types JSONB;
    v_dosage_forms JSONB;
    v_classifications JSONB;
    v_manufacturers JSONB;
    v_strengths JSONB;
    v_pack_sizes JSONB;
    v_pack_units JSONB;
    v_marketing_companies JSONB;
BEGIN

    -- 1. Companies

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_companies
    FROM (
        SELECT company_name AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND company_name IS NOT NULL
          AND TRIM(company_name) <> ''

        UNION

        SELECT name AS val
        FROM public.master_companies
        WHERE name IS NOT NULL
          AND TRIM(name) <> ''
    ) c;

    -- 2. Medicine Types

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_types
    FROM (
        SELECT types AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND types IS NOT NULL
          AND TRIM(types) <> ''

        UNION

        SELECT name AS val
        FROM public.master_medicine_types
        WHERE name IS NOT NULL
          AND TRIM(name) <> ''
    ) t;

    -- 3. Dosage Forms

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_dosage_forms
    FROM (
        SELECT dosage_form AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND dosage_form IS NOT NULL
          AND TRIM(dosage_form) <> ''

        UNION

        SELECT name AS val
        FROM public.master_dosage_forms
        WHERE name IS NOT NULL
          AND TRIM(name) <> ''
    ) d;

    -- 4. Ethical / Generic Classification

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_classifications
    FROM (
        SELECT ethical_generic_classification AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND ethical_generic_classification IS NOT NULL
          AND TRIM(ethical_generic_classification) <> ''
    ) cl;

    -- 5. Manufacturers

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_manufacturers
    FROM (
        SELECT manufacturer AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND manufacturer IS NOT NULL
          AND TRIM(manufacturer) <> ''
    ) m;

    -- 6. Strengths

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_strengths
    FROM (
        SELECT strength AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND strength IS NOT NULL
          AND TRIM(strength) <> ''
    ) s;

    -- 7. Pack Sizes

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_pack_sizes
    FROM (
        SELECT pack_size AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND pack_size IS NOT NULL
          AND TRIM(pack_size) <> ''
    ) ps;

    -- 8. Pack Units

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_pack_units
    FROM (
        SELECT pack_unit AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND pack_unit IS NOT NULL
          AND TRIM(pack_unit) <> ''

        UNION

        SELECT symbol AS val
        FROM public.master_strength_units
        WHERE symbol IS NOT NULL
          AND TRIM(symbol) <> ''

        UNION

        SELECT name AS val
        FROM public.master_strength_units
        WHERE name IS NOT NULL
          AND TRIM(name) <> ''
    ) pu;

    -- 9. Marketing Companies

    SELECT jsonb_agg(DISTINCT val ORDER BY val)
    INTO v_marketing_companies
    FROM (
        SELECT marketing_company AS val
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND marketing_company IS NOT NULL
          AND TRIM(marketing_company) <> ''
    ) mc;

    RETURN jsonb_build_object(
        'companies', COALESCE(v_companies, '[]'::JSONB),
        'types', COALESCE(v_types, '[]'::JSONB),
        'dosage_forms', COALESCE(v_dosage_forms, '[]'::JSONB),
        'classifications', COALESCE(v_classifications, '[]'::JSONB),
        'manufacturers', COALESCE(v_manufacturers, '[]'::JSONB),
        'strengths', COALESCE(v_strengths, '[]'::JSONB),
        'pack_sizes', COALESCE(v_pack_sizes, '[]'::JSONB),
        'pack_units', COALESCE(v_pack_units, '[]'::JSONB),
        'marketing_companies', COALESCE(v_marketing_companies, '[]'::JSONB)
    );

END;
$$;

REVOKE ALL
ON FUNCTION public.fn_get_catalogue_filter_options()
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.fn_get_catalogue_filter_options()
TO authenticated, service_role;

-- =============================================================================
-- 6. MEDICINE SEARCH ENGINE RPC
-- =============================================================================
-- Searches:
-- Brand, Composition, Company, Manufacturer, Strength, Dosage Form.
-- Only active and non-deleted catalogue records are returned.

CREATE OR REPLACE FUNCTION public.fn_search_medicine_catalogue(
    p_query TEXT,
    p_limit INT DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_results JSONB;
    v_term TEXT;
    v_safe_limit INT;
BEGIN

    IF p_query IS NULL OR TRIM(p_query) = '' THEN
        RETURN '[]'::JSONB;
    END IF;

    v_term := '%' || TRIM(p_query) || '%';

    v_safe_limit :=
        LEAST(
            GREATEST(COALESCE(p_limit, 15), 1),
            50
        );

    SELECT jsonb_agg(row_to_json(r))
    INTO v_results
    FROM (
        SELECT
            medicine_id,
            company_name,
            brand_name,
            types,
            drug_composition,
            strength,
            dosage_form,
            ethical_generic_classification,
            pack_size,
            pack_unit,
            manufacturer,
            marketing_company,
            source_url,
            image_link
        FROM public.medicine_catalogue
        WHERE is_deleted IS FALSE
          AND is_active IS TRUE
          AND (
              brand_name ILIKE v_term
              OR drug_composition ILIKE v_term
              OR company_name ILIKE v_term
              OR manufacturer ILIKE v_term
              OR strength ILIKE v_term
              OR dosage_form ILIKE v_term
          )
        ORDER BY
            CASE
                WHEN brand_name ILIKE TRIM(p_query) || '%'
                THEN 1
                ELSE 2
            END,
            brand_name ASC
        LIMIT v_safe_limit
    ) r;

    RETURN COALESCE(v_results, '[]'::JSONB);

END;
$$;

REVOKE ALL
ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT)
TO authenticated, service_role;

-- =============================================================================
-- 7. END OF MIGRATION
-- =============================================================================

COMMIT;

-- =============================================================================
-- END: RSP MEDIBILL MIGRATION 025
-- =============================================================================
