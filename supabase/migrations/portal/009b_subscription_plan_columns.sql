-- ==============================================================================
-- MIGRATION 009b: Subscription Plan Columns, Constraints & Trigger
-- Location: supabase/migrations/portal/009b_subscription_plan_columns.sql
--
-- PURPOSE:
--   1. Add additive columns to public.subscription_plans to support custom
--      durations, original price, discount display, and feature lists.
--   2. Add non-destructive constraints (non-negative price, bonus, valid cycles).
--   3. Establish automatic updated_at timestamp trigger.
--   4. Backfill duration metadata ONLY for existing plans without touching prices.
--
-- STRICT SAFETY RULES:
--   - Does NOT invent subscription prices or commission amounts.
--   - Does NOT insert fake or unapproved plans.
--   - Does NOT alter existing plan prices or partner bonuses.
--   - DO NOT EXECUTE until explicitly approved by administrator.
-- ==============================================================================

-- 1. Additive columns for subscription_plans
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS duration_days INTEGER,
  ADD COLUMN IF NOT EXISTS duration_text TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 2. Add validation constraints safely (idempotent block)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_plans_price_nonnegative'
  ) THEN
    ALTER TABLE public.subscription_plans
      ADD CONSTRAINT chk_plans_price_nonnegative CHECK (price >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_plans_bonus_nonnegative'
  ) THEN
    ALTER TABLE public.subscription_plans
      ADD CONSTRAINT chk_plans_bonus_nonnegative CHECK (default_partner_bonus >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_plans_discount_valid'
  ) THEN
    ALTER TABLE public.subscription_plans
      ADD CONSTRAINT chk_plans_discount_valid CHECK (
        discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_plans_billing_cycle'
  ) THEN
    ALTER TABLE public.subscription_plans
      ADD CONSTRAINT chk_plans_billing_cycle CHECK (
        billing_cycle IN ('monthly', 'yearly', 'custom')
      );
  END IF;
END $$;

-- 3. Automatic updated_at trigger for subscription_plans
CREATE OR REPLACE FUNCTION public.fn_subscription_plans_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subscription_plans_updated_at ON public.subscription_plans;
CREATE TRIGGER trg_subscription_plans_updated_at
  BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_subscription_plans_touch_updated_at();

-- 4. Safe metadata backfill for existing rows ONLY (preserves existing prices & bonus)
UPDATE public.subscription_plans
SET
  duration_days = CASE
    WHEN duration_days IS NOT NULL THEN duration_days
    WHEN billing_cycle = 'monthly' THEN 30
    WHEN billing_cycle = 'yearly' THEN 365
    ELSE 30
  END,
  duration_text = CASE
    WHEN duration_text IS NOT NULL THEN duration_text
    WHEN billing_cycle = 'monthly' THEN '30 Days'
    WHEN billing_cycle = 'yearly' THEN '365 Days'
    ELSE 'Custom Duration'
  END,
  features = CASE
    WHEN features IS NOT NULL AND jsonb_typeof(features) = 'array' THEN features
    ELSE '["Full Billing & POS", "Inventory & Expiry Tracking", "Reports & GST GSTR-1", "Standard Phone Support"]'::jsonb
  END,
  updated_at = COALESCE(updated_at, NOW())
WHERE duration_days IS NULL 
   OR duration_text IS NULL 
   OR features IS NULL 
   OR features = '[]'::jsonb;

-- 5. Force PostgREST schema cache reload so new columns are immediately queryable
NOTIFY pgrst, 'reload schema';

