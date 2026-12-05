
-- ==============================================================================
-- RSP MEDIBILL - MIGRATION 034
-- Standard product classification column: type
-- ==============================================================================

BEGIN;

-- 1. Add the standard type column
ALTER TABLE public.medicines
ADD COLUMN IF NOT EXISTS type TEXT;

COMMENT ON COLUMN public.medicines.type IS
'Product type such as General Products, Syrup, Tablet, Drops, Powder, Cosmetics, Baby Products, etc.';

-- 2. If the old medicine_type column exists, preserve its data.
-- Do not overwrite an existing type value.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'medicines'
      AND column_name = 'medicine_type'
  ) THEN
    EXECUTE '
      UPDATE public.medicines
      SET type = NULLIF(BTRIM(medicine_type), '''')
      WHERE type IS NULL
        AND NULLIF(BTRIM(medicine_type), '''') IS NOT NULL
    ';
  END IF;
END;
$$;

-- 3. Index for tenant-wise type filtering
CREATE INDEX IF NOT EXISTS idx_medicines_tenant_type
ON public.medicines (tenant_id, type)
WHERE type IS NOT NULL;

-- 4. Protect types currently used by medicines and storage rules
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
    RAISE EXCEPTION
      'Predefined type "%" cannot be deleted. Disable/archive it instead.',
      OLD.name;
  END IF;

  -- Check medicines using this type
  SELECT EXISTS (
    SELECT 1
    FROM public.medicines m
    WHERE m.tenant_id = OLD.tenant_id
      AND public.fn_normalize_medicine_type_name(
        COALESCE(NULLIF(BTRIM(m.type), ''), '')
      ) = OLD.normalized_name
  )
  INTO v_used_by_med;

  -- Check storage rules
  IF to_regclass('public.storage_rules') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.storage_rules sr
      WHERE sr.tenant_id = OLD.tenant_id
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(
            COALESCE(sr.medicine_types, '[]'::jsonb)
          ) AS elem
          WHERE public.fn_normalize_medicine_type_name(elem) =
                OLD.normalized_name
        )
    )
    INTO v_used_by_rule;
  END IF;

  -- Check storage assignments
  IF to_regclass('public.medicine_storage_assignments') IS NOT NULL THEN
    EXECUTE
      'SELECT EXISTS (
         SELECT 1
         FROM public.medicine_storage_assignments a
         WHERE a.tenant_id = $1
           AND public.fn_normalize_medicine_type_name(
             COALESCE(to_jsonb(a) ->> ''medicine_type'', '''')
           ) = $2
       )'
    INTO v_used_by_assign
    USING OLD.tenant_id, OLD.normalized_name;
  END IF;

  IF v_used_by_med OR v_used_by_rule OR v_used_by_assign THEN
    RAISE EXCEPTION
      'Cannot delete type "%": it is currently in use. Disable/archive it instead.',
      OLD.name;
  END IF;

  RETURN OLD;
END;
$$;

-- 5. Refresh Supabase API schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;

-- ==============================================================================
-- END MIGRATION
-- ==============================================================================
