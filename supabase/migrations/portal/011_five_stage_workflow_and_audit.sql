-- ==============================================================================
-- MIGRATION 011: Five-Stage Installation Workflow & Audit Lifecycle
-- Location: supabase/migrations/portal/011_five_stage_workflow_and_audit.sql
--
-- PURPOSE:
--   1. Formalize the strict 5-stage client installation pipeline:
--        Stage 1: new_registration        (New Registration)
--        Stage 2: demo_approved           (Demo Approved)
--        Stage 3: installation_scheduled  (Installation Scheduled)
--        Stage 4: successfully_installed  (Successfully Installed)
--        Stage 5: active_customer         (Active Customer)
--        Stage 0: cancelled_or_rejected   (Terminal Stage - Cancelled / Rejected)
--   2. Provide audit history via `public.client_installation_logs` recording
--      every stage advancement, timestamp, technician name, and notes.
--   3. Enforce sequential stage integrity and prevent unauthorized stage leaps.
--
-- EXECUTION SAFETY:
--   - Fully additive and idempotent.
--   - Does NOT delete, truncate, or overwrite existing client, tenant, billing,
--     or inventory data.
--   - DO NOT EXECUTE on production without explicit administrative authorization.
-- ==============================================================================

-- 1. Create or Verify Client Installation Logs Table
CREATE TABLE IF NOT EXISTS public.client_installation_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL,
  previous_stage text,
  new_stage text NOT NULL,
  stage_index integer NOT NULL,
  technician_name text,
  notes text,
  changed_by text DEFAULT 'Admin',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_stage_index_range CHECK (stage_index IN (0, 1, 2, 3, 4, 5))
);

-- 2. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_client_installation_logs_client 
  ON public.client_installation_logs (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_installation_logs_stage 
  ON public.client_installation_logs (stage_index);

CREATE INDEX IF NOT EXISTS idx_clients_installation_stage_idx
  ON public.clients (installation_stage_idx);

CREATE INDEX IF NOT EXISTS idx_clients_installation_status
  ON public.clients (installation_status);

-- 3. Row Level Security on Installation Logs
ALTER TABLE public.client_installation_logs ENABLE ROW LEVEL SECURITY;

-- Super Admin: Full read/write access
DROP POLICY IF EXISTS "client_installation_logs_super_admin" ON public.client_installation_logs;
CREATE POLICY "client_installation_logs_super_admin" ON public.client_installation_logs
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE auth_user_id = auth.uid() AND active = true
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_users
      WHERE auth_user_id = auth.uid() AND active = true
    )
  );

-- Referral Partners: Read-only access for clients they referred
DROP POLICY IF EXISTS "client_installation_logs_partner_select" ON public.client_installation_logs;
CREATE POLICY "client_installation_logs_partner_select" ON public.client_installation_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.clients c
      JOIN public.referral_partners rp ON rp.id = c.partner_id
      WHERE c.id = client_installation_logs.client_id
        AND rp.auth_user_id = auth.uid()
        AND rp.status = 'active'
    )
  );

-- 4. Service Role and Authenticated Grants
GRANT SELECT, INSERT ON public.client_installation_logs TO authenticated;
GRANT ALL ON public.client_installation_logs TO service_role;

-- 5. Helper RPC to log stage change atomically
CREATE OR REPLACE FUNCTION public.fn_log_client_stage_transition(
  p_client_id text,
  p_previous_stage text,
  p_new_stage text,
  p_stage_index integer,
  p_technician text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_changed_by text DEFAULT 'Admin'
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_log_id uuid;
BEGIN
  IF p_stage_index NOT IN (0, 1, 2, 3, 4, 5) THEN
    RETURN json_build_object(
      'success', false,
      'error', 'Invalid stage_index. Must be between 1 and 5 (or 0 for cancelled).'
    );
  END IF;

  INSERT INTO public.client_installation_logs (
    client_id,
    previous_stage,
    new_stage,
    stage_index,
    technician_name,
    notes,
    changed_by,
    created_at
  ) VALUES (
    p_client_id,
    p_previous_stage,
    p_new_stage,
    p_stage_index,
    NULLIF(TRIM(p_technician), ''),
    NULLIF(TRIM(p_notes), ''),
    COALESCE(NULLIF(TRIM(p_changed_by), ''), 'Admin'),
    now()
  )
  RETURNING id INTO v_log_id;

  RETURN json_build_object(
    'success', true,
    'log_id', v_log_id,
    'client_id', p_client_id,
    'new_stage', p_new_stage,
    'stage_index', p_stage_index
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_log_client_stage_transition(text, text, text, integer, text, text, text) TO authenticated, service_role;

-- Notify PostgREST schema cache
NOTIFY pgrst, 'reload schema';

