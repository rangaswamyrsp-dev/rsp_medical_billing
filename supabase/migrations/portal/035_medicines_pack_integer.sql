-- ==============================================================================
-- RSP MEDIBILL MIGRATION 035: SAFE INTEGER TYPE CONVERSION FOR public.medicines.pack
-- File: supabase/migrations/portal/035_medicines_pack_integer.sql
--
-- Purpose:
--   1. Standardizes `public.medicines.pack` as `INTEGER` (positive numeric pack
--      counts only: 1, 10, 20, 100, or NULL).
--   2. Safely converts compatible legacy string values before altering column type:
--        - Pure integers:        '1', '10', '20', '100'  -> 1, 10, 20, 100
--        - Compound counts:      '10x10', '1x15', '1x10' -> 100, 15, 10
--        - Count + label text:   '10 tablets', '10''s'    -> 10
--        - Unparseable text / 0 / empty (e.g. 'Pack')    -> NULL
--   3. Adds `chk_medicines_pack_positive` (`pack IS NULL OR pack > 0`).
--   4. Updates `public.fn_lookup_medicine_by_barcode` return signature from
--      `pack TEXT` to `pack INTEGER` so SQL barcode lookups match the new type.
--
-- Non-Destructive Guarantees:
--   - Does NOT drop rows, columns, or tables.
--   - Does NOT guess NULL `type`, `units`, or `pack` values.
--   - Does NOT modify `stock`, `batch`, `barcodes`, `code`, `medicine_id`,
--     `id`, `rack`, or `box_no`.
--
-- Pre-Execution Audit Query (run read-only first to review non-integer values):
--   SELECT id, tenant_id, name, pack, units, type
--   FROM public.medicines
--   WHERE pack IS NOT NULL
--     AND BTRIM(pack::TEXT) <> ''
--     AND BTRIM(pack::TEXT) !~ '^[1-9][0-9]*$';
-- ==============================================================================

BEGIN;

-- 1. Convert `public.medicines.pack` safely from TEXT to INTEGER (if still non-integer)
DO $$
DECLARE
  v_data_type TEXT;
BEGIN
  SELECT data_type
  INTO v_data_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'medicines'
    AND column_name = 'pack';

  IF v_data_type IS NULL THEN
    ALTER TABLE public.medicines
      ADD COLUMN pack INTEGER;
  ELSIF v_data_type NOT IN ('integer', 'smallint', 'bigint') THEN
    -- Normalize compatible legacy text patterns cleanly to numeric strings or NULL
    UPDATE public.medicines
    SET pack = CASE
      WHEN pack IS NULL OR BTRIM(pack) = '' THEN NULL
      WHEN BTRIM(pack) ~ '^[1-9][0-9]*$' THEN BTRIM(pack)
      WHEN BTRIM(pack) ~ '^[1-9][0-9]*\.0+$' THEN REGEXP_REPLACE(BTRIM(pack), '\.0+$', '')
      WHEN BTRIM(pack) ~* '^\s*([1-9][0-9]*)\s*[x*]\s*([1-9][0-9]*)(?:\s+[a-z]+)?\s*$' THEN
        (
          (REGEXP_MATCH(BTRIM(pack), '^\s*([1-9][0-9]*)\s*[x*]\s*([1-9][0-9]*)', 'i'))[1]::INTEGER
          * (REGEXP_MATCH(BTRIM(pack), '^\s*([1-9][0-9]*)\s*[x*]\s*([1-9][0-9]*)', 'i'))[2]::INTEGER
        )::TEXT
      WHEN BTRIM(pack) ~* '^\s*([1-9][0-9]*)\s*(?:''s|s|tab|tabs|tablet|tablets|cap|caps|capsule|capsules|pc|pcs|piece|pieces|unit|units|vial|vials|amp|ampoule|ampoules)\s*$' THEN
        (REGEXP_MATCH(BTRIM(pack), '^\s*([1-9][0-9]*)', 'i'))[1]
      ELSE NULL
    END
    WHERE pack IS NOT NULL;

    ALTER TABLE public.medicines
      ALTER COLUMN pack TYPE INTEGER
      USING NULLIF(BTRIM(pack), '')::INTEGER;
  END IF;
END $$;

-- 2. Enforce numeric positive pack values (or NULL) without altering existing valid rows
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_medicines_pack_positive'
      AND conrelid = 'public.medicines'::regclass
  ) THEN
    ALTER TABLE public.medicines
      ADD CONSTRAINT chk_medicines_pack_positive
      CHECK (pack IS NULL OR pack > 0);
  END IF;
END $$;

-- 3. Update dependent SQL barcode lookup function signature to `pack INTEGER`
DROP FUNCTION IF EXISTS public.fn_lookup_medicine_by_barcode(TEXT, TEXT);

CREATE FUNCTION public.fn_lookup_medicine_by_barcode(
  p_tenant_id TEXT,
  p_barcode   TEXT
)
RETURNS TABLE (
  barcode         TEXT,
  medicine_id     TEXT,
  id              TEXT,
  code            TEXT,
  batch           TEXT,
  name            TEXT,
  generic         TEXT,
  company         TEXT,
  units           TEXT,
  pack            INTEGER,
  mrp             NUMERIC,
  cost            NUMERIC,
  stock           NUMERIC,
  expiry          TEXT,
  rack            TEXT,
  box_no          TEXT,
  hsn             TEXT,
  gst             NUMERIC,
  schedule_h      BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    mb.barcode,
    mb.medicine_id,
    m.id,
    m.code,
    m.batch,
    m.name,
    m.generic,
    m.company,
    m.units,
    m.pack,
    m.mrp,
    m.cost,
    m.stock,
    m.expiry,
    m.rack,
    m.box_no,
    m.hsn,
    m.gst,
    m.schedule_h
  FROM public.medicine_barcodes mb
  JOIN public.medicines m
    ON m.tenant_id = mb.tenant_id
   AND m.medicine_id = mb.medicine_id
   AND COALESCE(NULLIF(TRIM(UPPER(m.batch)), ''), 'DEFAULT') = mb.batch_number
  WHERE mb.tenant_id = TRIM(p_tenant_id)
    AND mb.barcode = TRIM(UPPER(p_barcode))
    AND (public.is_admin() OR public.is_authorized_tenant_user(TRIM(p_tenant_id)))
  ORDER BY
    CASE WHEN COALESCE(m.stock, 0) > 0 THEN 0 ELSE 1 END,
    m.created_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.fn_lookup_medicine_by_barcode(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_lookup_medicine_by_barcode(TEXT, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
