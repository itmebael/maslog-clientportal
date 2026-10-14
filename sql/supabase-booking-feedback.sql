-- Maslog Cold Spring: booking feedback migration
-- Run this migration in Supabase SQL Editor after the base schema.

CREATE TABLE IF NOT EXISTS booking_feedback (
  id              BIGSERIAL PRIMARY KEY,
  booking_id      BIGINT NOT NULL UNIQUE,
  client_user_id  BIGINT NULL,
  rating          SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         TEXT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_booking_feedback_client
  ON booking_feedback(client_user_id);

DO $$
BEGIN
  IF to_regclass('public.bookings') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'booking_feedback_booking_id_fkey'
         AND conrelid = 'public.booking_feedback'::regclass
     ) THEN
    ALTER TABLE booking_feedback
      ADD CONSTRAINT booking_feedback_booking_id_fkey
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE;
  END IF;

  IF to_regclass('public.users') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'booking_feedback_client_user_id_fkey'
         AND conrelid = 'public.booking_feedback'::regclass
     ) THEN
    ALTER TABLE booking_feedback
      ADD CONSTRAINT booking_feedback_client_user_id_fkey
      FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_booking_feedback_updated ON booking_feedback;
CREATE TRIGGER trg_booking_feedback_updated
  BEFORE UPDATE ON booking_feedback
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

ALTER TABLE booking_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS maslog_anon_all ON booking_feedback;
CREATE POLICY maslog_anon_all ON booking_feedback
  FOR ALL TO anon, authenticated
  USING (true)
  WITH CHECK (true);
