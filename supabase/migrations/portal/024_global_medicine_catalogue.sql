-- =============================================================================
-- MIGRATION 024: GLOBAL MEDICINE CATALOGUE
-- Project: RSP MediBill
-- Target Database: PostgreSQL (Supabase Production)
--
-- CORE CHANGES:
--   1. Schema Creation:
--      - Creates public.medicine_catalogue master reference table (1 Lakh+ records)
--      - 14 Excel columns + system auditing & metric flags
--   2. High-Performance Search & Filter Indexes:
--      - Full B-tree indexes for Brand, Company, Composition, Type, Dosage, Classification
--   3. Row Level Security (RLS):
--      - Super Admin (public.is_admin()): Full CRUD and bulk import access
--      - Authenticated tenant users: Optional read-only access as a master reference
--      - Non-admin users: Strictly forbidden from INSERT, UPDATE, DELETE
--
-- SAFETY & COMPATIBILITY:
--   - 100% transactional (BEGIN ... COMMIT).
--   - Idempotent and non-destructive: does not modify existing shop medicines or inventory.
-- =============================================================================

BEGIN;

-- 1. Create medicine_catalogue table
CREATE TABLE IF NOT EXISTS public.medicine_catalogue (
  medicine_id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  types TEXT,
  drug_composition TEXT,
  strength TEXT,
  dosage_form TEXT,
  ethical_generic_classification TEXT,
  pack_size TEXT,
  pack_unit TEXT,
  manufacturer TEXT,
  marketing_company TEXT,
  source_url TEXT NULL,
  image_link TEXT NULL,
  
  -- Metrics & Lifecycle Tracking Flags
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_imported BOOLEAN NOT NULL DEFAULT FALSE,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  import_batch_id TEXT,
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Indexes for 1 Lakh+ Performance
CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_brand
  ON public.medicine_catalogue (brand_name);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_company
  ON public.medicine_catalogue (company_name);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_composition
  ON public.medicine_catalogue (drug_composition);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_types
  ON public.medicine_catalogue (types);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_dosage
  ON public.medicine_catalogue (dosage_form);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_classification
  ON public.medicine_catalogue (ethical_generic_classification);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_manufacturer
  ON public.medicine_catalogue (manufacturer);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_marketing
  ON public.medicine_catalogue (marketing_company);

CREATE INDEX IF NOT EXISTS idx_medicine_catalogue_lifecycle
  ON public.medicine_catalogue (is_deleted, is_active, created_at DESC);

-- 3. Row Level Security (RLS) & Access Control
ALTER TABLE public.medicine_catalogue ENABLE ROW LEVEL SECURITY;

-- Revoke all direct permissions from untrusted roles
REVOKE ALL ON public.medicine_catalogue FROM PUBLIC;
REVOKE ALL ON public.medicine_catalogue FROM anon;

-- Explicitly drop old policies
DROP POLICY IF EXISTS "medicine_catalogue_superadmin_all" ON public.medicine_catalogue;
DROP POLICY IF EXISTS "medicine_catalogue_read_authenticated" ON public.medicine_catalogue;

-- Super Admin has full CRUD and Import permissions via public.is_admin()
-- Authenticated non-admin roles (Shop Admin, Manager, Pharmacist, Cashier) have NO access.
CREATE POLICY "medicine_catalogue_superadmin_all"
ON public.medicine_catalogue
FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.medicine_catalogue TO authenticated, service_role;

-- 4. Fast Aggregate Metrics Function
CREATE OR REPLACE FUNCTION public.fn_get_catalogue_metrics()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total BIGINT := 0;
  v_active BIGINT := 0;
  v_imported BIGINT := 0;
  v_edited BIGINT := 0;
  v_deleted BIGINT := 0;
BEGIN
  -- Security check: Super Admin only
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Forbidden: Super Admin authorization required.'
    );
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE is_active IS TRUE AND is_deleted IS FALSE),
    COUNT(*) FILTER (WHERE is_imported IS TRUE),
    COUNT(*) FILTER (WHERE is_edited IS TRUE),
    COUNT(*) FILTER (WHERE is_deleted IS TRUE)
  INTO
    v_total,
    v_active,
    v_imported,
    v_edited,
    v_deleted
  FROM public.medicine_catalogue;

  RETURN jsonb_build_object(
    'success', true,
    'total', v_total,
    'active', v_active,
    'imported', v_imported,
    'edited', v_edited,
    'deleted', v_deleted
  );
END;
$$;

-- Revoke & Grant for metrics function
REVOKE ALL ON FUNCTION public.fn_get_catalogue_metrics() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_get_catalogue_metrics() FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_get_catalogue_metrics() TO authenticated, service_role;

COMMIT;
