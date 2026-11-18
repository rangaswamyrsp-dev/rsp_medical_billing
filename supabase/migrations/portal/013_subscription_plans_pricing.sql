-- ==============================================================================
-- MIGRATION 013: Consolidated Subscription Plans Pricing Schema & PostgREST Cache
-- Location: supabase/migrations/portal/013_subscription_plans_pricing.sql
--
-- PURPOSE:
--   1. Fix PostgREST schema cache error:
--      "Could not find the 'discount_percent' column of 'subscription_plans' in the schema cache."
--   2. Additively ensure all required pricing columns exist on public.subscription_plans:
--        - discount_percent  (numeric(5,2), 0-100%)
--        - original_price    (numeric(10,2))
--        - duration_days     (integer, default 30)
--        - duration_text     (text, e.g. '1 Month', '1 Year')
--        - features          (jsonb, default '[]'::jsonb)
--        - description       (text)
--   3. Reload PostgREST schema cache immediately via `NOTIFY pgrst, 'reload schema';`
--
-- EXECUTION SAFETY:
--   - Fully additive (ADD COLUMN IF NOT EXISTS).
--   - Does NOT delete, rename, or drop existing plans or pricing columns.
--   - DO NOT EXECUTE on production without explicit administrative authorization.
-- ==============================================================================

-- 1. Ensure columns exist on public.subscription_plans
ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5,2) DEFAULT 0;

ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10,2);

ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS duration_days INTEGER DEFAULT 30;

ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS duration_text TEXT;

ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS features JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.subscription_plans 
  ADD COLUMN IF NOT EXISTS description TEXT;

-- 2. Add safe check constraints (only if they do not already exist)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscription_plans_discount_percent'
  ) THEN
    ALTER TABLE public.subscription_plans 
      ADD CONSTRAINT chk_subscription_plans_discount_percent 
      CHECK (discount_percent >= 0 AND discount_percent <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscription_plans_original_price'
  ) THEN
    ALTER TABLE public.subscription_plans 
      ADD CONSTRAINT chk_subscription_plans_original_price 
      CHECK (original_price IS NULL OR original_price >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_subscription_plans_duration_days'
  ) THEN
    ALTER TABLE public.subscription_plans 
      ADD CONSTRAINT chk_subscription_plans_duration_days 
      CHECK (duration_days IS NULL OR duration_days > 0);
  END IF;
END $$;

-- 3. Grants and Schema Cache Reload
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_plans TO authenticated;
GRANT ALL ON public.subscription_plans TO service_role;

NOTIFY pgrst, 'reload schema';

