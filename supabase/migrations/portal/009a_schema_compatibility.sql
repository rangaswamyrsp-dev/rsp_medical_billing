-- ==============================================================================
-- MIGRATION 009a: Schema Compatibility, Sequence Sync & Performance Indexes
-- Location: supabase/migrations/portal/009a_schema_compatibility.sql
--
-- PURPOSE:
--   1. Synchronize the client ID sequence (seq_client_id) with existing clients
--      (CL1006, CL1007, etc.) to prevent duplicate key collisions.
--   2. Ensure clients.tenant_id column exists and is indexed.
--   3. Ensure portal_notifications uses the verified 'is_read' boolean column.
--   4. Ensure client_installation_logs schema consistency.
--   5. Idempotent: safe to run multiple times without data modification or loss.
--
-- EXECUTION SAFETY:
--   - Does NOT drop tables or columns.
--   - Does NOT delete any client, tenant, billing, or inventory data.
--   - DO NOT EXECUTE until explicitly approved by administrator.
-- ==============================================================================

-- 1. Ensure Client ID sequence exists and is synchronized with highest existing ID
CREATE SEQUENCE IF NOT EXISTS public.seq_client_id START WITH 1008;

DO $$
DECLARE
  v_max_client_num integer := 1007;
  v_found_max integer;
BEGIN
  -- Extract numeric portion from existing client IDs (e.g., 'CL1006' -> 1006, 'CL-1007' -> 1007)
  SELECT MAX(NULLIF(regexp_replace(id, '[^0-9]', '', 'g'), '')::integer)
  INTO v_found_max
  FROM public.clients;

  IF v_found_max IS NOT NULL AND v_found_max > v_max_client_num THEN
    v_max_client_num := v_found_max;
  END IF;

  -- Synchronize sequence so nextval() produces v_max_client_num + 1
  PERFORM setval('public.seq_client_id', v_max_client_num, true);
  RAISE NOTICE 'seq_client_id successfully synchronized to % (next ID will be CL%)', v_max_client_num, v_max_client_num + 1;
END $$;

-- 2. Client ID Generator Function
CREATE OR REPLACE FUNCTION public.fn_generate_client_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN 'CL' || nextval('public.seq_client_id')::text;
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_generate_client_id() TO anon, authenticated, service_role;

-- 3. Ensure clients.tenant_id column exists
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS tenant_id TEXT;

-- 4. Ensure portal_notifications uses verified 'is_read' column
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'portal_notifications' 
      AND column_name = 'read'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'portal_notifications' 
      AND column_name = 'is_read'
  ) THEN
    ALTER TABLE public.portal_notifications RENAME COLUMN "read" TO is_read;
    RAISE NOTICE 'Renamed portal_notifications.read -> is_read';
  ELSIF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'portal_notifications' 
      AND column_name = 'is_read'
  ) THEN
    ALTER TABLE public.portal_notifications ADD COLUMN is_read BOOLEAN NOT NULL DEFAULT false;
    RAISE NOTICE 'Added column is_read to portal_notifications';
  END IF;
END $$;

-- 5. Ensure client_installation_logs schema consistency
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'client_installation_logs' 
      AND column_name = 'stage'
  ) THEN
    ALTER TABLE public.client_installation_logs ADD COLUMN stage TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'client_installation_logs' 
      AND column_name = 'note'
  ) THEN
    ALTER TABLE public.client_installation_logs ADD COLUMN note TEXT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
      AND table_name = 'client_installation_logs' 
      AND column_name = 'updated_by'
  ) THEN
    ALTER TABLE public.client_installation_logs ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'admin';
  END IF;
END $$;

-- 6. Performance & Integrity Indexes
CREATE INDEX IF NOT EXISTS idx_clients_tenant_id 
  ON public.clients(tenant_id);

CREATE INDEX IF NOT EXISTS idx_clients_phone 
  ON public.clients(phone);

CREATE INDEX IF NOT EXISTS idx_clients_partner_id 
  ON public.clients(partner_id);

CREATE INDEX IF NOT EXISTS idx_clients_account_status 
  ON public.clients(account_status);

CREATE INDEX IF NOT EXISTS idx_portal_notifications_unread 
  ON public.portal_notifications(recipient_role, is_read) 
  WHERE is_read = false;

CREATE INDEX IF NOT EXISTS idx_installation_logs_client 
  ON public.client_installation_logs(client_id, created_at DESC);

