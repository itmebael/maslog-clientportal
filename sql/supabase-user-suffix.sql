-- Run in the Supabase SQL Editor to store an optional name suffix for users.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS suffix VARCHAR(10);
