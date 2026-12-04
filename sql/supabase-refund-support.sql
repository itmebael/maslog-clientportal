-- Run in Supabase SQL Editor before deploying refund-support.js.
-- Includes SQL-only portal sessions; no Edge Function deployment is required.
BEGIN;
alter table public.bookings add column if not exists cancellation_reason text;
-- SQL-only portal login. Tokens are random; only their hashes are stored.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.portal_support_sessions (
 token_hash text primary key,
 user_id bigint not null references public.users(id) on delete cascade,
 password_version text not null,
 expires_at timestamptz not null
);
alter table public.portal_support_sessions enable row level security;
revoke all on public.portal_support_sessions from public,anon,authenticated;
create or replace function public.portal_request_token() returns text language sql stable set search_path=public as $$
 select coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-portal-session','')
$$;
create or replace function public.portal_password_login(email_input text,password_input text,role_input text) returns jsonb
language plpgsql security definer set search_path=public,extensions as $$
declare u users; role_code text; session_token text; expires timestamptz;
begin
 if email_input is null or length(email_input)>150 or password_input is null or length(password_input) not between 1 and 1024 or role_input is null or role_input not in ('staff','client') then raise exception 'Invalid email or password'; end if;
 select * into u from users where lower(email)=lower(btrim(email_input));
 select r.role_code into role_code from roles r where r.id=u.role_id;
 if u.id is null or role_code is distinct from role_input or u.password_hash is distinct from encode(digest(password_input,'sha256'),'hex') then raise exception 'Invalid email or password'; end if;
 if role_code='client' and u.status::text in ('pending','active') and exists(
   select 1 from client_profiles p where p.user_id=u.id and p.review_status='pending'
 ) then
   raise exception 'Your account has not yet been verified by the administrators.';
 end if;
 if u.status::text<>'active' then raise exception 'Invalid email or password'; end if;
 session_token:=encode(gen_random_bytes(32),'hex'); expires:=now()+interval '8 hours';
 delete from portal_support_sessions where user_id=u.id and expires_at<=now();
 insert into portal_support_sessions(token_hash,user_id,password_version,expires_at) values(encode(digest(session_token,'sha256'),'hex'),u.id,u.password_hash,expires);
 update users set last_login_at=now() where id=u.id;
 return jsonb_build_object('userId',u.id,'email',u.email,'fullName',u.full_name,'phone',u.phone,'role',role_code,'portal',role_code,'supportToken',session_token,'supportExpiresAt',expires,'firstLogin',u.last_login_at is null);
end $$;
create or replace function public.support_user_id() returns bigint language plpgsql stable security definer set search_path=public,extensions as $$
declare token text:=portal_request_token(); matched bigint;
begin
 if token<>'' then
  select u.id into matched from portal_support_sessions s join users u on u.id=s.user_id
   where s.token_hash=encode(digest(token,'sha256'),'hex') and s.expires_at>now() and s.password_version=u.password_hash and u.status::text='active';
  return matched;
 end if;
 select id into matched from users where lower(email)=lower(auth.jwt()->>'email') and auth.uid() is not null and status::text='active' limit 1;
 return matched;
end $$;
create or replace function public.portal_session_identity() returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object('id',u.id::text,'email',u.email) from users u where u.id=support_user_id()
$$;
create or replace function public.portal_password_logout() returns void language sql security definer set search_path=public,extensions as $$
 delete from portal_support_sessions where token_hash=encode(digest(portal_request_token(),'sha256'),'hex')
$$;
revoke all on function public.portal_password_login(text,text,text),public.portal_session_identity(),public.portal_password_logout() from public;
grant execute on function public.portal_password_login(text,text,text),public.portal_session_identity(),public.portal_password_logout() to anon,authenticated;
create or replace function public.support_is_staff() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from users u join roles r on r.id=u.role_id where u.id=support_user_id() and r.role_code in ('staff','admin'))
$$;
create table if not exists public.cancellation_requests (
 id bigint generated always as identity primary key,
 booking_id bigint not null unique references bookings(id),
 client_user_id bigint not null references users(id),
 reason text not null check(length(btrim(reason)) between 1 and 1000),
 confirmed_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.refund_messages (
 id bigint generated always as identity primary key,
 request_id bigint not null references cancellation_requests(id),
 sender_id bigint references users(id),
 body text not null default '' check(length(body)<=4000),
 attachment_path text,
 attachment_name text,
 is_read boolean not null default false,
 created_at timestamptz not null default now(),
 check(length(btrim(body))>0 or attachment_path is not null)
);
alter table cancellation_requests enable row level security;
alter table refund_messages enable row level security;
drop policy if exists support_requests_read on cancellation_requests;
create policy support_requests_read on cancellation_requests for select to anon,authenticated using(client_user_id=support_user_id() or support_is_staff());
drop policy if exists support_messages_read on refund_messages;
create policy support_messages_read on refund_messages for select to anon,authenticated using(exists(select 1 from cancellation_requests r where r.id=request_id and (r.client_user_id=support_user_id() or support_is_staff())));
grant select on cancellation_requests,refund_messages to anon,authenticated;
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
-- Also starts refund conversations for older bookings already marked cancelled.
create or replace function public.start_booking_refund(booking bigint) returns bigint language plpgsql security definer set search_path=public as $$
declare b bookings; r cancellation_requests;
begin
 if not support_is_staff() then raise exception 'Staff access required. Please sign in again.'; end if;
 select * into b from bookings where id=booking for update;
 if b.id is null or b.booking_status::text not in ('pending','confirmed','cancelled','rejected') then raise exception 'Booking is not eligible for cancellation'; end if;
 select * into r from cancellation_requests where booking_id=b.id for update;
 if r.id is null then
  if b.booking_status::text not in ('cancelled','rejected') then raise exception 'No cancellation request exists for this booking'; end if;
  insert into cancellation_requests(booking_id,client_user_id,reason)
  values(b.id,b.client_user_id,left(coalesce(nullif(btrim(b.cancellation_reason),''),'Cancellation recorded by staff'),1000)) returning * into r;
 end if;
 if r.confirmed_at is not null then return r.id; end if;
 if b.booking_status::text in ('pending','confirmed') then
  update bookings set booking_status='cancelled',cancellation_reason=r.reason,reviewed_at=now(),reviewed_by=support_user_id() where id=b.id;
 end if;
 update cancellation_requests set confirmed_at=now() where id=r.id;
 insert into refund_messages(request_id,body) values(r.id,'Your cancellation has been confirmed. How to request your refund: 10% of your payment is non-refundable; the eligible refund is 90%. Send your full name and contact/personal information needed for the refund, a screenshot of your booking, and a valid ID. Staff will review your documents and reply here.');
 insert into notifications(user_id,notif_type,title,message,href) values(r.client_user_id,'booking','Cancellation confirmed','Open Customer Service for refund instructions. A 10% deduction applies.','customer-service.html');
 return r.id;
end $$;
create or replace function public.confirm_booking_cancellation(request bigint) returns void language plpgsql security definer set search_path=public as $$
declare target_booking bigint;
begin
 if not support_is_staff() then raise exception 'Staff access required'; end if;
 select booking_id into target_booking from cancellation_requests where id=request;
 if target_booking is null then raise exception 'Cancellation request unavailable'; end if;
 perform start_booking_refund(target_booking);
end $$;
-- Convert an existing staff confirmation notification into a private thread.
-- A client cannot use this to confirm a pending cancellation themselves.
create or replace function public.open_client_refund_conversation(code text) returns bigint language plpgsql security definer set search_path=public as $$
declare b bookings; r cancellation_requests; instruction text;
begin
 if support_user_id() is null then raise exception 'Sign in to send private messages'; end if;
 select * into b from bookings where booking_code=code and client_user_id=support_user_id() for update;
 if b.id is null or b.booking_status::text not in ('cancelled','rejected') then raise exception 'Staff must confirm cancellation before you can reply'; end if;
 select * into r from cancellation_requests where booking_id=b.id for update;
 if r.confirmed_at is not null then return r.id; end if;
 select message into instruction from notifications where user_id=b.client_user_id and title='Cancellation confirmed: '||b.booking_code order by created_at desc limit 1;
 if instruction is null then raise exception 'Staff must confirm cancellation before you can reply'; end if;
 if r.id is null then
  insert into cancellation_requests(booking_id,client_user_id,reason,confirmed_at) values(b.id,b.client_user_id,left(coalesce(nullif(btrim(b.cancellation_reason),''),'Cancellation confirmed by staff'),1000),now()) returning * into r;
 else update cancellation_requests set confirmed_at=now() where id=r.id;
 end if;
 insert into refund_messages(request_id,body) values(r.id,instruction);
 return r.id;
end $$;
REVOKE ALL ON FUNCTION public.open_client_refund_conversation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_client_refund_conversation(text) TO authenticated;
-- SQL-session attachments stay in the database, with no public table access.
create table if not exists public.refund_attachments (
 id uuid primary key default gen_random_uuid(),
 request_id bigint not null references cancellation_requests(id),
 sender_id bigint not null references users(id),
 filename text not null check(length(filename) between 1 and 255),
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp','application/pdf')),
 contents text not null check(length(contents)<=6990508),
 created_at timestamptz not null default now()
);
alter table public.refund_attachments enable row level security;
revoke all on public.refund_attachments from public,anon,authenticated;
create or replace function public.save_refund_attachment(request bigint,file_name text,mime text,payload text) returns text language plpgsql security definer set search_path=public as $$
declare attachment_id uuid;
begin
 if support_user_id() is null or not exists(select 1 from cancellation_requests where id=request and confirmed_at is not null and (client_user_id=support_user_id() or support_is_staff())) then raise exception 'Conversation unavailable'; end if;
 if payload is null or length(payload)>6990508 or octet_length(decode(payload,'base64'))>5242880 then raise exception 'Choose a file up to 5 MB'; end if;
 insert into refund_attachments(request_id,sender_id,filename,mime_type,contents) values(request,support_user_id(),file_name,mime,payload) returning id into attachment_id;
 return 'db:'||attachment_id::text;
end $$;
create or replace function public.get_refund_attachment(attachment text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare result jsonb;
begin
 if support_user_id() is null then raise exception 'Please sign in'; end if;
 select jsonb_build_object('filename',a.filename,'mime',a.mime_type,'payload',a.contents) into result
 from refund_attachments a join cancellation_requests r on r.id=a.request_id
 where 'db:'||a.id::text=attachment and (r.client_user_id=support_user_id() or support_is_staff())
 and exists(select 1 from refund_messages m where m.request_id=r.id and m.attachment_path=attachment);
 if result is null then raise exception 'Attachment unavailable'; end if;
 return result;
end $$;
create or replace function public.send_refund_message(request bigint,message_text text,file_path text default null,file_name text default null) returns void language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from cancellation_requests where id=request and confirmed_at is not null and (client_user_id=support_user_id() or support_is_staff())) then raise exception 'Conversation unavailable'; end if;
 if file_path is not null then
  if left(file_path,3)='db:' then
   if not exists(select 1 from refund_attachments a where 'db:'||a.id::text=file_path and a.request_id=request and a.sender_id=support_user_id()) then raise exception 'Invalid attachment'; end if;
  elsif auth.uid() is null or file_path not like auth.uid()::text||'/'||request::text||'/%' then raise exception 'Invalid attachment';
  end if;
 end if;
 insert into refund_messages(request_id,sender_id,body,attachment_path,attachment_name) values(request,support_user_id(),btrim(message_text),file_path,file_name);
end $$;
create or replace function public.read_refund_messages(request bigint) returns void language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from cancellation_requests where id=request and (client_user_id=support_user_id() or support_is_staff())) then raise exception 'Conversation unavailable'; end if;
 update refund_messages set is_read=true where request_id=request and (sender_id is null or sender_id<>support_user_id()) and (not support_is_staff() or sender_id is not null);
end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('refund-attachments','refund-attachments',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf']) on conflict(id) do nothing;
drop policy if exists refund_upload on storage.objects;
create policy refund_upload on storage.objects for insert to authenticated with check(bucket_id='refund-attachments' and (storage.foldername(name))[1]=auth.uid()::text and exists(select 1 from cancellation_requests r where r.id::text=(storage.foldername(name))[2] and r.confirmed_at is not null and (r.client_user_id=support_user_id() or support_is_staff())));
drop policy if exists refund_download on storage.objects;
create policy refund_download on storage.objects for select to authenticated using(bucket_id='refund-attachments' and exists(select 1 from refund_messages m join cancellation_requests r on r.id=m.request_id where m.attachment_path=name and (r.client_user_id=support_user_id() or support_is_staff())));

-- Move previously created staff cancellation notifications to the new screen.
update public.notifications set href='cancellations.html' where title='Cancellation requested' and href='online-booking.html';

-- Publish the exact RPC signature used by the confirmation button, then refresh
-- PostgREST's function cache when this transaction commits.
REVOKE ALL ON FUNCTION public.start_booking_refund(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_booking_refund(bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.confirm_booking_cancellation(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_booking_cancellation(bigint) TO authenticated;
-- PostgREST uses the anon API role for SQL sessions. Every operation above
-- verifies the opaque session token and conversation ownership on the server.
GRANT USAGE ON SCHEMA public TO anon,authenticated;
REVOKE ALL ON FUNCTION public.save_refund_attachment(bigint,text,text,text),public.get_refund_attachment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_booking_refund(bigint),public.confirm_booking_cancellation(bigint),public.open_client_refund_conversation(text),public.request_booking_cancellation(text,text),public.send_refund_message(bigint,text,text,text),public.read_refund_messages(bigint),public.save_refund_attachment(bigint,text,text,text),public.get_refund_attachment(text) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
