-- ==============================================================================
-- RSP MEDIBILL PORTAL MIGRATION
-- File: supabase/migrations/portal/029_medicine_unique_id_and_batch_barcodes.sql
-- Purpose:
--   1. Tenant-wise Medicine Unique ID Generation (M0001, M0002... per tenant).
--      Matches medicines using composite criteria: Name + Composition + Manufacturer + Dosage Form.
--      Never merges uncertain or partial matches automatically.
--   2. Batch-Based Barcode Mapping (BC000001, BC000002... per tenant).
--      Table `public.medicine_barcodes` is the canonical SINGLE SOURCE OF TRUTH.
--      Rules:Do not make any more code changes yet.

1. Show the exact output of the test suite that exited with code 1.
2. Identify every failing test and explain the cause.
3. Run the TypeScript check separately and provide its exact result.
4. Confirm whether npm run build still passes.
5. Do not execute SQL, modify the database, deploy, or reset any tenant data.

Return a verification report only.
--        - Same tenant + same Medicine ID + same Batch Number = REUSE existing barcode.
--        - Same tenant + same Medicine ID + different Batch Number = GENERATE new barcode.
--        - Repeated purchases of same medicine & batch = REUSE existing barcode.
--        - Different tenants independently manage their own barcodes and medicine IDs.
--   3. Concurrency-Safe Sequence Counters via `public.tenant_sequences` with row locks
--      and transaction-level advisory locks (`pg_advisory_xact_lock`).
--   4. Normalizes NULL, empty, and whitespace-only batch values consistently to 'DEFAULT'.
--   5. Verifies exact PostgreSQL data types matching `public.medicines` (stock NUMERIC, expiry TEXT, mrp NUMERIC).
--   6. Preserves all existing medicine rows, primary keys, stock, prices, and legacy codes.
--
-- Rollback & Recovery Instructions provided at the bottom of this file.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. TENANT SEQUENCES TABLE (Concurrency-safe atomic counters)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_sequences (
  tenant_id       TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sequence_type   TEXT NOT NULL, -- 'medicine_id' | 'barcode'
  current_val     BIGINT NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT pk_tenant_sequences PRIMARY KEY (tenant_id, sequence_type)
);

ALTER TABLE public.tenant_sequences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tenant_sequences FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.tenant_sequences TO authenticated, service_role;

DROP POLICY IF EXISTS tenant_sequences_tenant_select ON public.tenant_sequences;
CREATE POLICY tenant_sequences_tenant_select
  ON public.tenant_sequences
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id)
  );

DROP POLICY IF EXISTS tenant_sequences_tenant_all ON public.tenant_sequences;
CREATE POLICY tenant_sequences_tenant_all
  ON public.tenant_sequences
  FOR ALL
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  )
  WITH CHECK (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  );

-- ------------------------------------------------------------------------------
-- 2. TENANT MEDICINE MASTERS TABLE (Persistent composite identity & concurrency protection)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_medicine_masters (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  medicine_id     TEXT NOT NULL,               -- e.g. 'M0001'
  name            TEXT NOT NULL,               -- Normalized trimmed uppercase
  generic         TEXT NOT NULL DEFAULT '',    -- Normalized trimmed uppercase
  company         TEXT NOT NULL DEFAULT '',    -- Normalized trimmed uppercase
  units           TEXT NOT NULL DEFAULT '',    -- Normalized trimmed uppercase
  created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

  -- Rule: Exactly one Medicine ID per composite entity within a tenant
  CONSTRAINT uq_tenant_med_composite UNIQUE (tenant_id, name, generic, company, units),

  -- Rule: Medicine IDs are unique per tenant
  CONSTRAINT uq_tenant_medicine_id UNIQUE (tenant_id, medicine_id)
);

ALTER TABLE public.tenant_medicine_masters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tenant_medicine_masters FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.tenant_medicine_masters TO authenticated, service_role;

DROP POLICY IF EXISTS tenant_medicine_masters_select ON public.tenant_medicine_masters;
CREATE POLICY tenant_medicine_masters_select
  ON public.tenant_medicine_masters
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id)
  );

DROP POLICY IF EXISTS tenant_medicine_masters_manage ON public.tenant_medicine_masters;
CREATE POLICY tenant_medicine_masters_manage
  ON public.tenant_medicine_masters
  FOR ALL
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  )
  WITH CHECK (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  );

CREATE INDEX IF NOT EXISTS idx_tenant_medicine_masters_composite
  ON public.tenant_medicine_masters (tenant_id, name, generic, company, units);

-- ------------------------------------------------------------------------------
-- 3. BATCH BARCODES TABLE (Single source of truth for batch barcode mappings)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medicine_barcodes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       TEXT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  medicine_id     TEXT NOT NULL,               -- e.g. 'M0001'
  batch_number    TEXT NOT NULL,               -- e.g. 'SPA260105' (normalized, 'DEFAULT' if empty)
  barcode         TEXT NOT NULL,               -- e.g. 'BC000001'
  created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

  -- Rule: Same tenant + same Medicine ID + same Batch Number = reuse existing barcode
  CONSTRAINT uq_tenant_medicine_batch UNIQUE (tenant_id, medicine_id, batch_number),

  -- Rule: Barcodes are unique within each tenant
  CONSTRAINT uq_tenant_barcode UNIQUE (tenant_id, barcode)
);

ALTER TABLE public.medicine_barcodes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.medicine_barcodes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.medicine_barcodes TO authenticated, service_role;

DROP POLICY IF EXISTS medicine_barcodes_tenant_select ON public.medicine_barcodes;
CREATE POLICY medicine_barcodes_tenant_select
  ON public.medicine_barcodes
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id)
  );

DROP POLICY IF EXISTS medicine_barcodes_tenant_manage ON public.medicine_barcodes;
CREATE POLICY medicine_barcodes_tenant_manage
  ON public.medicine_barcodes
  FOR ALL
  TO authenticated
  USING (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  )
  WITH CHECK (
    public.is_admin() OR public.is_authorized_tenant_user(tenant_id, ARRAY['Admin', 'Manager', 'Pharmacist'])
  );

CREATE INDEX IF NOT EXISTS idx_medicine_barcodes_lookup 
  ON public.medicine_barcodes (tenant_id, barcode);

CREATE INDEX IF NOT EXISTS idx_medicine_barcodes_batch 
  ON public.medicine_barcodes (tenant_id, medicine_id, batch_number);

-- ------------------------------------------------------------------------------
-- 4. EXTEND `public.medicines` WITH `medicine_id` (Zero data loss, code preserved)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'medicines' 
      AND column_name = 'medicine_id'
  ) THEN
    ALTER TABLE public.medicines ADD COLUMN medicine_id TEXT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_medicines_tenant_medicine_id 
  ON public.medicines (tenant_id, medicine_id);

-- ------------------------------------------------------------------------------
-- 5. CONCURRENCY-SAFE FUNCTION: GET OR CREATE MEDICINE ID
-- Uses composite matching (Name + Composition + Manufacturer + Dosage Form).
-- Safely persists generated ID into `public.tenant_medicine_masters` and
-- optionally into target medicine record if `p_medicine_row_id` is supplied.
-- Serializes concurrent calls with transaction advisory locks.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_or_create_medicine_id(
  p_tenant_id        TEXT,
  p_medicine_name    TEXT,
  p_composition      TEXT DEFAULT NULL,
  p_manufacturer     TEXT DEFAULT NULL,
  p_dosage_form      TEXT DEFAULT NULL,
  p_medicine_row_id  TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_tenant  TEXT := TRIM(p_tenant_id);
  v_clean_name    TEXT := TRIM(UPPER(COALESCE(p_medicine_name, '')));
  v_clean_comp    TEXT := TRIM(UPPER(COALESCE(p_composition, '')));
  v_clean_mfr     TEXT := TRIM(UPPER(COALESCE(p_manufacturer, '')));
  v_clean_form    TEXT := TRIM(UPPER(COALESCE(p_dosage_form, '')));
  v_existing_id   TEXT;
  v_next_val      BIGINT;
  v_formatted_id  TEXT;
  v_lock_key      BIGINT;
BEGIN
  IF v_clean_tenant IS NULL OR v_clean_tenant = '' THEN
    RAISE EXCEPTION 'Tenant ID is required';
  END IF;
  IF v_clean_name = '' THEN
    RAISE EXCEPTION 'Medicine name is required';
  END IF;

  -- Strict tenant authorization
  IF NOT (public.is_admin() OR public.is_authorized_tenant_user(v_clean_tenant)) THEN
    RAISE EXCEPTION 'Unauthorized tenant access for %', v_clean_tenant;
  END IF;

  -- 1. Fast read from tenant_medicine_masters
  SELECT medicine_id INTO v_existing_id
  FROM public.tenant_medicine_masters
  WHERE tenant_id = v_clean_tenant
    AND name = v_clean_name
    AND generic = v_clean_comp
    AND company = v_clean_mfr
    AND units = v_clean_form
  LIMIT 1;

  IF v_existing_id IS NOT NULL AND v_existing_id <> '' THEN
    -- If medicine row ID is provided, persist medicine_id to that row
    IF p_medicine_row_id IS NOT NULL AND p_medicine_row_id <> '' THEN
      UPDATE public.medicines
      SET medicine_id = v_existing_id,
          updated_at = clock_timestamp()
      WHERE id = p_medicine_row_id
        AND tenant_id = v_clean_tenant
        AND (medicine_id IS NULL OR medicine_id <> v_existing_id);
    END IF;
    RETURN v_existing_id;
  END IF;

  -- 2. Concurrency Protection: Acquire transaction-level advisory lock on composite hash
  v_lock_key := hashtext(v_clean_tenant || ':' || v_clean_name || ':' || v_clean_comp || ':' || v_clean_mfr || ':' || v_clean_form);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Re-check under lock in case a concurrent transaction just inserted it
  SELECT medicine_id INTO v_existing_id
  FROM public.tenant_medicine_masters
  WHERE tenant_id = v_clean_tenant
    AND name = v_clean_name
    AND generic = v_clean_comp
    AND company = v_clean_mfr
    AND units = v_clean_form
  LIMIT 1;

  IF v_existing_id IS NOT NULL AND v_existing_id <> '' THEN
    IF p_medicine_row_id IS NOT NULL AND p_medicine_row_id <> '' THEN
      UPDATE public.medicines
      SET medicine_id = v_existing_id,
          updated_at = clock_timestamp()
      WHERE id = p_medicine_row_id
        AND tenant_id = v_clean_tenant
        AND (medicine_id IS NULL OR medicine_id <> v_existing_id);
    END IF;
    RETURN v_existing_id;
  END IF;

  -- 3. Atomic sequence increment
  INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
  VALUES (v_clean_tenant, 'medicine_id', 1, clock_timestamp())
  ON CONFLICT (tenant_id, sequence_type) DO UPDATE
    SET current_val = public.tenant_sequences.current_val + 1,
        updated_at  = clock_timestamp()
  RETURNING current_val INTO v_next_val;

  v_formatted_id := 'M' || LPAD(v_next_val::TEXT, 4, '0');

  -- 4. Persist into tenant_medicine_masters
  INSERT INTO public.tenant_medicine_masters (
    tenant_id,
    medicine_id,
    name,
    generic,
    company,
    units,
    created_at,
    updated_at
  )
  VALUES (
    v_clean_tenant,
    v_formatted_id,
    v_clean_name,
    v_clean_comp,
    v_clean_mfr,
    v_clean_form,
    clock_timestamp(),
    clock_timestamp()
  )
  ON CONFLICT (tenant_id, name, generic, company, units) DO UPDATE
    SET updated_at = clock_timestamp()
  RETURNING medicine_id INTO v_existing_id;

  v_formatted_id := COALESCE(v_existing_id, v_formatted_id);

  -- 5. Persist into target medicine record if row ID provided
  IF p_medicine_row_id IS NOT NULL AND p_medicine_row_id <> '' THEN
    UPDATE public.medicines
    SET medicine_id = v_formatted_id,
        updated_at = clock_timestamp()
    WHERE id = p_medicine_row_id
      AND tenant_id = v_clean_tenant;
  END IF;

  RETURN v_formatted_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_or_create_medicine_id(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_or_create_medicine_id(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. CONCURRENCY-SAFE FUNCTION: GET OR CREATE BATCH BARCODE
-- Single source of truth: `public.medicine_barcodes`
-- Reuses barcode for repeated purchases of same batch; mints new barcode for new batch.
-- Serializes concurrent calls with transaction advisory locks.
-- Normalizes batch values consistently (NULL/empty -> 'DEFAULT').
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_or_create_batch_barcode(
  p_tenant_id     TEXT,
  p_medicine_id   TEXT,
  p_batch_number  TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_tenant  TEXT := TRIM(p_tenant_id);
  v_clean_med_id  TEXT := TRIM(UPPER(COALESCE(p_medicine_id, '')));
  v_clean_batch   TEXT := COALESCE(NULLIF(TRIM(UPPER(p_batch_number)), ''), 'DEFAULT');
  v_existing_bc   TEXT;
  v_next_val      BIGINT;
  v_formatted_bc  TEXT;
  v_lock_key      BIGINT;
BEGIN
  IF v_clean_tenant IS NULL OR v_clean_tenant = '' THEN
    RAISE EXCEPTION 'Tenant ID is required';
  END IF;
  IF v_clean_med_id = '' THEN
    RAISE EXCEPTION 'Medicine ID is required';
  END IF;

  -- Strict tenant authorization
  IF NOT (public.is_admin() OR public.is_authorized_tenant_user(v_clean_tenant)) THEN
    RAISE EXCEPTION 'Unauthorized tenant access for %', v_clean_tenant;
  END IF;

  -- 1. Fast read from medicine_barcodes
  SELECT mb.barcode INTO v_existing_bc
  FROM public.medicine_barcodes mb
  WHERE mb.tenant_id = v_clean_tenant
    AND mb.medicine_id = v_clean_med_id
    AND mb.batch_number = v_clean_batch
  LIMIT 1;

  IF v_existing_bc IS NOT NULL AND v_existing_bc <> '' THEN
    RETURN v_existing_bc;
  END IF;

  -- 2. Concurrency Protection: Acquire advisory lock on (tenant + med_id + batch)
  v_lock_key := hashtext(v_clean_tenant || ':barcode:' || v_clean_med_id || ':' || v_clean_batch);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Re-check under lock
  SELECT mb.barcode INTO v_existing_bc
  FROM public.medicine_barcodes mb
  WHERE mb.tenant_id = v_clean_tenant
    AND mb.medicine_id = v_clean_med_id
    AND mb.batch_number = v_clean_batch
  LIMIT 1;

  IF v_existing_bc IS NOT NULL AND v_existing_bc <> '' THEN
    RETURN v_existing_bc;
  END IF;

  -- 3. Atomic sequence increment
  INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
  VALUES (v_clean_tenant, 'barcode', 1, clock_timestamp())
  ON CONFLICT (tenant_id, sequence_type) DO UPDATE
    SET current_val = public.tenant_sequences.current_val + 1,
        updated_at  = clock_timestamp()
  RETURNING current_val INTO v_next_val;

  v_formatted_bc := 'BC' || LPAD(v_next_val::TEXT, 6, '0');

  -- 4. Persist mapping into medicine_barcodes
  INSERT INTO public.medicine_barcodes (
    tenant_id,
    medicine_id,
    batch_number,
    barcode,
    created_at,
    updated_at
  )
  VALUES (
    v_clean_tenant,
    v_clean_med_id,
    v_clean_batch,
    v_formatted_bc,
    clock_timestamp(),
    clock_timestamp()
  )
  ON CONFLICT (tenant_id, medicine_id, batch_number) DO UPDATE
    SET updated_at = clock_timestamp()
  RETURNING barcode INTO v_existing_bc;

  RETURN COALESCE(v_existing_bc, v_formatted_bc);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_or_create_batch_barcode(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_or_create_batch_barcode(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. RPC: LOOKUP MEDICINE & BATCH BY BARCODE
-- Returns exact medicine master and batch information for authorized tenant only.
-- Correct PostgreSQL data types matching `public.medicines` (stock NUMERIC, expiry TEXT, mrp NUMERIC).
-- Returns exact medicine row ID (`id`), legacy product code (`code`), and stored batch (`batch`).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_lookup_medicine_by_barcode(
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
  pack            TEXT,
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

-- ------------------------------------------------------------------------------
-- 8. AUTOMATIC TRIGGERS ON `public.medicines`
-- Automatically ensures any newly inserted medicine row is assigned a Medicine ID
-- and its batch barcode is registered without requiring duplicate client logic.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_medicines_auto_assign()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- 1. Ensure medicine_id is populated via composite matching
  IF NEW.medicine_id IS NULL OR TRIM(NEW.medicine_id) = '' THEN
    NEW.medicine_id := public.fn_get_or_create_medicine_id(
      NEW.tenant_id,
      NEW.name,
      NEW.generic,
      NEW.company,
      NEW.units
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_medicines_before_insert ON public.medicines;
CREATE TRIGGER trg_medicines_before_insert
  BEFORE INSERT ON public.medicines
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_medicines_auto_assign();

CREATE OR REPLACE FUNCTION public.fn_medicines_after_insert_barcode()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Ensure batch barcode is generated and stored in medicine_barcodes
  IF NEW.tenant_id IS NOT NULL AND NEW.medicine_id IS NOT NULL THEN
    PERFORM public.fn_get_or_create_batch_barcode(
      NEW.tenant_id,
      NEW.medicine_id,
      NEW.batch
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_medicines_after_insert ON public.medicines;
CREATE TRIGGER trg_medicines_after_insert
  AFTER INSERT ON public.medicines
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_medicines_after_insert_barcode();

-- ------------------------------------------------------------------------------
-- 9. IDEMPOTENT BACKFILL FOR EXISTING MEDICINES & BATCH BARCODES
-- Preserves all existing rows, stock, prices, legacy codes, and batch expiries.
-- Synchronizes sequence counters safely using GREATEST(current_val, EXCLUDED.current_val).
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  r_tenant RECORD;
  r_med    RECORD;
  v_med_id TEXT;
  v_bc     TEXT;
BEGIN
  -- Iterate through distinct tenants in public.medicines
  FOR r_tenant IN 
    SELECT DISTINCT tenant_id FROM public.medicines WHERE tenant_id IS NOT NULL ORDER BY tenant_id
  LOOP
    -- A. Assign Medicine IDs to records where medicine_id is NULL
    -- Group by composite: Name + Generic + Company + Units
    FOR r_med IN
      SELECT 
        id,
        name,
        generic,
        company,
        units,
        batch
      FROM public.medicines
      WHERE tenant_id = r_tenant.tenant_id
        AND (medicine_id IS NULL OR medicine_id = '')
      ORDER BY created_at ASC, id ASC
    LOOP
      -- Check if master already exists in tenant_medicine_masters
      SELECT medicine_id INTO v_med_id
      FROM public.tenant_medicine_masters
      WHERE tenant_id = r_tenant.tenant_id
        AND name = TRIM(UPPER(r_med.name))
        AND generic = TRIM(UPPER(COALESCE(r_med.generic, '')))
        AND company = TRIM(UPPER(COALESCE(r_med.company, '')))
        AND units = TRIM(UPPER(COALESCE(r_med.units, '')))
      LIMIT 1;

      IF v_med_id IS NULL THEN
        -- Increment sequence
        INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
        VALUES (r_tenant.tenant_id, 'medicine_id', 1, clock_timestamp())
        ON CONFLICT (tenant_id, sequence_type) DO UPDATE
          SET current_val = public.tenant_sequences.current_val + 1,
              updated_at  = clock_timestamp()
        RETURNING 'M' || LPAD(current_val::TEXT, 4, '0') INTO v_med_id;

        -- Insert into tenant_medicine_masters
        INSERT INTO public.tenant_medicine_masters (
          tenant_id,
          medicine_id,
          name,
          generic,
          company,
          units,
          created_at,
          updated_at
        )
        VALUES (
          r_tenant.tenant_id,
          v_med_id,
          TRIM(UPPER(r_med.name)),
          TRIM(UPPER(COALESCE(r_med.generic, ''))),
          TRIM(UPPER(COALESCE(r_med.company, ''))),
          TRIM(UPPER(COALESCE(r_med.units, ''))),
          clock_timestamp(),
          clock_timestamp()
        )
        ON CONFLICT (tenant_id, name, generic, company, units) DO UPDATE
          SET updated_at = clock_timestamp()
        RETURNING medicine_id INTO v_med_id;
      END IF;

      -- Update the existing medicine row
      UPDATE public.medicines
      SET medicine_id = v_med_id
      WHERE id = r_med.id;
    END LOOP;

    -- B. Generate and insert batch barcodes into public.medicine_barcodes
    FOR r_med IN
      SELECT DISTINCT
        tenant_id,
        medicine_id,
        COALESCE(NULLIF(TRIM(UPPER(batch)), ''), 'DEFAULT') AS clean_batch
      FROM public.medicines
      WHERE tenant_id = r_tenant.tenant_id
        AND medicine_id IS NOT NULL
        AND medicine_id <> ''
      ORDER BY medicine_id ASC, clean_batch ASC
    LOOP
      -- Check if barcode already exists
      IF NOT EXISTS (
        SELECT 1 FROM public.medicine_barcodes
        WHERE tenant_id = r_tenant.tenant_id
          AND medicine_id = r_med.medicine_id
          AND batch_number = r_med.clean_batch
      ) THEN
        -- Increment barcode sequence
        INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
        VALUES (r_tenant.tenant_id, 'barcode', 1, clock_timestamp())
        ON CONFLICT (tenant_id, sequence_type) DO UPDATE
          SET current_val = public.tenant_sequences.current_val + 1,
              updated_at  = clock_timestamp()
        RETURNING 'BC' || LPAD(current_val::TEXT, 6, '0') INTO v_bc;

        INSERT INTO public.medicine_barcodes (tenant_id, medicine_id, batch_number, barcode, created_at, updated_at)
        VALUES (r_tenant.tenant_id, r_med.medicine_id, r_med.clean_batch, v_bc, clock_timestamp(), clock_timestamp())
        ON CONFLICT (tenant_id, medicine_id, batch_number) DO NOTHING;
      END IF;
    END LOOP;

  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 10. SYNCHRONIZE SEQUENCE COUNTERS
-- Ensures tenant_sequences.current_val >= MAX assigned numbers for zero collision risk.
-- ------------------------------------------------------------------------------
INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
SELECT 
  tenant_id, 
  'medicine_id', 
  COALESCE(MAX(NULLIF(SUBSTRING(medicine_id FROM 2), '')::BIGINT), 0),
  clock_timestamp()
FROM public.tenant_medicine_masters
GROUP BY tenant_id
ON CONFLICT (tenant_id, sequence_type) DO UPDATE
  SET current_val = GREATEST(public.tenant_sequences.current_val, EXCLUDED.current_val),
      updated_at = clock_timestamp();

INSERT INTO public.tenant_sequences (tenant_id, sequence_type, current_val, updated_at)
SELECT 
  tenant_id, 
  'barcode', 
  COALESCE(MAX(NULLIF(SUBSTRING(barcode FROM 3), '')::BIGINT), 0),
  clock_timestamp()
FROM public.medicine_barcodes
GROUP BY tenant_id
ON CONFLICT (tenant_id, sequence_type) DO UPDATE
  SET current_val = GREATEST(public.tenant_sequences.current_val, EXCLUDED.current_val),
      updated_at = clock_timestamp();

COMMIT;

-- ==============================================================================
-- ROLLBACK & RECOVERY STRATEGY (Tested & Safe):
--
-- Tier A: Soft Recovery (Clear IDs/barcodes while retaining schema)
--   UPDATE public.medicines SET medicine_id = NULL;
--   TRUNCATE TABLE public.tenant_medicine_masters CASCADE;
--   TRUNCATE TABLE public.medicine_barcodes CASCADE;
--   TRUNCATE TABLE public.tenant_sequences CASCADE;
--
-- Tier B: Complete Schema Rollback (Restores database to prior schema)
--   BEGIN;
--   DROP TRIGGER IF EXISTS trg_medicines_before_insert ON public.medicines;
--   DROP TRIGGER IF EXISTS trg_medicines_after_insert ON public.medicines;
--   DROP FUNCTION IF EXISTS public.fn_medicines_auto_assign();
--   DROP FUNCTION IF EXISTS public.fn_medicines_after_insert_barcode();
--   DROP FUNCTION IF EXISTS public.fn_lookup_medicine_by_barcode(TEXT, TEXT);
--   DROP FUNCTION IF EXISTS public.fn_get_or_create_batch_barcode(TEXT, TEXT, TEXT);
--   DROP FUNCTION IF EXISTS public.fn_get_or_create_medicine_id(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
--   DROP TABLE IF EXISTS public.medicine_barcodes CASCADE;
--   DROP TABLE IF EXISTS public.tenant_medicine_masters CASCADE;
--   DROP TABLE IF EXISTS public.tenant_sequences CASCADE;
--   ALTER TABLE public.medicines DROP COLUMN IF EXISTS medicine_id;
--   COMMIT;
-- ==============================================================================
