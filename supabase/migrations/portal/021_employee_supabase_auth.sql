-- =============================================================================
-- MIGRATION 021 (FINAL PRODUCTION RELEASE): SHOP EMPLOYEE SUPABASE AUTH
-- Project: RSP MediBill
-- Target Database: PostgreSQL (Supabase Production)
--
-- CORE CHANGES:
--   1. Schema Extension:
--      - Adds employees.auth_user_id (UUID FK -> auth.users)
--      - Adds employees.salary (NUMERIC(12,2) DEFAULT 0.00)
--   2. Performance & Security Indexes:
--      - employees(auth_user_id), employees(tenant_id, phone), employees(tenant_id, active)
--      - profiles(employee_id), profiles(tenant_id, phone)
--   3. Anti-Tampering Triggers:
--      - trg_guard_employee_fields: prevents tenant_id and auth_user_id swaps
--      - trg_guard_profile_fields:  prevents tenant_id and employee_id swaps
--   4. Atomic RPC:
--      - fn_create_shop_employee_profile: security definer, restricted to service_role ONLY
--   5. Row Level Security on public.employees:
--      - Super Admin: ALL
--      - Shop Admin: ALL (tenant-scoped)
--      - Shop Staff: SELECT (tenant-scoped)
--      - Anonymous: ZERO access (policy removed, all grants revoked)
--   6. Row Level Security on public.profiles:
--      - Super Admin: ALL
--      - Shop Admin: SELECT (tenant-scoped)
--      - Authenticated User: SELECT (id = auth.uid() AND active IS TRUE)
--      - Anonymous: ZERO access (all grants revoked)
--      - Client direct writes (INSERT/UPDATE/DELETE): REVOKED
--   7. Table Grants & Least Privilege:
--      - Revokes TRUNCATE, TRIGGER, REFERENCES on employees from authenticated
--      - Revokes ALL on employees and profiles from anon and PUBLIC
--
-- SAFETY & COMPATIBILITY:
--   - 100% transactional (BEGIN ... COMMIT).
--   - Idempotent and non-destructive: zero rows, tables, or columns dropped.
--   - Preserves all existing employee IDs (E101, E001, etc.) and Admin accounts.
-- =============================================================================

BEGIN;

-- =============================================================================
-- SECTION 1: EXTEND PUBLIC.EMPLOYEES COLUMNS
-- =============================================================================

DO $migration$
BEGIN
  -- Add auth_user_id foreign key to auth.users if not already present
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'auth_user_id'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;

  -- Add salary numeric field if not already present
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'salary'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN salary NUMERIC(12, 2) NOT NULL DEFAULT 0.00;
  END IF;
END;
$migration$;

-- =============================================================================
-- SECTION 2: PERFORMANCE & SECURITY INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_employees_auth_user_id
  ON public.employees (auth_user_id);

CREATE INDEX IF NOT EXISTS idx_employees_tenant_phone
  ON public.employees (tenant_id, phone);

CREATE INDEX IF NOT EXISTS idx_employees_tenant_active
  ON public.employees (tenant_id, active)
  WHERE active IS TRUE;

CREATE INDEX IF NOT EXISTS idx_profiles_employee_id
  ON public.profiles (employee_id)
  WHERE employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_tenant_phone
  ON public.profiles (tenant_id, phone);

-- =============================================================================
-- SECTION 3: ANTI-TAMPERING TRIGGERS (PROFILES & EMPLOYEES)
-- =============================================================================

-- 3A. Prevent tenant_id and auth_user_id swaps on public.employees
CREATE OR REPLACE FUNCTION public.fn_guard_employee_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  -- Prevent changing tenant_id once assigned
  IF OLD.tenant_id IS NOT NULL AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'Cannot transfer employee % between tenants (% -> %)',
      OLD.id, OLD.tenant_id, NEW.tenant_id;
  END IF;

  -- Prevent reassigning auth_user_id for employee if already bound
  IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
    RAISE EXCEPTION 'Cannot reassign auth_user_id for employee % (% -> %)',
      OLD.id, OLD.auth_user_id, NEW.auth_user_id;
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_employee_fields ON public.employees;
CREATE TRIGGER trg_guard_employee_fields
  BEFORE UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_employee_fields();

-- 3B. Prevent tenant_id and employee_id swaps on public.profiles
CREATE OR REPLACE FUNCTION public.fn_guard_profile_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  -- Prevent changing tenant_id once assigned
  IF OLD.tenant_id IS NOT NULL AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'Cannot transfer profile % between tenants (% -> %)',
      OLD.id, OLD.tenant_id, NEW.tenant_id;
  END IF;

  -- Prevent reassigning employee_id for profile if already bound
  IF OLD.employee_id IS NOT NULL AND NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
    RAISE EXCEPTION 'Cannot reassign employee_id for profile % (% -> %)',
      OLD.id, OLD.employee_id, NEW.employee_id;
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_profile_fields ON public.profiles;
CREATE TRIGGER trg_guard_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_profile_fields();

-- =============================================================================
-- SECTION 4: ATOMIC SHOP EMPLOYEE PROFILE RPC (SERVICE_ROLE ONLY)
-- =============================================================================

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
  v_salary NUMERIC := COALESCE(p_salary, 0);
  v_tenant_exists BOOLEAN;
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

  -- 4. Upsert into public.profiles
  INSERT INTO public.profiles (
    id,
    tenant_id,
    employee_id,
    name,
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
    v_clean_phone,
    v_clean_role,
    TRUE,
    TRUE,
    v_now,
    v_now
  )
  ON CONFLICT (id) DO UPDATE SET
    tenant_id = EXCLUDED.tenant_id,
    employee_id = EXCLUDED.employee_id,
    name = EXCLUDED.name,
    phone = EXCLUDED.phone,
    role = EXCLUDED.role,
    active = TRUE,
    must_change_password = TRUE,
    updated_at = v_now;

  -- 5. Upsert into public.employees
  INSERT INTO public.employees (
    id,
    tenant_id,
    name,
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
    tenant_id = EXCLUDED.tenant_id,
    name = EXCLUDED.name,
    phone = EXCLUDED.phone,
    role = EXCLUDED.role,
    salary = EXCLUDED.salary,
    active = TRUE,
    profile_id = EXCLUDED.profile_id,
    auth_user_id = EXCLUDED.auth_user_id,
    updated_at = v_now;

  RETURN TRUE;
END;
$function$;

ALTER FUNCTION public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  OWNER TO postgres;

-- Restrict RPC execution strictly to service_role
REVOKE ALL ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_create_shop_employee_profile(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, NUMERIC)
  TO service_role;

-- =============================================================================
-- SECTION 5: ROW LEVEL SECURITY ON PUBLIC.EMPLOYEES
-- =============================================================================

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

-- 5A. Clean up all potential duplicate or legacy policies on employees
DROP POLICY IF EXISTS super_admin_all_employees ON public.employees;
DROP POLICY IF EXISTS shop_admin_manage_employees ON public.employees;
DROP POLICY IF EXISTS shop_staff_select_employees ON public.employees;
DROP POLICY IF EXISTS anon_select_employees ON public.employees;
DROP POLICY IF EXISTS employees_superadmin_all ON public.employees;
DROP POLICY IF EXISTS employees_tenant_select ON public.employees;
DROP POLICY IF EXISTS employees_tenant_insert ON public.employees;
DROP POLICY IF EXISTS employees_tenant_update ON public.employees;
DROP POLICY IF EXISTS employees_tenant_delete ON public.employees;
DROP POLICY IF EXISTS employees_tenant_all ON public.employees;
DROP POLICY IF EXISTS employees_allow_anon ON public.employees;
DROP POLICY IF EXISTS allow_anon_employees ON public.employees;

-- 5B. Super Admin: full access across all shops
CREATE POLICY super_admin_all_employees
  ON public.employees
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.portal_admin_users pau
      WHERE pau.user_id = auth.uid() AND pau.is_active = TRUE
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.portal_admin_users pau
      WHERE pau.user_id = auth.uid() AND pau.is_active = TRUE
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
  );

-- 5C. Shop Admin: full management within own shop tenant
CREATE POLICY shop_admin_manage_employees
  ON public.employees
  FOR ALL
  TO authenticated
  USING (
    public.is_authorized_tenant_user(tenant_id, ARRAY['Admin'])
  )
  WITH CHECK (
    public.is_authorized_tenant_user(tenant_id, ARRAY['Admin'])
  );

-- 5D. Shop Staff (Manager, Pharmacist, Cashier): read-only directory within own shop
CREATE POLICY shop_staff_select_employees
  ON public.employees
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_tenant_user(tenant_id)
  );

-- (Notice: NO anonymous policy is created for public.employees)

-- =============================================================================
-- SECTION 6: ROW LEVEL SECURITY ON PUBLIC.PROFILES
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 6A. Clean up all potential duplicate or legacy policies on profiles
DROP POLICY IF EXISTS super_admin_all_profiles ON public.profiles;
DROP POLICY IF EXISTS shop_admin_select_profiles ON public.profiles;
DROP POLICY IF EXISTS users_select_own_profile ON public.profiles;
DROP POLICY IF EXISTS anon_select_profiles ON public.profiles;
DROP POLICY IF EXISTS profiles_allow_anon ON public.profiles;
DROP POLICY IF EXISTS allow_anon_profiles ON public.profiles;
DROP POLICY IF EXISTS profiles_superadmin_all ON public.profiles;
DROP POLICY IF EXISTS profiles_tenant_select ON public.profiles;
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
DROP POLICY IF EXISTS profiles_read_own ON public.profiles;

-- 6B. Super Admin: full access across all profiles
CREATE POLICY super_admin_all_profiles
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.portal_admin_users pau
      WHERE pau.user_id = auth.uid() AND pau.is_active = TRUE
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.portal_admin_users pau
      WHERE pau.user_id = auth.uid() AND pau.is_active = TRUE
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
  );

-- 6C. Shop Admin: SELECT profiles within own shop tenant
CREATE POLICY shop_admin_select_profiles
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_tenant_user(tenant_id, ARRAY['Admin'])
  );

-- 6D. Authenticated Shop User: SELECT own profile (requires id = auth.uid() AND active = true)
CREATE POLICY users_select_own_profile
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid() AND active IS TRUE
  );

-- =============================================================================
-- SECTION 7: REVOKE UNSECURE GRANTS & ENFORCE LEAST PRIVILEGE
-- =============================================================================

-- 7A. Revoke ALL table privileges on employees and profiles from anon and PUBLIC
REVOKE ALL ON TABLE public.employees FROM anon, PUBLIC;
REVOKE ALL ON TABLE public.profiles FROM anon, PUBLIC;

-- 7B. Authenticated roles on public.employees:
-- Grant standard CRUD (SELECT, INSERT, UPDATE, DELETE) guarded by policies 5B, 5C, 5D
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.employees TO authenticated;

-- Explicitly revoke TRUNCATE, TRIGGER, and REFERENCES from authenticated on public.employees
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.employees FROM authenticated;

-- 7C. Authenticated roles on public.profiles:
-- Grant SELECT guarded by policies 6B, 6C, 6D
GRANT SELECT ON TABLE public.profiles TO authenticated;

-- Explicitly revoke direct client writes (INSERT, UPDATE, DELETE) and unsafe privileges
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON TABLE public.profiles FROM authenticated;

-- 7D. service_role retains full maintenance access
GRANT ALL ON TABLE public.employees TO service_role;
GRANT ALL ON TABLE public.profiles TO service_role;

COMMIT;
