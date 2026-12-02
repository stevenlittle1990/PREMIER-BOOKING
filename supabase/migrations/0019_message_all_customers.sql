-- "Message all" from the admin Customers tab: a title, a message and an optional picture.
-- Everyone with a customer account sees it in the app. Texts and emails go only to people who said yes to specials
-- (the law for marketing texts), and include how to stop. Delivery is by the notify edge function once Resend and Twilio are set up.
-- Only adds things, so it's safe to run before or after 0014.

alter table public.notifications
  add column if not exists to_email text,
  add column if not exists to_phone text,
  add column if not exists email boolean not null default true,
  add column if not exists sms_body text,
  add column if not exists kind text not null default 'update',
  add column if not exists image_url text;

create table if not exists public.guest_contacts (
  email text primary key,
  name text,
  phone text,
  marketing_email boolean not null default false,
  marketing_sms boolean not null default false,
  consent_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.guest_contacts enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'guest_contacts' and policyname = 'admin manages guest contacts') then
    create policy "admin manages guest contacts" on public.guest_contacts for all using (public.is_admin()) with check (public.is_admin());
  end if;
end $$;

-- Admins upload the picture for a message into community/broadcasts/.
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'objects' and policyname = 'admin message photos') then
    create policy "admin message photos" on storage.objects for insert to authenticated
      with check (bucket_id = 'community' and (storage.foldername(name))[1] = 'broadcasts' and public.is_admin());
  end if;
end $$;

create or replace function public.announcement_audience() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_admin() then null else jsonb_build_object(
    'app', (select count(*) from profiles where role = 'guest'),
    'text', (select count(*) from profiles where role = 'guest' and marketing_sms and coalesce(phone, '') <> '')
          + (select count(*) from guest_contacts where marketing_sms and coalesce(phone, '') <> ''),
    'email', (select count(*) from profiles where role = 'guest' and marketing_email)
           + (select count(*) from guest_contacts where marketing_email)) end;
$$;

create or replace function public.send_announcement(p_title text, p_body text, p_link text, p_text boolean, p_email boolean, p_image text)
returns integer language plpgsql security definer set search_path = public as $$
declare n int; m int := 0; v_img text := nullif(btrim(coalesce(p_image, '')), '');
begin
  if not is_admin() then raise exception 'Only an admin can send messages to customers.'; end if;
  if length(btrim(coalesce(p_title, ''))) < 2 or length(p_title) > 120 then raise exception 'Add a short title.'; end if;
  if length(btrim(coalesce(p_body, ''))) < 2 or length(p_body) > 1200 then raise exception 'Add the message (up to 1,200 characters).'; end if;
  if v_img is not null and v_img not like '%/storage/v1/object/public/community/broadcasts/%' then raise exception 'Picture upload problem. Add the picture again.'; end if;
  insert into notifications (user_id, title, body, link, sms, email, kind, image_url)
    select id, btrim(p_title), btrim(p_body), coalesce(nullif(p_link, ''), '/'), p_text and marketing_sms, p_email and marketing_email, 'promo', v_img
    from profiles where role = 'guest';
  get diagnostics n = row_count;
  -- People who booked without an account, once notifications can go to an email or phone with no account (0014).
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'user_id' and is_nullable = 'YES') then
    execute 'insert into notifications (user_id, to_email, to_phone, title, body, link, sms, email, kind, image_url)
      select null, email, phone, $1, $2, $3, $4 and marketing_sms, $5 and marketing_email, ''promo'', $6
      from guest_contacts where ($4 and marketing_sms) or ($5 and marketing_email)'
      using btrim(p_title), btrim(p_body), coalesce(nullif(p_link, ''), '/'), p_text, p_email, v_img;
    get diagnostics m = row_count;
  end if;
  return n + m;
end $$;
revoke all on function public.send_announcement(text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.send_announcement(text, text, text, boolean, boolean, text) to authenticated;
revoke all on function public.announcement_audience() from public, anon;
grant execute on function public.announcement_audience() to authenticated;
