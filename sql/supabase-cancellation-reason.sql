-- Run before using the cancellation reason popup.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT
  CHECK (cancellation_reason IS NULL OR length(btrim(cancellation_reason)) BETWEEN 1 AND 1000);
