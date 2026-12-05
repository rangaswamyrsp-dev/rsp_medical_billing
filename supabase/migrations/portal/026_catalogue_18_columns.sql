-- =============================================================================
-- MIGRATION 026: 18-COLUMN GLOBAL MEDICINE CATALOGUE SCHEMA EXTENSION
-- Project: RSP MediBill
-- Target Database: PostgreSQL (Supabase Production)
--
-- BUSINESS COLUMNS (Exact 18-column specification):
--   1. medicine_id                     (TEXT PRIMARY KEY)
--   2. brand_name                      (TEXT NOT NULL)
--   3. types                           (TEXT)
--   4. drug_composition                (TEXT)
--   5. strength                        (TEXT)
--   6. component_in_pack               (TEXT)
--   7. dosage_form                     (TEXT)
--   8. ethical_generic_classification  (TEXT)
--   9. prescription_requirement        (TEXT)
--  10. pack_size                       (TEXT)
--  11. pack_unit                       (TEXT)
--  12. mrp_inr                         (NUMERIC(12,2))
--  13. manufacturer                    (TEXT)
--  14. marketing_company               (TEXT)
--  15. therapeutic_class               (TEXT)
--  16. listing_status                  (TEXT)
--  17. source_url                      (TEXT NULL)
--  18. image_link                      (TEXT NULL)
--
-- NOTE:
--   - Legacy database column `company_name` is preserved in table for backwards
--     compatibility but removed from all active visible UI, forms, search,
--     filters, Excel templates and exports.
-- =============================================================================

BEGIN;

-- ── 1. Add 18-Column Extension Attributes to medicine_catalogue ──────────────

ALTER TABLE public.medicine_catalogue
  ADD COLUMN IF NOT EXISTS component_in_pack TEXT,
  ADD COLUMN IF NOT EXISTS prescription_requirement TEXT,
  ADD COLUMN IF NOT EXISTS mrp_inr NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS therapeutic_class TEXT,
  ADD COLUMN IF NOT EXISTS listing_status TEXT;

-- High-performance B-tree indexes for fast querying and filtering
CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_therapeutic_class
  ON public.medicine_catalogue(therapeutic_class);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_prescription
  ON public.medicine_catalogue(prescription_requirement);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_mrp
  ON public.medicine_catalogue(mrp_inr);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_listing_status
  ON public.medicine_catalogue(listing_status);

-- ── 2. Update Search RPC with 18 Columns & Company Name Removed ──────────────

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
BEGIN
  IF p_query IS NULL OR TRIM(p_query) = '' THEN
    RETURN '[]'::JSONB;
  END IF;

  v_term := '%' || TRIM(p_query) || '%';

  SELECT jsonb_agg(row_to_json(r)) INTO v_results
  FROM (
    SELECT
      medicine_id,
      brand_name,
      types,
      drug_composition,
      strength,
      component_in_pack,
      dosage_form,
      ethical_generic_classification,
      prescription_requirement,
      pack_size,
      pack_unit,
      mrp_inr,
      manufacturer,
      marketing_company,
      therapeutic_class,
      listing_status,
      source_url,
      image_link
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND (
        brand_name ILIKE v_term
        OR drug_composition ILIKE v_term
        OR strength ILIKE v_term
        OR dosage_form ILIKE v_term
        OR manufacturer ILIKE v_term
        OR marketing_company ILIKE v_term
        OR therapeutic_class ILIKE v_term
      )
    ORDER BY
      CASE WHEN brand_name ILIKE TRIM(p_query) || '%' THEN 1 ELSE 2 END,
      brand_name ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 15), 1), 50)
  ) r;

  RETURN COALESCE(v_results, '[]'::JSONB);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) TO authenticated, service_role;

-- ── 3. Update Dynamic Filter Options RPC (18-Column Attributes) ───────────────

CREATE OR REPLACE FUNCTION public.fn_get_catalogue_filter_options()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_types JSONB;
  v_dosage_forms JSONB;
  v_classifications JSONB;
  v_prescription_requirements JSONB;
  v_manufacturers JSONB;
  v_strengths JSONB;
  v_components_in_pack JSONB;
  v_pack_sizes JSONB;
  v_pack_units JSONB;
  v_therapeutic_classes JSONB;
  v_listing_statuses JSONB;
  v_marketing_companies JSONB;
BEGIN
  -- 1. Types
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_types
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
    WHERE name IS NOT NULL AND TRIM(name) <> ''
  ) t;

  -- 2. Dosage Forms
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_dosage_forms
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
    WHERE name IS NOT NULL AND TRIM(name) <> ''
  ) d;

  -- 3. Ethical / Generic Classifications
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_classifications
  FROM (
    SELECT ethical_generic_classification AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND ethical_generic_classification IS NOT NULL
      AND TRIM(ethical_generic_classification) <> ''
  ) cl;

  -- 4. Prescription Requirements (e.g. Rx, OTC, Schedule H, Schedule H1)
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_prescription_requirements
  FROM (
    SELECT prescription_requirement AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND prescription_requirement IS NOT NULL
      AND TRIM(prescription_requirement) <> ''
  ) pr;

  -- 5. Manufacturers
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_manufacturers
  FROM (
    SELECT manufacturer AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND manufacturer IS NOT NULL
      AND TRIM(manufacturer) <> ''
  ) m;

  -- 6. Strengths
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_strengths
  FROM (
    SELECT strength AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND strength IS NOT NULL
      AND TRIM(strength) <> ''
  ) s;

  -- 7. Components in Pack
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_components_in_pack
  FROM (
    SELECT component_in_pack AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND component_in_pack IS NOT NULL
      AND TRIM(component_in_pack) <> ''
  ) cp;

  -- 8. Pack Sizes
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_pack_sizes
  FROM (
    SELECT pack_size AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND pack_size IS NOT NULL
      AND TRIM(pack_size) <> ''
  ) ps;

  -- 9. Pack Units
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_pack_units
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
    WHERE symbol IS NOT NULL AND TRIM(symbol) <> ''
    UNION
    SELECT name AS val
    FROM public.master_strength_units
    WHERE name IS NOT NULL AND TRIM(name) <> ''
  ) pu;

  -- 10. Therapeutic Classes
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_therapeutic_classes
  FROM (
    SELECT therapeutic_class AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND therapeutic_class IS NOT NULL
      AND TRIM(therapeutic_class) <> ''
  ) tc;

  -- 11. Listing Statuses (e.g. Active, Discontinued)
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_listing_statuses
  FROM (
    SELECT listing_status AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND listing_status IS NOT NULL
      AND TRIM(listing_status) <> ''
  ) ls;

  -- 12. Marketing Companies
  SELECT jsonb_agg(DISTINCT val ORDER BY val) INTO v_marketing_companies
  FROM (
    SELECT marketing_company AS val
    FROM public.medicine_catalogue
    WHERE is_deleted IS FALSE
      AND is_active IS TRUE
      AND marketing_company IS NOT NULL
      AND TRIM(marketing_company) <> ''
  ) mc;

  RETURN jsonb_build_object(
    'types', COALESCE(v_types, '[]'::JSONB),
    'dosage_forms', COALESCE(v_dosage_forms, '[]'::JSONB),
    'classifications', COALESCE(v_classifications, '[]'::JSONB),
    'prescription_requirements', COALESCE(v_prescription_requirements, '[]'::JSONB),
    'manufacturers', COALESCE(v_manufacturers, '[]'::JSONB),
    'strengths', COALESCE(v_strengths, '[]'::JSONB),
    'components_in_pack', COALESCE(v_components_in_pack, '[]'::JSONB),
    'pack_sizes', COALESCE(v_pack_sizes, '[]'::JSONB),
    'pack_units', COALESCE(v_pack_units, '[]'::JSONB),
    'therapeutic_classes', COALESCE(v_therapeutic_classes, '[]'::JSONB),
    'listing_statuses', COALESCE(v_listing_statuses, '[]'::JSONB),
    'marketing_companies', COALESCE(v_marketing_companies, '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_catalogue_filter_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_catalogue_filter_options() TO authenticated, service_role;

COMMIT;

