-- Optional: run after supabase-refund-support.sql as the database administrator.
-- Tests roll back their temporary session rows. No bookings are modified.
BEGIN;
SET LOCAL search_path=public,extensions;
DO $$
DECLARE account record; token text; matched bigint;
BEGIN
  PERFORM set_config('request.headers','{"x-portal-session":"invalid-test-token"}',true);
  IF public.support_user_id() IS NOT NULL OR public.support_is_staff() THEN
    RAISE EXCEPTION 'Invalid token was accepted';
  END IF;
  BEGIN
    PERFORM public.start_booking_refund(0);
    RAISE EXCEPTION 'Unauthenticated confirmation was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'Staff access required%' THEN RAISE; END IF;
  END;
  IF has_table_privilege('anon','public.portal_support_sessions','SELECT') OR
     has_table_privilege('anon','public.refund_attachments','SELECT') THEN
    RAISE EXCEPTION 'Private sessions or attachments can be read directly';
  END IF;
  FOR account IN
    SELECT DISTINCT ON (r.role_code) u.id,u.password_hash,r.role_code
    FROM public.users u JOIN public.roles r ON r.id=u.role_id
    WHERE u.status::text='active' AND r.role_code IN ('staff','client')
    ORDER BY r.role_code,u.id
  LOOP
    token:=encode(gen_random_bytes(32),'hex');
    INSERT INTO public.portal_support_sessions(token_hash,user_id,password_version,expires_at)
    VALUES(encode(digest(token,'sha256'),'hex'),account.id,account.password_hash,now()+interval '1 hour');
    PERFORM set_config('request.headers',jsonb_build_object('x-portal-session',token)::text,true);
    matched:=public.support_user_id();
    IF matched IS DISTINCT FROM account.id OR public.support_is_staff() IS DISTINCT FROM (account.role_code='staff') THEN
      RAISE EXCEPTION 'Session identity or staff role check failed';
    END IF;
    UPDATE public.portal_support_sessions SET expires_at=now()-interval '1 second' WHERE user_id=account.id AND token_hash=encode(digest(token,'sha256'),'hex');
    IF public.support_user_id() IS NOT NULL THEN RAISE EXCEPTION 'Expired session accepted'; END IF;
    UPDATE public.portal_support_sessions SET expires_at=now()+interval '1 hour',password_version='wrong-password-version' WHERE user_id=account.id AND token_hash=encode(digest(token,'sha256'),'hex');
    IF public.support_user_id() IS NOT NULL THEN RAISE EXCEPTION 'Old password session accepted'; END IF;
    UPDATE public.portal_support_sessions SET password_version=account.password_hash WHERE user_id=account.id AND token_hash=encode(digest(token,'sha256'),'hex');
    PERFORM public.portal_password_logout();
    IF public.support_user_id() IS NOT NULL THEN RAISE EXCEPTION 'Revoked session accepted'; END IF;
  END LOOP;
  RAISE NOTICE 'PASS: token validation, staff roles, expiry, password changes, logout, private table access';
END $$;
ROLLBACK;
