-- Customers the admin adds by hand (people who call in): a name and a phone number is enough, email optional.
-- Only adds things.

create table if not exists public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text,
  email text,
  notes text,
  marketing_sms boolean not null default false,
  marketing_email boolean not null default false,
  consent_at timestamptz,
  added_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.customer_contacts enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'customer_contacts' and policyname = 'admin manages added customers') then
    create policy "admin manages added customers" on public.customer_contacts for all using (public.is_admin()) with check (public.is_admin());
  end if;
end $$;
grant select, insert, update, delete on public.customer_contacts to authenticated;

-- Message all counts them too (texts and emails only with their OK).
create or replace function public.announcement_audience() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_admin() then null else jsonb_build_object(
    'app', (select count(*) from profiles where role = 'guest'),
    'text', (select count(*) from profiles where role = 'guest' and marketing_sms and coalesce(phone, '') <> '')
          + (select count(*) from guest_contacts where marketing_sms and coalesce(phone, '') <> '')
          + (select count(*) from customer_contacts where marketing_sms and coalesce(phone, '') <> ''),
    'email', (select count(*) from profiles where role = 'guest' and marketing_email)
           + (select count(*) from guest_contacts where marketing_email)
           + (select count(*) from customer_contacts where marketing_email and coalesce(email, '') <> '')) end;
$$;

create or replace function public.send_announcement(p_title text, p_body text, p_link text, p_text boolean, p_email boolean, p_image text)
returns integer language plpgsql security definer set search_path = public as $$
declare n int; m int := 0; k int := 0; v_img text := nullif(btrim(coalesce(p_image, '')), '');
begin
  if not is_admin() then raise exception 'Only an admin can send messages to customers.'; end if;
  if length(btrim(coalesce(p_title, ''))) < 2 or length(p_title) > 120 then raise exception 'Add a short title.'; end if;
  if length(btrim(coalesce(p_body, ''))) < 2 or length(p_body) > 1200 then raise exception 'Add the message (up to 1,200 characters).'; end if;
  if v_img is not null and v_img not like '%/storage/v1/object/public/community/broadcasts/%' then raise exception 'Picture upload problem. Add the picture again.'; end if;
  insert into notifications (user_id, title, body, link, sms, email, kind, image_url)
    select id, btrim(p_title), btrim(p_body), coalesce(nullif(p_link, ''), '/'), p_text and marketing_sms, p_email and marketing_email, 'promo', v_img
    from profiles where role = 'guest';
  get diagnostics n = row_count;
  -- People with no account, once notifications can go to an email or phone with no account (0014).
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'user_id' and is_nullable = 'YES') then
    execute 'insert into notifications (user_id, to_email, to_phone, title, body, link, sms, email, kind, image_url)
      select null, email, phone, $1, $2, $3, $4 and marketing_sms, $5 and marketing_email, ''promo'', $6
      from guest_contacts where ($4 and marketing_sms) or ($5 and marketing_email)'
      using btrim(p_title), btrim(p_body), coalesce(nullif(p_link, ''), '/'), p_text, p_email, v_img;
    get diagnostics m = row_count;
    execute 'insert into notifications (user_id, to_email, to_phone, title, body, link, sms, email, kind, image_url)
      select null, nullif(email, ''''), nullif(phone, ''''), $1, $2, $3, $4 and marketing_sms and coalesce(phone, '''') <> '''', $5 and marketing_email and coalesce(email, '''') <> '''', ''promo'', $6
      from customer_contacts where ($4 and marketing_sms and coalesce(phone, '''') <> '''') or ($5 and marketing_email and coalesce(email, '''') <> '''')'
      using btrim(p_title), btrim(p_body), coalesce(nullif(p_link, ''), '/'), p_text, p_email, v_img;
    get diagnostics k = row_count;
  end if;
  return n + m + k;
end $$;
