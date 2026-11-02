-- Apply in the shared Supabase SQL editor to synchronize both portals.
BEGIN;
create or replace function public.request_booking_cancellation(code text, reason_text text) returns void language plpgsql security definer set search_path=public as $$
declare b bookings;
begin
 if support_user_id() is null then raise exception 'Please sign in again before requesting cancellation'; end if;
 if nullif(btrim(reason_text),'') is null or length(btrim(reason_text)) > 1000 then raise exception 'Enter a cancellation reason (up to 1,000 characters).'; end if;
 select * into b from bookings where booking_code=code and client_user_id=support_user_id() for update;
 if b.id is null or b.booking_status::text not in ('pending','confirmed') then raise exception 'This booking cannot be cancelled'; end if;
 if exists(select 1 from cancellation_requests where booking_id=b.id) then raise exception 'Your cancellation is already awaiting staff confirmation'; end if;
 insert into cancellation_requests(booking_id,client_user_id,reason) values(b.id,b.client_user_id,btrim(reason_text));
 update bookings set booking_status='cancelled', cancellation_reason=btrim(reason_text) where id=b.id;
 insert into notifications(user_id,notif_type,title,message,href)
 select u.id,'booking','Cancellation requested','Booking '||code||' needs cancellation confirmation.','cancellations.html' from users u join roles r on r.id=u.role_id where r.role_code in ('staff','admin');
end $$;

-- Repair existing cancellation requests without confirming their refund workflow.
UPDATE public.bookings AS b
SET booking_status = 'cancelled', cancellation_reason = r.reason
FROM public.cancellation_requests AS r
WHERE r.booking_id = b.id AND b.booking_status::text IN ('pending', 'confirmed');
COMMIT;


