-- Run after supabase-availability.sql and supabase-release.sql.
BEGIN;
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

COMMIT;
