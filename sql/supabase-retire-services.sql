-- Run once on an existing installation after the availability/release migrations.
-- Replace retired service logic while preserving property availability and all
-- historical bookings, receipt line items, amounts and property catalog data.
-- Retired partnership columns and their stored values are removed from bookings.
-- Run this whole file in the Supabase SQL Editor. Publishing it to GitHub
-- does not update the database. The deleted partnership table is not needed.
BEGIN;
-- Replace functions in the application's schema even when the SQL Editor's
-- session has a different search_path.
SET LOCAL search_path = public, pg_catalog;
-- Confirmed leftover from the live database: remove its triggers first so
-- the obsolete function can be dropped without CASCADE.
DO $$
DECLARE retired_trigger RECORD;
BEGIN
 FOR retired_trigger IN
  SELECT ns.nspname, c.relname, t.tgname
  FROM pg_trigger t
  JOIN pg_proc p ON p.oid = t.tgfoid
  JOIN pg_namespace fn ON fn.oid = p.pronamespace
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace ns ON ns.oid = c.relnamespace
  WHERE fn.nspname = 'public'
    AND p.proname = 'check_partnership_operating_hours'
    AND NOT t.tgisinternal
 LOOP
  EXECUTE format('DROP TRIGGER %I ON %I.%I',
                 retired_trigger.tgname, retired_trigger.nspname, retired_trigger.relname);
 END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.check_partnership_operating_hours() RESTRICT;
-- Remove legacy booking triggers even if they were installed under different
-- names. Their PL/pgSQL declarations can reference the deleted table's row type
-- and fail before any IF condition can skip the retired partnership logic.
-- Only triggers directly referencing that table are removed; no CASCADE and
-- no booking, payment or receipt records are deleted.
DO $$
DECLARE legacy_trigger RECORD;
BEGIN
 FOR legacy_trigger IN
  SELECT t.tgname
  FROM pg_trigger t
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE t.tgrelid = 'public.bookings'::regclass
    AND NOT t.tgisinternal
    AND p.prosrc ~* '\m(partnership_fees|include_partner|partnership_id|partnership_released|partner_rate_type|partner_start_hour|partner_hours)\M'
 LOOP
  EXECUTE format('DROP TRIGGER %I ON public.bookings', legacy_trigger.tgname);
 END LOOP;
END $$;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS property_ids BIGINT[];
CREATE OR REPLACE FUNCTION validate_client_resources() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.booking_status NOT IN ('pending','confirmed') THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF NEW.property_ids IS NOT DISTINCT FROM OLD.property_ids AND NEW.property_id IS NOT DISTINCT FROM OLD.property_id
   AND NEW.booking_date IS NOT DISTINCT FROM OLD.booking_date
  THEN RETURN NEW; END IF;
 END IF;
 IF cardinality(NEW.property_ids)>0 THEN
  IF EXISTS(SELECT 1 FROM unnest(NEW.property_ids) selected(id) LEFT JOIN staff_properties p ON p.id=selected.id WHERE p.id IS NULL OR NOT p.is_available) THEN
   RAISE EXCEPTION 'A selected cottage is unavailable';
  END IF;
  NEW.property_id := NEW.property_ids[1];
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS validate_client_resources ON bookings;
CREATE TRIGGER validate_client_resources BEFORE INSERT OR UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION validate_client_resources();
CREATE OR REPLACE FUNCTION sync_booking_availability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 DELETE FROM resource_reservations WHERE booking_id = NEW.id;
 IF NEW.booking_status IN ('pending','confirmed','completed') THEN
  IF NEW.property_id IS NOT NULL AND NOT NEW.property_released THEN
   INSERT INTO resource_reservations(resource_key,service_date,hours,booking_id)
   SELECT 'property:' || id, NEW.booking_date, int4range(0,24,'[)'), NEW.id
   FROM (SELECT DISTINCT unnest(CASE WHEN cardinality(NEW.property_ids)>0 THEN NEW.property_ids ELSE ARRAY[NEW.property_id] END) AS id) selected;
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS booking_availability ON bookings;
CREATE TRIGGER booking_availability AFTER INSERT OR UPDATE OF property_ids,property_id,booking_date,booking_status,property_released ON bookings FOR EACH ROW EXECUTE FUNCTION sync_booking_availability();

CREATE OR REPLACE FUNCTION sync_walk_in_item_availability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE trx walk_in_transactions;
BEGIN
 DELETE FROM resource_reservations WHERE walk_in_item_id = NEW.id;
 SELECT * INTO trx FROM walk_in_transactions WHERE id = NEW.transaction_id;
 IF trx.status = 'completed' AND NOT NEW.rental_released THEN
  IF NEW.property_id IS NOT NULL THEN
   INSERT INTO resource_reservations(resource_key,service_date,hours,walk_in_item_id)
   VALUES ('property:' || NEW.property_id,trx.service_date,int4range(0,24,'[)'),NEW.id);
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS walk_in_item_availability ON walk_in_items;
CREATE TRIGGER walk_in_item_availability AFTER INSERT OR UPDATE ON walk_in_items FOR EACH ROW EXECUTE FUNCTION sync_walk_in_item_availability();
CREATE OR REPLACE FUNCTION sync_walk_in_availability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 UPDATE walk_in_items SET transaction_id = transaction_id WHERE transaction_id = NEW.id;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS walk_in_availability ON walk_in_transactions;
CREATE TRIGGER walk_in_availability AFTER UPDATE OF status,service_date ON walk_in_transactions FOR EACH ROW EXECUTE FUNCTION sync_walk_in_availability();

CREATE OR REPLACE FUNCTION create_reserved_walk_in(payload JSONB) RETURNS JSONB
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE trx walk_in_transactions; item JSONB;
BEGIN
 INSERT INTO walk_in_transactions(trx_code,cashier_user_id,guest_name,payment_method,subtotal,tax_amount,discount_amount,total_amount,status,service_date)
 VALUES(payload->>'code',(payload->>'cashierId')::bigint,payload->>'guestName',(payload->>'paymentMethod')::payment_method,
 (payload->>'subtotal')::numeric,(payload->>'tax')::numeric,(payload->>'discount')::numeric,(payload->>'total')::numeric,'completed',(payload->>'serviceDate')::date)
 RETURNING * INTO trx;
 FOR item IN SELECT * FROM jsonb_array_elements(payload->'items') LOOP
  INSERT INTO walk_in_items(transaction_id,item_type,item_name,qty,unit_price,line_total,property_id)
  VALUES(trx.id,CASE WHEN item->>'type'='fee' THEN 'entrance'::walk_in_item_type WHEN item->>'type' IN ('property','cottage') THEN 'cottage'::walk_in_item_type ELSE 'other'::walk_in_item_type END,
  item->>'name',(item->>'qty')::integer,(item->>'price')::numeric,(item->>'qty')::integer*(item->>'price')::numeric,
  (item->>'propertyId')::bigint);
 END LOOP;
 INSERT INTO receipts(receipt_no,source_type,walk_in_id,guest_name,amount_paid,payment_method,qr_payload)
 VALUES(trx.trx_code,'walk_in',trx.id,trx.guest_name,trx.total_amount,trx.payment_method,payload->>'qrPayload');
 RETURN jsonb_build_object('id',trx.id,'trx_code',trx.trx_code);
END $$;
GRANT EXECUTE ON FUNCTION create_reserved_walk_in(JSONB) TO anon, authenticated;
DROP FUNCTION IF EXISTS public.create_partnership_addon(BIGINT,BIGINT,BIGINT,TEXT,INTEGER,INTEGER,NUMERIC);

-- Property-only replacements are installed above before removing these fields.
-- RESTRICT is intentional: an unexpected view/policy dependency stops the
-- transaction rather than silently deleting other database objects.
ALTER TABLE public.bookings
 DROP COLUMN IF EXISTS include_partner RESTRICT,
 DROP COLUMN IF EXISTS partnership_id RESTRICT,
 DROP COLUMN IF EXISTS partnership_released RESTRICT,
 DROP COLUMN IF EXISTS partner_rate_type RESTRICT,
 DROP COLUMN IF EXISTS partner_start_hour RESTRICT,
 DROP COLUMN IF EXISTS partner_hours RESTRICT;
DELETE FROM public.resource_reservations
 WHERE booking_id IS NOT NULL AND resource_key LIKE 'partnership:%';
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Find any additional legacy trigger functions installed outside these
-- migrations. Do not drop unknown triggers: they may enforce booking rules.
-- No rows means there are no direct partnership-table references in the
-- triggers on these booking/payment tables. If rows appear, their definitions
-- identify the remaining code that must be updated before retrying a booking.
SELECT c.relname AS table_name, t.tgname AS trigger_name,
       p.oid::regprocedure AS function_name,
       pg_get_functiondef(p.oid) AS function_definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND c.relname IN ('bookings', 'booking_line_items', 'booking_guest_details',
                   'walk_in_transactions', 'walk_in_items', 'receipts')
  AND NOT t.tgisinternal
  AND p.prosrc ILIKE '%partnership_fees%';
