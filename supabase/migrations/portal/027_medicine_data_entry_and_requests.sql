-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/027_medicine_data_entry_and_requests.sql
-- Purpose:
--   1. Extensions: Ensures `pg_trgm` extension is enabled for fuzzy/typo-tolerant matching.
--   2. Medicine Catalogue Requests: Creates `public.medicine_catalogue_requests` table
--      for missing medicine requests submitted by shop users and approved by Super Admin.
--   3. Shop Data Entry Settings: Creates `public.shop_data_entry_settings` table for
--      tenant-isolated field visibility, editability, and requirement configuration.
--   4. Shop Medicines Extension: Adds `extra_qty`, `is_opening_stock`, and `catalogue_id`
--      to `public.medicines` without breaking existing inventory rows.
--   5. Intelligent Search RPC: Upgrades `fn_search_medicine_catalogue` with exact,
--      prefix, middle-character, multi-field, and typo-tolerant fuzzy matching.
--   6. Request Approval RPCs: Creates atomic `fn_approve_medicine_request` and
--      `fn_reject_medicine_request` RPCs with audit logging and catalogue sync.
--   7. Strict RLS Policies & Grants for tenant isolation and Super Admin security.
-- ==============================================================================

-- ── 1. Enable Trigram Extension for Typo-Tolerant Search ─────────────────────

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── 2. Missing Medicine Requests Table ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.medicine_catalogue_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL,
  requested_by_name TEXT NULL,
  medicine_name TEXT NOT NULL,
  manufacturer TEXT NOT NULL,
  drug_composition TEXT NOT NULL,
  strength TEXT NULL,
  dosage_form TEXT NULL,
  types TEXT NULL,
  ethical_generic_classification TEXT NULL,
  pack_size TEXT NULL,
  pack_unit TEXT NULL,
  hsn_code TEXT NULL,
  mrp_inr NUMERIC(12, 2) NULL CHECK (mrp_inr IS NULL OR mrp_inr >= 0),
  additional_information TEXT NULL,
  request_status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (request_status IN ('Pending', 'Under Review', 'Approved', 'Rejected')),
  admin_notes TEXT NULL,
  reviewed_by UUID NULL,
  reviewed_by_name TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  approved_medicine_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for fast filtering and search
CREATE INDEX IF NOT EXISTS idx_med_req_tenant_status
  ON public.medicine_catalogue_requests(tenant_id, request_status);

CREATE INDEX IF NOT EXISTS idx_med_req_status_created
  ON public.medicine_catalogue_requests(request_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_med_req_medicine_name
  ON public.medicine_catalogue_requests(medicine_name);

-- ── 3. Shop Data Entry Settings Table (Tenant Isolated) ──────────────────────

CREATE TABLE IF NOT EXISTS public.shop_data_entry_settings (
  tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{
    "show_code": true,
    "show_name": true,
    "show_manufacturer": true,
    "edit_manufacturer": true,
    "show_type": true,
    "edit_type": true,
    "show_category": true,
    "edit_category": true,
    "show_hsn": true,
    "edit_hsn": true,
    "require_hsn": false,
    "show_batch": true,
    "edit_batch": true,
    "require_batch": true,
    "show_expiry": true,
    "edit_expiry": true,
    "require_expiry": true,
    "show_pack": true,
    "edit_pack": true,
    "show_cost": true,
    "edit_cost": true,
    "require_cost": true,
    "show_mrp": true,
    "edit_mrp": true,
    "require_mrp": true,
    "show_quantity": true,
    "edit_quantity": true,
    "require_quantity": true,
    "show_strength": true,
    "edit_strength": true,
    "require_strength": false,
    "show_extra_qty": true,
    "edit_extra_qty": true
  }'::JSONB,
  updated_by UUID NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 4. Extend Shop Inventory Table (public.medicines) ────────────────────────

ALTER TABLE public.medicines
  ADD COLUMN IF NOT EXISTS extra_qty NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_opening_stock BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS catalogue_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_medicines_opening_stock
  ON public.medicines(tenant_id, is_opening_stock)
  WHERE is_opening_stock IS TRUE;

CREATE INDEX IF NOT EXISTS idx_medicines_catalogue_id
  ON public.medicines(tenant_id, catalogue_id)
  WHERE catalogue_id IS NOT NULL;

-- ── 5. Row Level Security Policies ───────────────────────────────────────────

-- Enable RLS
ALTER TABLE public.medicine_catalogue_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_data_entry_settings ENABLE ROW LEVEL SECURITY;

-- 5A. Medicine Requests Policies
DROP POLICY IF EXISTS "med_req_superadmin_all" ON public.medicine_catalogue_requests;
DROP POLICY IF EXISTS "med_req_tenant_select" ON public.medicine_catalogue_requests;
DROP POLICY IF EXISTS "med_req_tenant_insert" ON public.medicine_catalogue_requests;

CREATE POLICY "med_req_superadmin_all"
ON public.medicine_catalogue_requests
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "med_req_tenant_select"
ON public.medicine_catalogue_requests
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "med_req_tenant_insert"
ON public.medicine_catalogue_requests
FOR INSERT
TO authenticated
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
  AND (auth.uid() = requested_by OR public.is_admin())
);

-- 5B. Shop Data Entry Settings Policies
DROP POLICY IF EXISTS "data_entry_settings_superadmin_all" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_select" ON public.shop_data_entry_settings;
DROP POLICY IF EXISTS "data_entry_settings_tenant_upsert" ON public.shop_data_entry_settings;

CREATE POLICY "data_entry_settings_superadmin_all"
ON public.shop_data_entry_settings
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "data_entry_settings_tenant_select"
ON public.shop_data_entry_settings
FOR SELECT
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager', 'Pharmacist', 'Cashier']
  )
);

CREATE POLICY "data_entry_settings_tenant_upsert"
ON public.shop_data_entry_settings
FOR ALL
TO authenticated
USING (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
)
WITH CHECK (
  public.is_authorized_tenant_user(
    tenant_id,
    ARRAY['Admin', 'Manager']
  )
);

-- Table Grants
REVOKE ALL ON public.medicine_catalogue_requests FROM PUBLIC, anon;
REVOKE ALL ON public.shop_data_entry_settings FROM PUBLIC, anon;

GRANT SELECT, INSERT ON public.medicine_catalogue_requests TO authenticated, service_role;
GRANT UPDATE, DELETE ON public.medicine_catalogue_requests TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON public.shop_data_entry_settings TO authenticated, service_role;

-- ── 6. Intelligent Medicine Catalogue Search RPC ─────────────────────────────
-- Supports:
--   1. Exact match (Priority 1)
--   2. Prefix match (Priority 2)
--   3. Substring / Middle-character match across 8 fields (Priority 3)
--   4. Typo-tolerant trigram similarity match (Priority 4)
-- ─────────────────────────────────────────────────────────────────────────────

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
  v_clean TEXT;
  v_term TEXT;
  v_limit INT;
BEGIN
  IF p_query IS NULL OR TRIM(p_query) = '' THEN
    RETURN '[]'::JSONB;
  END IF;

  v_clean := TRIM(p_query);
  v_term := '%' || v_clean || '%';
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 15), 1), 50);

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
      image_link,
      -- Priority Scoring for Intelligent Relevance Ranking:
      -- Rank 1: Exact match on brand_name or medicine_id
      -- Rank 2: Prefix match on brand_name
      -- Rank 3: Word boundary prefix match on brand_name
      -- Rank 4: Middle/partial substring match on brand_name or composition
      -- Rank 5: Strength, dosage form, or manufacturer match
      -- Rank 6: Fuzzy similarity match via pg_trgm (typo tolerance)
      CASE
        WHEN LOWER(brand_name) = LOWER(v_clean) OR LOWER(medicine_id) = LOWER(v_clean) THEN 1
        WHEN brand_name ILIKE v_clean || '%' THEN 2
        WHEN brand_name ILIKE '% ' || v_clean || '%' THEN 3
        WHEN brand_name ILIKE v_term THEN 4
        WHEN drug_composition ILIKE v_clean || '%' OR drug_composition ILIKE '% ' || v_clean || '%' THEN 5
        WHEN drug_composition ILIKE v_term THEN 6
        WHEN strength ILIKE v_term OR dosage_form ILIKE v_term THEN 7
        WHEN manufacturer ILIKE v_term OR marketing_company ILIKE v_term OR therapeutic_class ILIKE v_term THEN 8
        ELSE 9
      END AS search_rank,
      -- Trigram similarity score for typo tolerance tie-breaking
      similarity(COALESCE(brand_name, ''), v_clean) AS brand_similarity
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
        OR medicine_id ILIKE v_term
        OR similarity(COALESCE(brand_name, ''), v_clean) > 0.28
        OR similarity(COALESCE(drug_composition, ''), v_clean) > 0.28
      )
    ORDER BY
      search_rank ASC,
      brand_similarity DESC,
      brand_name ASC
    LIMIT v_limit
  ) r;

  RETURN COALESCE(v_results, '[]'::JSONB);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_search_medicine_catalogue(TEXT, INT) TO authenticated, service_role;

-- ── 7. Super Admin Approve Medicine Request RPC ──────────────────────────────

CREATE OR REPLACE FUNCTION public.fn_approve_medicine_request(
  p_request_id TEXT,
  p_admin_notes TEXT DEFAULT NULL,
  p_catalogue_patch JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_admin_uid UUID;
  v_admin_name TEXT;
  v_new_id TEXT;
  v_brand_name TEXT;
  v_drug_comp TEXT;
  v_mfr TEXT;
  v_mkt TEXT;
  v_types TEXT;
  v_dosage TEXT;
  v_strength TEXT;
  v_comp_pack TEXT;
  v_classification TEXT;
  v_rx_req TEXT;
  v_pack_size TEXT;
  v_pack_unit TEXT;
  v_mrp NUMERIC(12, 2);
  v_therapeutic TEXT;
  v_prefix TEXT;
  v_seq INT;
BEGIN
  -- 1. Verify Super Admin Access
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin access required.');
  END IF;

  v_admin_uid := auth.uid();
  SELECT email INTO v_admin_name FROM auth.users WHERE id = v_admin_uid;
  IF v_admin_name IS NULL THEN
    v_admin_name := 'Super Admin';
  END IF;

  -- 2. Lock and retrieve request row
  SELECT * INTO v_req
  FROM public.medicine_catalogue_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Medicine request not found.');
  END IF;

  IF v_req.request_status = 'Approved' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Request is already approved.');
  END IF;

  -- 3. Resolve Field Values (Allowing Super Admin patch overrides)
  v_brand_name := COALESCE(p_catalogue_patch->>'brand_name', v_req.medicine_name);
  v_drug_comp := COALESCE(p_catalogue_patch->>'drug_composition', v_req.drug_composition);
  v_mfr := COALESCE(p_catalogue_patch->>'manufacturer', v_req.manufacturer);
  v_mkt := COALESCE(p_catalogue_patch->>'marketing_company', v_mfr);
  v_types := COALESCE(p_catalogue_patch->>'types', v_req.types);
  v_dosage := COALESCE(p_catalogue_patch->>'dosage_form', v_req.dosage_form);
  v_strength := COALESCE(p_catalogue_patch->>'strength', v_req.strength);
  v_comp_pack := COALESCE(p_catalogue_patch->>'component_in_pack', NULL);
  v_classification := COALESCE(p_catalogue_patch->>'ethical_generic_classification', v_req.ethical_generic_classification, 'Ethical');
  v_rx_req := COALESCE(p_catalogue_patch->>'prescription_requirement', 'Schedule H');
  v_pack_size := COALESCE(p_catalogue_patch->>'pack_size', v_req.pack_size);
  v_pack_unit := COALESCE(p_catalogue_patch->>'pack_unit', v_req.pack_unit);
  v_mrp := COALESCE(NULLIF(p_catalogue_patch->>'mrp_inr', '')::NUMERIC, v_req.mrp_inr);
  v_therapeutic := COALESCE(p_catalogue_patch->>'therapeutic_class', NULL);

  IF TRIM(COALESCE(v_brand_name, '')) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Brand name is required.');
  END IF;

  -- 4. Generate Unique Medicine Catalogue ID
  v_prefix := UPPER(SUBSTRING(REGEXP_REPLACE(v_brand_name, '[^a-zA-Z0-9]', '', 'g') FROM 1 FOR 4));
  IF LENGTH(v_prefix) < 3 THEN
    v_prefix := 'MED';
  END IF;

  -- Ensure unique ID
  v_new_id := 'CAT-' || v_prefix || '-' || LPAD(FLOOR(RANDOM() * 900000 + 100000)::TEXT, 6, '0');
  WHILE EXISTS (SELECT 1 FROM public.medicine_catalogue WHERE medicine_id = v_new_id) LOOP
    v_new_id := 'CAT-' || v_prefix || '-' || LPAD(FLOOR(RANDOM() * 900000 + 100000)::TEXT, 6, '0');
  END LOOP;

  -- 5. Insert into Global Medicine Catalogue
  INSERT INTO public.medicine_catalogue (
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
    company_name,
    is_active,
    is_imported,
    is_edited,
    is_deleted,
    created_at,
    updated_at
  ) VALUES (
    v_new_id,
    v_brand_name,
    v_types,
    v_drug_comp,
    v_strength,
    v_comp_pack,
    v_dosage,
    v_classification,
    v_rx_req,
    v_pack_size,
    v_pack_unit,
    v_mrp,
    v_mfr,
    v_mkt,
    v_therapeutic,
    'Active',
    v_mkt,
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    now(),
    now()
  );

  -- 6. Update Request Status
  UPDATE public.medicine_catalogue_requests
  SET
    request_status = 'Approved',
    approved_medicine_id = v_new_id,
    admin_notes = COALESCE(p_admin_notes, admin_notes),
    reviewed_by = v_admin_uid,
    reviewed_by_name = v_admin_name,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_request_id;

  -- 7. Audit Log Entry
  INSERT INTO public.audit_logs (
    id,
    tenant_id,
    actor,
    action,
    module,
    target,
    detail,
    created_at
  ) VALUES (
    'AUD-APPR-' || LPAD(FLOOR(RANDOM() * 900000 + 100000)::TEXT, 6, '0'),
    v_req.tenant_id,
    v_admin_name,
    'catalogue.request_approve',
    'Medicine Catalogue',
    v_new_id,
    jsonb_build_object(
      'request_id', p_request_id,
      'medicine_name', v_brand_name,
      'approved_medicine_id', v_new_id
    )::TEXT,
    now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Medicine request approved and added to Global Catalogue.',
    'medicine_id', v_new_id,
    'brand_name', v_brand_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_approve_medicine_request(TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_approve_medicine_request(TEXT, TEXT, JSONB) TO authenticated, service_role;

-- ── 8. Super Admin Reject Medicine Request RPC ───────────────────────────────

CREATE OR REPLACE FUNCTION public.fn_reject_medicine_request(
  p_request_id TEXT,
  p_admin_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_admin_uid UUID;
  v_admin_name TEXT;
BEGIN
  -- 1. Verify Super Admin Access
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: Super Admin access required.');
  END IF;

  IF p_admin_notes IS NULL OR TRIM(p_admin_notes) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Rejection reason is required.');
  END IF;

  v_admin_uid := auth.uid();
  SELECT email INTO v_admin_name FROM auth.users WHERE id = v_admin_uid;
  IF v_admin_name IS NULL THEN
    v_admin_name := 'Super Admin';
  END IF;

  -- 2. Lock and retrieve request
  SELECT * INTO v_req
  FROM public.medicine_catalogue_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Medicine request not found.');
  END IF;

  IF v_req.request_status = 'Approved' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Approved requests cannot be rejected.');
  END IF;

  -- 3. Update Request
  UPDATE public.medicine_catalogue_requests
  SET
    request_status = 'Rejected',
    admin_notes = p_admin_notes,
    reviewed_by = v_admin_uid,
    reviewed_by_name = v_admin_name,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_request_id;

  -- 4. Audit Log
  INSERT INTO public.audit_logs (
    id,
    tenant_id,
    actor,
    action,
    module,
    target,
    detail,
    created_at
  ) VALUES (
    'AUD-REJ-' || LPAD(FLOOR(RANDOM() * 900000 + 100000)::TEXT, 6, '0'),
    v_req.tenant_id,
    v_admin_name,
    'catalogue.request_reject',
    'Medicine Catalogue',
    p_request_id,
    jsonb_build_object(
      'request_id', p_request_id,
      'medicine_name', v_req.medicine_name,
      'reason', p_admin_notes
    )::TEXT,
    now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Medicine request rejected.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reject_medicine_request(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_reject_medicine_request(TEXT, TEXT) TO authenticated, service_role;
