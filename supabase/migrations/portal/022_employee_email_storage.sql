-- =============================================================================
-- MIGRATION 022: SHOP EMPLOYEE EMAIL STORAGE & COMPATIBILITY EXTENSION
-- Project: RSP MediBill
-- Target Database: PostgreSQL (Supabase Production)
--
-- CORE CHANGES:
--   1. Schema Extension:
--      - Adds employees.email (TEXT)
--      - Adds profiles.email (TEXT)
--   2. Performance & Security Indexes:
--      - employees(email) WHERE email IS NOT NULL
--      - profiles(email) WHERE email IS NOT NULL
--   3. Atomic RPC Update:
--      - Extends fn_create_shop_employee_profile with 8-param signature (p_email TEXT)
--      - Preserves 7-parameter signature overload for backward compatibility
--      - Unambiguous overload resolution: no default parameters on 8th argument
--      - Enforces service_role only execution
--
-- SAFETY & COMPATIBILITY:
--   - 100% transactional (BEGIN ... COMMIT).
--   - Idempotent and non-destructive: zero rows dropped.
-- =============================================================================

BEGIN;

-- 1. Extend employees and profiles with email columns
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'email'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN email TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'email'
  ) THEN
    ALTER TABLE public.profiles
      ADD COLUMN email TEXT;
  END IF;
END;
$migration$;

-- 2. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_employees_email
  ON public.employees (email)
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_email
  ON public.profiles (email)
  WHERE email IS NOT NULL;

-- 3. Atomic RPC: Create or Replace with p_email parameter & immutable identifier protection
CREATE OR REPLACE FUNCTION public.fn_create_shop_employee_profile(
  p_tenant_id TEXT,
  p_employee_id TEXT,
  p_user_id UUID,
  p_name TEXT,
  p_phone TEXT,
  p_role TEXT,
  p_salary NUMERIC,
  p_email TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_now TIMESTAMPTZ := clock_timestamp();
  v_clean_tenant TEXT := TRIM(p_tenant_id);
  v_clean_emp_id TEXT := TRIM(p_employee_id);
  v_clean_name TEXT := TRIM(p_name);
  v_clean_phone TEXT := TRIM(p_phone);
  v_clean_role TEXT := TRIM(p_role);
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_salary NUMERIC := COALESCE(p_salary, 0);
  v_tenant_exists BOOLEAN;
  v_existing_profile_tenant TEXT;
  v_existing_profile_emp_id TEXT;
  v_existing_emp_tenant TEXT;
  v_existing_emp_profile_id UUID;
  v_existing_emp_auth_user_id UUID;
BEGIN
  -- 1. Parameter Validation
  IF v_clean_tenant IS NULL OR v_clean_tenant = ''
     OR v_clean_emp_id IS NULL OR v_clean_emp_id = ''
     OR p_user_id IS NULL
     OR v_clean_name IS NULL OR v_clean_name = ''
     OR v_clean_phone IS NULL OR v_clean_phone = ''
     OR v_clean_role IS NULL OR v_clean_role = ''
  THEN
    RAISE EXCEPTION 'Missing mandatory employee fields (tenant, employeeId, userId, name, phone, role)';
  END IF;

  -- 2. Validate Allowed Roles
  IF v_clean_role NOT IN ('Manager', 'Pharmacist', 'Cashier', 'Admin') THEN
    RAISE EXCEPTION 'Invalid employee role: %. Must be Manager, Pharmacist, Cashier, or Admin', v_clean_role;
  END IF;

  -- 3. Validate Tenant Exists and is Active
  SELECT active INTO v_tenant_exists
  FROM public.tenants
  WHERE id = v_clean_tenant;

  IF v_tenant_exists IS NOT TRUE THEN
    RAISE EXCEPTION 'Target tenant % does not exist or is inactive', v_clean_tenant;
  END IF;

  -- 4. Validate Existing Profile Identifiers (if profile already exists)
  SELECT tenant_id, employee_id
  INTO v_existing_profile_tenant, v_existing_profile_emp_id
  FROM public.profiles
  WHERE id = p_user_id;

  IF v_existing_profile_tenant IS NOT NULL AND v_existing_profile_tenant IS DISTINCT FROM v_clean_tenant THEN
    RAISE EXCEPTION 'Cannot transfer profile % between tenants (% -> %)',
      p_user_id, v_existing_profile_tenant, v_clean_tenant;
  END IF;

  IF v_existing_profile_emp_id IS NOT NULL AND v_existing_profile_emp_id IS DISTINCT FROM v_clean_emp_id THEN
    RAISE EXCEPTION 'Cannot reassign employee_id for profile % (% -> %)',
      p_user_id, v_existing_profile_emp_id, v_clean_emp_id;
  END IF;

  -- 5. Validate Existing Employee Identifiers (if employee already exists)
  SELECT tenant_id, profile_id, auth_user_id
  INTO v_existing_emp_tenant, v_existing_emp_profile_id, v_existing_emp_auth_user_id
  FROM public.employees
  WHERE id = v_clean_emp_id;

  IF v_existing_emp_tenant IS NOT NULL AND v_existing_emp_tenant IS DISTINCT FROM v_clean_tenant THEN
    RAISE EXCEPTION 'Cannot transfer employee % between tenants (% -> %)',
      v_clean_emp_id, v_existing_emp_tenant, v_clean_tenant;
  END IF;

  IF v_existing_emp_auth_user_id IS NOT NULL AND v_existing_emp_auth_user_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Cannot reassign auth_user_id for employee % (% -> %)',
      v_clean_emp_id, v_existing_emp_auth_user_id, p_user_id;
  END IF;

  IF v_existing_emp_profile_id IS NOT NULL AND v_existing_emp_profile_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Cannot reassign profile_id for employee % (% -> %)',
      v_clean_emp_id, v_existing_emp_profile_id, p_user_id;
  END IF;

  -- 6. Upsert into public.profiles (Never update immutable identifiers: tenant_id, employee_id)
  INSERT INTO public.profiles (
    id,
    tenant_id,
    employee_id,
    name,
    email,
    phone,
    role,
    active,
    must_change_password,
    created_at,
    updated_at
  )
  VALUES (
    p_user_id,
    v_clean_tenant,
    v_clean_emp_id,
    v_clean_name,
    NULLIF(v_clean_email, ''),
    v_clean_phone,
    v_clean_role,
    TRUE,
    TRUE,
    v_now,
    v_now
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    email = COALESCE(EXCLUDED.email, profiles.email),
    phone = EXCLUDED.phone,
    role = EXCLUDED.role,
    active = TRUE,
    must_change_password = TRUE,
    updated_at = v_now;

  -- 7. Upsert into public.employees (Never update immutable identifiers: tenant_id, profile_id, auth_user_id)
  INSERT INTO public.employees (
    id,
    tenant_id,
    name,
    email,
    phone,
    role,
    salary,
    active,
    profile_id,
    auth_user_id,
    created_at,
    updated_at
  )
  VALUES (
    v_clean_emp_id,
    v_clean_tenant,
    v_clean_name,
    NULLIF(v_clean_email, ''),
    v_clean_phone,
    v_clean_role,
    v_salary,
    TRUE,
    p_user_id,
    p_user_id,
    v_now,
    v_now
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    email = COALESCE(EXCLUDED.email, employees.email),
    phone = EXCLUDED.phone,
    role = EXCLUDED.role,
    salary = EXCLUDED.salary,
    active = TRUE,
    updated_at = v_now;

  RETURN TRUE;
END;
$function$;

-- Backwards-compatible overload for 7 arguments (with optional salary)
CREATE OR REPLACE FUNCTION public.fn_create_shop_employee_profile(
  p_tenant_id TEXT,
  p_employee_id TEXT,
  p_user_id UUID,
  p_name TEXT,
  p_phone TEXT,
  p_role TEXT,
  p_salary NUMERIC DEFAULT 0
)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.fn_create_shop_employee_profile(p_tenant_id, p_employee_id, p_user_id, p_name, p_phone, p_role, p_salary, NULL);
$$;

ALTER FUNCTION public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT)
  OWNER TO postgres;
ALTER FUNCTION public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  OWNER TO postgres;

-- Restrict RPC execution strictly to service_role
REVOKE ALL ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  TO service_role;

COMMIT;

