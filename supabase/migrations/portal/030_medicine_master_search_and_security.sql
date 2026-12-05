-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/030_medicine_master_search_and_security.sql
-- Purpose:
--   1. High-Scale Search Indexes on public.medicine_catalogue (10 Lakh+ rows):
--      - Partial B-tree lowercase pattern indexes for O(log N) exact/prefix lookup.
--      - Partial GIN pg_trgm indexes for fast partial & typo-tolerant search.
--   2. Upgrades public.fn_search_medicine_catalogue(p_query, p_limit):
--      - Staged execution (1: Exact/Prefix -> 2: GIN Partial -> 3: GIN Trigram %).
--      - Authenticated caller verification, input clamping, limit bounding (1..25).
--      - Returns complete catalogue metadata including mrp_inr & company_name.
--   3. Adds invoice_no column to public.medicines (non-destructive, nullable).
--   4. Tightens public.shop_data_entry_settings permissions (revokes anon SELECT)
--      and provides safe JSONB partial update RPC fn_update_shop_data_entry_settings.
-- ==============================================================================

BEGIN;

-- ── 1. Ensure Trigram Extension ──────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── 2. High-Scale Indexes on public.medicine_catalogue ───────────────────────

-- Fast O(log N) lowercase exact & prefix indexes (active, non-deleted rows only)
CREATE INDEX IF NOT EXISTS idx_med_cat_brand_lower_pattern
  ON public.medicine_catalogue (LOWER(brand_name) text_pattern_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_medid_lower_pattern
  ON public.medicine_catalogue (LOWER(medicine_id) text_pattern_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_comp_lower_pattern
  ON public.medicine_catalogue (LOWER(drug_composition) text_pattern_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE AND drug_composition IS NOT NULL;

-- Fast GIN trigram indexes for partial ILIKE '%...%' and % similarity search
CREATE INDEX IF NOT EXISTS idx_med_cat_brand_trgm
  ON public.medicine_catalogue USING GIN (brand_name gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_comp_trgm
  ON public.medicine_catalogue USING GIN (drug_composition gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_mfr_trgm
  ON public.medicine_catalogue USING GIN (manufacturer gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_mkt_trgm
  ON public.medicine_catalogue USING GIN (marketing_company gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_strength_trgm
  ON public.medicine_catalogue USING GIN (strength gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_dosage_trgm
  ON public.medicine_catalogue USING GIN (dosage_form gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_pack_trgm
  ON public.medicine_catalogue USING GIN (pack_size gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_med_cat_medid_trgm
  ON public.medicine_catalogue USING GIN (medicine_id gin_trgm_ops)
  WHERE is_deleted IS FALSE AND is_active IS TRUE;

-- ── 3. Staged High-Performance Medicine Catalogue Search RPC ─────────────────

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
  v_clean TEXT;
  v_lower TEXT;
  v_term TEXT;
  v_limit INT;
  v_results JSONB := '[]'::JSONB;
  v_stage1_count INT := 0;
  v_stage2_count INT := 0;
BEGIN
  -- Security guard: require authenticated user or service_role
  IF current_user NOT IN ('postgres', 'service_role')
     AND auth.uid() IS NULL
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Authentication required to search medicine catalogue.';
  END IF;

  IF p_query IS NULL OR TRIM(p_query) = '' THEN
    RETURN '[]'::JSONB;
  END IF;

  -- Clamp query length & result limit cleanly against abuse
  v_clean := LEFT(TRIM(p_query), 100);
  v_lower := LOWER(v_clean);
  v_term := '%' || v_clean || '%';
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 15), 1), 25);

  -- Create session-local temp buffer for fast staged deduplication
  CREATE TEMP TABLE IF NOT EXISTS _tmp_med_search_hits (
    medicine_id TEXT PRIMARY KEY,
    company_name TEXT,
    brand_name TEXT,
    types TEXT,
    drug_composition TEXT,
    strength TEXT,
    component_in_pack TEXT,
    dosage_form TEXT,
    ethical_generic_classification TEXT,
    prescription_requirement TEXT,
    pack_size TEXT,
    pack_unit TEXT,
    mrp_inr NUMERIC(12, 2),
    manufacturer TEXT,
    marketing_company TEXT,
    therapeutic_class TEXT,
    listing_status TEXT,
    source_url TEXT,
    image_link TEXT,
    search_rank INT,
    brand_similarity REAL,
    match_type TEXT
  ) ON COMMIT DROP;

  TRUNCATE _tmp_med_search_hits;

  -- STAGE 1: Fast B-Tree Exact & Prefix Lookup (O(log N))
  INSERT INTO _tmp_med_search_hits
  SELECT
    mc.medicine_id,
    mc.company_name,
    mc.brand_name,
    mc.types,
    mc.drug_composition,
    mc.strength,
    mc.component_in_pack,
    mc.dosage_form,
    mc.ethical_generic_classification,
    mc.prescription_requirement,
    mc.pack_size,
    mc.pack_unit,
    mc.mrp_inr,
    mc.manufacturer,
    mc.marketing_company,
    mc.therapeutic_class,
    mc.listing_status,
    mc.source_url,
    mc.image_link,
    CASE
      WHEN LOWER(mc.medicine_id) = v_lower OR LOWER(mc.brand_name) = v_lower THEN 1
      WHEN LOWER(mc.brand_name) LIKE v_lower || '%' THEN 2
      WHEN LOWER(mc.medicine_id) LIKE v_lower || '%' THEN 2
      ELSE 3
    END AS search_rank,
    similarity(COALESCE(mc.brand_name, ''), v_clean) AS brand_similarity,
    CASE
      WHEN LOWER(mc.medicine_id) = v_lower OR LOWER(mc.brand_name) = v_lower THEN 'exact'
      ELSE 'prefix'
    END AS match_type
  FROM public.medicine_catalogue mc
  WHERE mc.is_deleted IS FALSE
    AND mc.is_active IS TRUE
    AND (
      LOWER(mc.medicine_id) = v_lower
      OR LOWER(mc.brand_name) LIKE v_lower || '%'
      OR LOWER(mc.medicine_id) LIKE v_lower || '%'
      OR LOWER(mc.drug_composition) LIKE v_lower || '%'
    )
  ORDER BY search_rank ASC, brand_similarity DESC, mc.brand_name ASC
  LIMIT v_limit
  ON CONFLICT (medicine_id) DO NOTHING;

  GET DIAGNOSTICS v_stage1_count = ROW_COUNT;

  -- STAGE 2: Partial / Word-Boundary GIN Trigram Lookup (only if Stage 1 < limit and query >= 2 chars)
  IF v_stage1_count < v_limit AND LENGTH(v_clean) >= 2 THEN
    INSERT INTO _tmp_med_search_hits
    SELECT
      mc.medicine_id,
      mc.company_name,
      mc.brand_name,
      mc.types,
      mc.drug_composition,
      mc.strength,
      mc.component_in_pack,
      mc.dosage_form,
      mc.ethical_generic_classification,
      mc.prescription_requirement,
      mc.pack_size,
      mc.pack_unit,
      mc.mrp_inr,
      mc.manufacturer,
      mc.marketing_company,
      mc.therapeutic_class,
      mc.listing_status,
      mc.source_url,
      mc.image_link,
      CASE
        WHEN mc.brand_name ILIKE '% ' || v_clean || '%' OR mc.brand_name ILIKE '%-' || v_clean || '%' THEN 4
        WHEN mc.brand_name ILIKE v_term THEN 5
        WHEN mc.drug_composition ILIKE v_term THEN 6
        WHEN mc.strength ILIKE v_term OR mc.dosage_form ILIKE v_term THEN 7
        WHEN mc.manufacturer ILIKE v_term OR mc.marketing_company ILIKE v_term THEN 8
        ELSE 9
      END AS search_rank,
      similarity(COALESCE(mc.brand_name, ''), v_clean) AS brand_similarity,
      'partial' AS match_type
    FROM public.medicine_catalogue mc
    WHERE mc.is_deleted IS FALSE
      AND mc.is_active IS TRUE
      AND (
        mc.brand_name ILIKE v_term
        OR mc.drug_composition ILIKE v_term
        OR mc.strength ILIKE v_term
        OR mc.dosage_form ILIKE v_term
        OR mc.manufacturer ILIKE v_term
        OR mc.marketing_company ILIKE v_term
        OR mc.pack_size ILIKE v_term
        OR mc.pack_unit ILIKE v_term
        OR mc.medicine_id ILIKE v_term
      )
    ORDER BY search_rank ASC, brand_similarity DESC, mc.brand_name ASC
    LIMIT GREATEST(1, v_limit - v_stage1_count)
    ON CONFLICT (medicine_id) DO NOTHING;

    GET DIAGNOSTICS v_stage2_count = ROW_COUNT;
  END IF;

  -- STAGE 3: GIN Trigram Fuzzy Matching using `%` operator (only if exact/partial hits < 5 & query >= 3 chars)
  IF (v_stage1_count + v_stage2_count) < 5 AND LENGTH(v_clean) >= 3 THEN
    PERFORM set_config('pg_trgm.similarity_threshold', '0.24', TRUE);

    INSERT INTO _tmp_med_search_hits
    SELECT
      mc.medicine_id,
      mc.company_name,
      mc.brand_name,
      mc.types,
      mc.drug_composition,
      mc.strength,
      mc.component_in_pack,
      mc.dosage_form,
      mc.ethical_generic_classification,
      mc.prescription_requirement,
      mc.pack_size,
      mc.pack_unit,
      mc.mrp_inr,
      mc.manufacturer,
      mc.marketing_company,
      mc.therapeutic_class,
      mc.listing_status,
      mc.source_url,
      mc.image_link,
      10 AS search_rank,
      GREATEST(
        similarity(COALESCE(mc.brand_name, ''), v_clean),
        similarity(COALESCE(mc.drug_composition, ''), v_clean)
      ) AS brand_similarity,
      'fuzzy' AS match_type
    FROM public.medicine_catalogue mc
    WHERE mc.is_deleted IS FALSE
      AND mc.is_active IS TRUE
      AND (
        mc.brand_name % v_clean
        OR mc.drug_composition % v_clean
        OR mc.manufacturer % v_clean
      )
    ORDER BY brand_similarity DESC, mc.brand_name ASC
    LIMIT GREATEST(1, v_limit - (v_stage1_count + v_stage2_count))
    ON CONFLICT (medicine_id) DO NOTHING;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::JSONB) INTO v_results
  FROM (
    SELECT
      medicine_id,
      company_name,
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
      image_link,
      search_rank,
      brand_similarity,
      match_type
    FROM _tmp_med_search_hits
    ORDER BY search_rank ASC, brand_similarity DESC, brand_name ASC
    LIMIT v_limit
  ) r;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) TO authenticated, service_role;

-- Lightweight MRP lookup RPC by medicine_id list (fallback hydration for mrp_inr)
CREATE OR REPLACE FUNCTION public.fn_get_catalogue_medicine_mrps(
  p_medicine_ids TEXT[]
)
RETURNS TABLE (
  medicine_id TEXT,
  mrp_inr NUMERIC(12, 2)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND auth.uid() IS NULL
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_medicine_ids IS NULL OR COALESCE(array_length(p_medicine_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT mc.medicine_id, mc.mrp_inr
  FROM public.medicine_catalogue mc
  WHERE mc.medicine_id = ANY(p_medicine_ids[1:50])
    AND mc.is_deleted IS FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_catalogue_medicine_mrps(TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_catalogue_medicine_mrps(TEXT[]) TO authenticated, service_role;

-- ── 4. Add nullable invoice_no to public.medicines (Safe Batch Reference) ────

ALTER TABLE public.medicines
  ADD COLUMN IF NOT EXISTS invoice_no TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_medicines_tenant_invoice_no
  ON public.medicines(tenant_id, invoice_no)
  WHERE invoice_no IS NOT NULL;

-- ── 5. Tighten shop_data_entry_settings Permissions & Safe JSONB Patch RPC ───

REVOKE ALL ON public.shop_data_entry_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.shop_data_entry_settings TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_update_shop_data_entry_settings(
  p_tenant_id TEXT,
  p_patch JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant TEXT := TRIM(COALESCE(p_tenant_id, ''));
  v_merged JSONB;
BEGIN
  IF v_tenant = '' THEN
    RAISE EXCEPTION 'Tenant ID is required.';
  END IF;

  IF NOT (
    public.is_admin()
    OR public.is_authorized_tenant_user(v_tenant, ARRAY['Admin', 'Manager'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Admin or Manager role required to modify shop settings.';
  END IF;

  INSERT INTO public.shop_data_entry_settings (tenant_id, settings, updated_by, updated_at)
  VALUES (
    v_tenant,
    COALESCE(p_patch, '{}'::JSONB),
    auth.uid(),
    now()
  )
  ON CONFLICT (tenant_id) DO UPDATE
  SET
    settings = COALESCE(public.shop_data_entry_settings.settings, '{}'::JSONB) || COALESCE(p_patch, '{}'::JSONB),
    updated_by = auth.uid(),
    updated_at = now()
  RETURNING settings INTO v_merged;

  RETURN COALESCE(v_merged, '{}'::JSONB);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_update_shop_data_entry_settings(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_update_shop_data_entry_settings(TEXT, JSONB) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
