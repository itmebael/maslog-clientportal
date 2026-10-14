-- Run in Supabase SQL Editor before deploying the updated registration form.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS address_region TEXT,
  ADD COLUMN IF NOT EXISTS address_region_code TEXT,
  ADD COLUMN IF NOT EXISTS address_province TEXT,
  ADD COLUMN IF NOT EXISTS address_province_code TEXT,
  ADD COLUMN IF NOT EXISTS address_city TEXT,
  ADD COLUMN IF NOT EXISTS address_city_code TEXT,
  ADD COLUMN IF NOT EXISTS address_barangay TEXT,
  ADD COLUMN IF NOT EXISTS address_barangay_code TEXT;
