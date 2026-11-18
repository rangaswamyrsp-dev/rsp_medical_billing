
-- =============================================================================
-- MIGRATION 010: SHOP ADMIN AUTHENTICATION BACKEND
-- RSP MediBill
--
-- Adds:
--   1. profiles.must_change_password
--   2. profiles performance indexes
--   3. Distributed authentication rate limits
--   4. Shop provisioning lease locks
--   5. Secure provisioning lock functions
--   6. Atomic Shop Admin profile creation
--
-- Does NOT modify existing tenant, billing, inventory, customer or employee
-- records.
--
-- IMPORTANT:
--   Review and test in staging before production execution.
--   Shop allowlisting must also be enforced by the provisioning Edge Function.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. PROFILES: FIRST-LOGIN PASSWORD RESET FLAG
-- =============================================================================

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'must_change_password'
  ) THEN
    SET LOCAL lock_timeout = '3s';

    ALTER TABLE public.profiles
      ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END;
$migration$;

-- =============================================================================
-- 2. PROFILES INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_profiles_tenant_role
  ON public.profiles (tenant_id, role);

CREATE INDEX IF NOT EXISTS idx_profiles_active
  ON public.profiles (active)
  WHERE active IS TRUE;

-- Preserve existing profiles RLS policies.
-- Do not add permissive policies here.

-- =============================================================================
-- 3. DISTRIBUTED AUTHENTICATION RATE LIMITS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  key          TEXT PRIMARY KEY,
  attempts     INT NOT NULL DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.auth_rate_limits
  FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.auth_rate_limits
  TO service_role;

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window
  ON public.auth_rate_limits (window_start);

-- =============================================================================
-- 4. ATOMIC FIXED-WINDOW RATE LIMIT FUNCTION
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_check_auth_rate_limit(
  p_key TEXT,
  p_max_attempts INT,
  p_window_seconds INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_attempts INT;
  v_window_start TIMESTAMPTZ;
  v_window_interval INTERVAL;
BEGIN
  IF p_key IS NULL
     OR TRIM(p_key) = ''
     OR p_max_attempts IS NULL
     OR p_max_attempts <= 0
     OR p_window_seconds IS NULL
     OR p_window_seconds <= 0
  THEN
    RETURN FALSE;
  END IF;

  v_window_interval :=
    (p_window_seconds || ' seconds')::INTERVAL;

  INSERT INTO public.auth_rate_limits (
    key,
    attempts,
    window_start,
    updated_at
  )
  VALUES (
    TRIM(p_key),
    1,
    clock_timestamp(),
    clock_timestamp()
  )
  ON CONFLICT (key) DO UPDATE
  SET
    attempts = CASE
      WHEN public.auth_rate_limits.window_start
           + v_window_interval < clock_timestamp()
      THEN 1
      ELSE public.auth_rate_limits.attempts + 1
    END,

    window_start = CASE
      WHEN public.auth_rate_limits.window_start
           + v_window_interval < clock_timestamp()
      THEN clock_timestamp()
      ELSE public.auth_rate_limits.window_start
    END,

    updated_at = clock_timestamp()

  RETURNING attempts, window_start
  INTO v_attempts, v_window_start;

  -- Opportunistic cleanup of old rate-limit records.
  IF random() < 0.05 THEN
    DELETE FROM public.auth_rate_limits
    WHERE window_start <
      clock_timestamp() - INTERVAL '1 hour';
  END IF;

  RETURN v_attempts <= p_max_attempts;
END;
$function$;

ALTER FUNCTION public.fn_check_auth_rate_limit(TEXT, INT, INT)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION
  public.fn_check_auth_rate_limit(TEXT, INT, INT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_check_auth_rate_limit(TEXT, INT, INT)
  TO service_role;

-- =============================================================================
-- 5. SHOP PROVISIONING LOCK TABLE
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.shop_provisioning_locks (
  tenant_id   TEXT PRIMARY KEY,
  owner_token TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.shop_provisioning_locks
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.shop_provisioning_locks
  FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.shop_provisioning_locks
  TO service_role;

CREATE INDEX IF NOT EXISTS idx_shop_provisioning_locks_expiry
  ON public.shop_provisioning_locks (expires_at);

-- =============================================================================
-- 6. ACQUIRE PROVISIONING LOCK
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_acquire_provision_lock(
  p_tenant_id TEXT,
  p_owner_token TEXT,
  p_lease_seconds INT DEFAULT 60
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_lease_interval INTERVAL;
  v_row_count BIGINT := 0;
BEGIN
  IF p_tenant_id IS NULL
     OR TRIM(p_tenant_id) = ''
     OR p_owner_token IS NULL
     OR TRIM(p_owner_token) = ''
     OR p_lease_seconds IS NULL
     OR p_lease_seconds <= 0
  THEN
    RETURN FALSE;
  END IF;

  v_lease_interval :=
    (GREATEST(p_lease_seconds, 15) || ' seconds')::INTERVAL;

  INSERT INTO public.shop_provisioning_locks (
    tenant_id,
    owner_token,
    expires_at,
    created_at
  )
  VALUES (
    TRIM(p_tenant_id),
    TRIM(p_owner_token),
    clock_timestamp() + v_lease_interval,
    clock_timestamp()
  )
  ON CONFLICT (tenant_id) DO UPDATE
  SET
    owner_token = EXCLUDED.owner_token,
    expires_at = clock_timestamp() + v_lease_interval,
    created_at = clock_timestamp()
  WHERE public.shop_provisioning_locks.expires_at
        < clock_timestamp();

  GET DIAGNOSTICS v_row_count = ROW_COUNT;

  IF random() < 0.05 THEN
    DELETE FROM public.shop_provisioning_locks
    WHERE expires_at <
      clock_timestamp() - INTERVAL '5 minutes';
  END IF;

  RETURN v_row_count > 0;
END;
$function$;

ALTER FUNCTION public.fn_acquire_provision_lock(TEXT, TEXT, INT)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION
  public.fn_acquire_provision_lock(TEXT, TEXT, INT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_acquire_provision_lock(TEXT, TEXT, INT)
  TO service_role;

-- =============================================================================
-- 7. RENEW PROVISIONING LOCK
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_renew_provision_lock(
  p_tenant_id TEXT,
  p_owner_token TEXT,
  p_extension_seconds INT DEFAULT 60
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_extension_interval INTERVAL;
  v_row_count BIGINT := 0;
BEGIN
  IF p_tenant_id IS NULL
     OR TRIM(p_tenant_id) = ''
     OR p_owner_token IS NULL
     OR TRIM(p_owner_token) = ''
     OR p_extension_seconds IS NULL
     OR p_extension_seconds <= 0
  THEN
    RETURN FALSE;
  END IF;

  v_extension_interval :=
    (GREATEST(p_extension_seconds, 15) || ' seconds')::INTERVAL;

  UPDATE public.shop_provisioning_locks
  SET expires_at = clock_timestamp() + v_extension_interval
  WHERE tenant_id = TRIM(p_tenant_id)
    AND owner_token = TRIM(p_owner_token)
    AND expires_at >= clock_timestamp();

  GET DIAGNOSTICS v_row_count = ROW_COUNT;

  RETURN v_row_count > 0;
END;
$function$;

ALTER FUNCTION public.fn_renew_provision_lock(TEXT, TEXT, INT)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION
  public.fn_renew_provision_lock(TEXT, TEXT, INT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_renew_provision_lock(TEXT, TEXT, INT)
  TO service_role;

-- =============================================================================
-- 8. RELEASE PROVISIONING LOCK
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_release_provision_lock(
  p_tenant_id TEXT,
  p_owner_token TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_row_count BIGINT := 0;
BEGIN
  IF p_tenant_id IS NULL
     OR TRIM(p_tenant_id) = ''
     OR p_owner_token IS NULL
     OR TRIM(p_owner_token) = ''
  THEN
    RETURN FALSE;
  END IF;

  DELETE FROM public.shop_provisioning_locks
  WHERE tenant_id = TRIM(p_tenant_id)
    AND owner_token = TRIM(p_owner_token);

  GET DIAGNOSTICS v_row_count = ROW_COUNT;

  RETURN v_row_count > 0;
END;
$function$;

ALTER FUNCTION public.fn_release_provision_lock(TEXT, TEXT)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION
  public.fn_release_provision_lock(TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_release_provision_lock(TEXT, TEXT)
  TO service_role;

-- =============================================================================
-- 9. ATOMIC SHOP ADMIN PROFILE CREATION
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_create_shop_admin_profile(
  p_tenant_id TEXT,
  p_owner_token TEXT,
  p_user_id UUID,
  p_admin_name TEXT,
  p_phone TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_lock_row public.shop_provisioning_locks%ROWTYPE;
  v_now TIMESTAMPTZ;
  v_row_count BIGINT := 0;
BEGIN
  IF p_tenant_id IS NULL
     OR TRIM(p_tenant_id) = ''
     OR p_owner_token IS NULL
     OR TRIM(p_owner_token) = ''
     OR p_user_id IS NULL
     OR p_admin_name IS NULL
     OR TRIM(p_admin_name) = ''
     OR p_phone IS NULL
     OR TRIM(p_phone) = ''
  THEN
    RETURN FALSE;
  END IF;

  SELECT *
  INTO v_lock_row
  FROM public.shop_provisioning_locks
  WHERE tenant_id = TRIM(p_tenant_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  v_now := clock_timestamp();

  IF v_lock_row.owner_token <> TRIM(p_owner_token)
     OR v_lock_row.expires_at < v_now
  THEN
    RETURN FALSE;
  END IF;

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
    TRIM(p_tenant_id),
    'ADMIN',
    TRIM(p_admin_name),
    TRIM(p_phone),
    'Admin',
    TRUE,
    TRUE,
    v_now,
    v_now
  )
  ON CONFLICT (id) DO NOTHING;

  GET DIAGNOSTICS v_row_count = ROW_COUNT;

  RETURN v_row_count > 0;
END;
$function$;

ALTER FUNCTION public.fn_create_shop_admin_profile(TEXT, TEXT, UUID, TEXT, TEXT)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION
  public.fn_create_shop_admin_profile(TEXT, TEXT, UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fn_create_shop_admin_profile(TEXT, TEXT, UUID, TEXT, TEXT)
  TO service_role;

-- =============================================================================
-- 10. COMPLETE
-- =============================================================================

COMMIT;

-- Existing profiles RLS policies remain unchanged.
-- Existing tenants and business records remain unchanged.
-- Edge Function must enforce the exact approved tenant allowlist:
-- T908675 and T721964.
-- Never provision T_PROBE_8226.
