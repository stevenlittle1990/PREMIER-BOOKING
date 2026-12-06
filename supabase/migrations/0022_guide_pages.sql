-- Guide pages (Steven 2026-12-06): each guide gets a public page like a social profile (photo, bio, home town, where they fish,
-- their posts and photos, comments, stars and reviews), customers request a guide directly with a calendar of the guide's
-- open days, the guide accepts and their own welcome message goes out, favorite guides come first, each guide keeps a
-- private customer list with their own Message all, guides can sign up themselves (an admin approves), and sponsor ads.
-- Only adds things or replaces functions; nothing is dropped.

-- Guide profile fields, a customer's favorite guide, and guide sign-up requests.
alter table public.profiles
  add column if not exists home_town text,
  add column if not exists fishing_waters text,
  add column if not exists welcome_message text,
  add column if not exists favorite_guide_id uuid references public.profiles(id) on delete set null,
  add column if not exists guide_requested_at timestamptz;

-- Posts can live on a guide's page; in_community says whether they also show in the Community feed.
alter table public.posts
  add column if not exists guide_id uuid references public.profiles(id) on delete set null,
  add column if not exists in_community boolean not null default true;
create index if not exists posts_guide_idx on public.posts (guide_id, created_at desc);

-- Which guide a booking asked for, and which guide a review is about.
alter table public.bookings add column if not exists guide_id uuid references public.profiles(id) on delete set null;
alter table public.reviews add column if not exists guide_id uuid references public.profiles(id) on delete set null;
create index if not exists reviews_guide_idx on public.reviews (guide_id, created_at desc);

-- A guide's own customers (added by the guide). Admins see all of them; a guide sees only their own.
alter table public.customer_contacts add column if not exists guide_id uuid references public.profiles(id) on delete cascade;

create or replace function public.is_guide(p uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and role in ('admin', 'partner') and team_type = 'guide');
$$;
grant execute on function public.is_guide(uuid) to anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'customer_contacts' and policyname = 'guide manages own customers') then
    create policy "guide manages own customers" on public.customer_contacts for all
      using (guide_id = auth.uid()) with check (guide_id = auth.uid() and public.is_guide());
  end if;
end $$;

-- Days a guide can't fish.
create table if not exists public.guide_days_off (
  guide_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day date not null,
  primary key (guide_id, day)
);
alter table public.guide_days_off enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'guide_days_off' and policyname = 'guide sets own days off') then
    create policy "guide sets own days off" on public.guide_days_off for all
      using (guide_id = auth.uid() or public.is_admin()) with check (guide_id = auth.uid() or public.is_admin());
  end if;
end $$;
grant select, insert, delete on public.guide_days_off to authenticated;

-- Comments on posts.
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  author_name text,
  author_badge text,
  body text not null check (length(btrim(body)) between 1 and 1000),
  hidden boolean not null default false,
  pending boolean not null default false,
  deny_reason text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
alter table public.post_comments enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'post_comments' and policyname = 'read comments') then
    create policy "read comments" on public.post_comments for select using (not hidden or author_id = auth.uid() or public.is_admin());
    create policy "signed in can comment" on public.post_comments for insert to authenticated
      with check (author_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id and not p.hidden));
    create policy "remove comments" on public.post_comments for delete using (
      author_id = auth.uid() or public.is_admin() or exists (select 1 from public.posts p where p.id = post_id and p.guide_id = auth.uid()));
    create policy "admin moderates comments" on public.post_comments for update using (public.is_admin()) with check (public.is_admin());
  end if;
end $$;
grant select on public.post_comments to anon, authenticated;
grant insert, delete, update on public.post_comments to authenticated;

create or replace function public.comments_before_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select full_name, role, team_type into p from profiles where id = new.author_id;
  new.author_name := short_name(p.full_name);
  new.author_badge := case when p.role = 'admin' then 'POC Premier Lodge' when p.role = 'partner' then (case when p.team_type = 'house_owner' then 'Host' else 'Guide' end) else null end;
  new.hidden := coalesce((select value from app_settings where key = 'community_needs_approval'), 'false') = 'true' and coalesce(p.role, '') <> 'admin';
  new.pending := new.hidden;
  new.created_at := now();
  return new;
end $$;

create or replace function public.comments_after_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare po posts;
begin
  select * into po from posts where id = new.post_id;
  if new.pending then
    insert into notifications (user_id, title, body, link, sms)
    select id, 'Comment to approve', format('%s commented: "%s". Look it over and tap Approve or Remove.', new.author_name, left(new.body, 120)), '/host?tab=approvals', false
    from profiles where role = 'admin';
  elsif po.author_id is not null and po.author_id <> new.author_id then
    insert into notifications (user_id, title, body, link, sms)
    values (po.author_id, new.author_name || ' commented on your post', left(new.body, 160), case when po.guide_id is null then '/community' else '/guides/' || po.guide_id::text end, false);
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'comments_before_insert') then
    create trigger comments_before_insert before insert on public.post_comments for each row execute function public.comments_before_insert();
    create trigger comments_after_insert after insert on public.post_comments for each row execute function public.comments_after_insert();
  end if;
end $$;

-- Guide posts land on their own page; anyone else's post on a guide's page stays on that page.
create or replace function public.posts_before_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select full_name, role, team_type into p from profiles where id = new.author_id;
  new.author_name := short_name(p.full_name);
  new.author_badge := case when p.role = 'admin' then 'POC Premier Lodge' when p.role = 'partner' then (case when p.team_type = 'house_owner' then 'Host' else 'Guide' end) else null end;
  if new.guide_id is not null and not is_guide(new.guide_id) then new.guide_id := null; new.in_community := true; end if;
  if new.guide_id is null and p.team_type = 'guide' and p.role in ('admin', 'partner') then new.guide_id := new.author_id; end if;
  if new.guide_id is not null and new.guide_id <> new.author_id then new.in_community := false; end if;
  if p.team_type = 'guide' and p.role = 'partner' then new.author_badge := 'Guide'; end if;
  new.hidden := coalesce((select value from app_settings where key = 'community_needs_approval'), 'false') = 'true' and coalesce(p.role, '') <> 'admin';
  new.pending := new.hidden;
  new.created_at := now();
  return new;
end $$;

-- Approve or deny posts, reviews and now comments.
create or replace function public.moderate(p_type text, p_id uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_author uuid; v_title text; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not is_admin() then raise exception 'Only an admin can approve or deny.'; end if;
  if not p_approve and v_reason is null then raise exception 'Write a short reason for denying it.'; end if;
  if p_type = 'post' then
    update posts set hidden = not p_approve, pending = false, deny_reason = case when p_approve then null else v_reason end,
      decided_by = auth.uid(), decided_at = now() where id = p_id returning author_id into v_author;
    v_title := 'post';
  elsif p_type = 'review' then
    update reviews set hidden = not p_approve, pending = false, deny_reason = case when p_approve then null else v_reason end,
      decided_by = auth.uid(), decided_at = now() where id = p_id returning author_id into v_author;
    v_title := 'review';
  elsif p_type = 'comment' then
    update post_comments set hidden = not p_approve, pending = false, deny_reason = case when p_approve then null else v_reason end,
      decided_by = auth.uid(), decided_at = now() where id = p_id returning author_id into v_author;
    v_title := 'comment';
  else
    raise exception 'Unknown type';
  end if;
  if not found then raise exception 'That % is gone.', p_type; end if;
  if v_author is not null and v_author <> auth.uid() then
    insert into notifications (user_id, title, body, link, sms)
    values (v_author,
      case when p_approve then format('Your %s is up', v_title) else format('Your %s wasn''t approved', v_title) end,
      case when p_approve then format('Thanks for sharing! Your %s is now showing.', v_title)
           else format('Reason: %s. You can post again any time.', v_reason) end,
      '/community', false);
  end if;
end $$;

-- Star ratings per guide.
create or replace view public.guide_ratings with (security_invoker = true) as
  select guide_id, round(avg(stars)::numeric, 1)::float8 as avg, count(*)::int as count,
         count(*) filter (where stars = 5)::int as s5, count(*) filter (where stars = 4)::int as s4, count(*) filter (where stars = 3)::int as s3,
         count(*) filter (where stars = 2)::int as s2, count(*) filter (where stars = 1)::int as s1
  from public.reviews where not hidden and guide_id is not null group by guide_id;
grant select on public.guide_ratings to anon, authenticated;

-- Public guide list: only what a customer should see (no phone or email).
create or replace function public.public_guides()
returns table (id uuid, full_name text, bio text, photo_url text, home_town text, fishing_waters text, avg float8, count int)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.bio, p.photo_url, p.home_town, p.fishing_waters, r.avg, coalesce(r.count, 0)
  from profiles p left join guide_ratings r on r.guide_id = p.id
  where p.role in ('admin', 'partner') and p.team_type = 'guide'
  order by p.full_name;
$$;
grant execute on function public.public_guides() to anon, authenticated;

-- Days a guide is taken (days off or a confirmed trip). Only the dates, nothing about the trips.
create or replace function public.guide_busy_days(p_guide uuid, p_from date, p_to date)
returns table (day date, why text) language sql stable security definer set search_path = public as $$
  select o.day, 'off' from guide_days_off o where o.guide_id = p_guide and o.day between p_from and p_to
  union
  select d::date, 'booked' from bookings k join booking_assignments a on a.booking_id = k.id and a.assignee_id = p_guide and a.status = 'accepted',
    generate_series(greatest(p_from, k.start_date), least(p_to, greatest(k.end_date, k.start_date)), '1 day') d
  where k.status = 'accepted' and k.end_date >= p_from and k.start_date <= p_to;
$$;
grant execute on function public.guide_busy_days(uuid, date, date) to anon, authenticated;

-- Guides free on every day from p_from to p_to.
create or replace function public.guides_free(p_from date, p_to date) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p
  where p.role in ('admin', 'partner') and p.team_type = 'guide'
    and not exists (select 1 from guide_busy_days(p.id, p_from, p_to));
$$;
grant execute on function public.guides_free(date, date) to anon, authenticated;

-- Guides the signed-in customer has fished with (shown first, next to their favorite).
create or replace function public.my_fished_guides() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct coalesce(k.guide_id, a.assignee_id) from bookings k
  left join booking_assignments a on a.booking_id = k.id and a.status = 'accepted' and a.job = 'Guide'
  where k.guest_id = auth.uid() and k.status = 'accepted' and coalesce(k.guide_id, a.assignee_id) is not null;
$$;
grant execute on function public.my_fished_guides() to authenticated;

-- The review link for the signed-in customer's last trip with this guide, if they have fished with them.
create or replace function public.my_review_token(p_guide uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select k.* into b from bookings k
  where k.guest_id = auth.uid() and k.status = 'accepted' and k.start_date <= current_date
    and (k.guide_id = p_guide or exists (select 1 from booking_assignments a where a.booking_id = k.id and a.assignee_id = p_guide and a.status = 'accepted'))
  order by k.start_date desc limit 1;
  if not found then return null; end if;
  if b.review_token is null then update bookings set review_token = gen_random_uuid() where id = b.id returning review_token into b.review_token; end if;
  return b.review_token;
end $$;
grant execute on function public.my_review_token(uuid) to authenticated;

-- Reviews: tied to the guide on the trip, and one review per customer per guide (a second trip updates the first review).
create or replace function public.submit_review(p_token uuid, p_stars int, p_body text, p_photos text[], p_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare b record; rid uuid; prefix text := '%/storage/v1/object/public/community/reviews/' || p_token::text || '/%'; ph text;
  v_name text; v_hold boolean; v_guide uuid;
begin
  select * into b from bookings where review_token = p_token;
  if not found then raise exception 'This review link is not valid.'; end if;
  if b.status <> 'accepted' or b.start_date > current_date then raise exception 'You can review this trip once it has happened.'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Pick 1 to 5 stars.'; end if;
  if length(coalesce(p_body, '')) > 3000 then raise exception 'Keep the review under 3,000 characters.'; end if;
  if cardinality(coalesce(p_photos, '{}')) > 6 then raise exception 'Up to 6 photos.'; end if;
  foreach ph in array coalesce(p_photos, '{}') loop
    if ph not like prefix then raise exception 'Photo upload problem. Try adding the photo again.'; end if;
  end loop;
  v_name := short_name(coalesce(nullif(btrim(coalesce(p_name, '')), ''), (select full_name from profiles where id = b.guest_id), b.guest_name));
  v_hold := coalesce((select value from app_settings where key = 'community_needs_approval'), 'false') = 'true';
  v_guide := coalesce(b.guide_id, (select a.assignee_id from booking_assignments a where a.booking_id = b.id and a.status = 'accepted' and a.job = 'Guide' order by a.responded_at limit 1));
  if v_guide is not null then
    select r.id into rid from reviews r join bookings k on k.id = r.booking_id
     where r.guide_id = v_guide and r.booking_id <> b.id
       and ((b.guest_id is not null and k.guest_id = b.guest_id) or lower(coalesce(k.guest_email, '')) = lower(coalesce(b.guest_email, '-')))
     limit 1;
    if rid is not null then
      update reviews set stars = p_stars, body = btrim(coalesce(p_body, '')), photos = coalesce(p_photos, '{}'), author_name = v_name, updated_at = now(),
        hidden = case when v_hold then true else hidden end, pending = case when v_hold then true else pending end
      where id = rid;
      return rid;
    end if;
  end if;
  insert into reviews (booking_id, listing_id, guide_id, author_id, author_name, stars, body, photos, hidden, pending)
  values (b.id, b.listing_id, v_guide, b.guest_id, v_name, p_stars, btrim(coalesce(p_body, '')), coalesce(p_photos, '{}'), v_hold, v_hold)
  on conflict (booking_id) do update set stars = excluded.stars, body = excluded.body, photos = excluded.photos,
    author_name = excluded.author_name, guide_id = excluded.guide_id, updated_at = now(),
    hidden = case when v_hold then true else reviews.hidden end,
    pending = case when v_hold then true else reviews.pending end
  returning id into rid;
  return rid;
end $$;

-- A request for a particular guide: check the guide and the day, then put it in front of the guide to accept.
create or replace function public.bookings_check_guide() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.guide_id is null then return new; end if;
  if not is_guide(new.guide_id) then raise exception 'That guide is not on the app.'; end if;
  if exists (select 1 from guide_busy_days(new.guide_id, new.start_date, greatest(new.end_date, new.start_date))) then
    raise exception '% is not available that day. Pick another day.', coalesce((select nullif(full_name, '') from profiles where id = new.guide_id), 'That guide');
  end if;
  return new;
end $$;

create or replace function public.bookings_guide_request() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.guide_id is not null then
    insert into booking_assignments (booking_id, assignee_id, job, status) values (new.id, new.guide_id, 'Guide', 'pending')
    on conflict (booking_id, assignee_id) do nothing;
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'bookings_check_guide') then
    create trigger bookings_check_guide before insert on public.bookings for each row execute function public.bookings_check_guide();
    create trigger bookings_guide_request after insert on public.bookings for each row execute function public.bookings_guide_request();
  end if;
end $$;

-- The job notice says when a customer picked this guide by name.
create or replace function public.on_assignment_change() returns trigger language plpgsql security definer set search_path = public as $$
declare b bookings; r record; who text;
begin
  select * into b from bookings where id = new.booking_id;
  if tg_op = 'INSERT' then
    if b.guide_id = new.assignee_id then
      perform notify_user(new.assignee_id, 'Booking request for you', b.guest_name || ' wants to fish with you · ' || booking_label(b) || ' · ' || b.guests || ' guests · tap to accept', '/guide', b.id, true);
    else
      perform notify_user(new.assignee_id, 'New job: ' || new.job, booking_label(b) || ' · ' || b.guests || ' guests · tap to accept', '/guide', b.id, true);
    end if;
  elsif new.status is distinct from old.status then
    select coalesce(nullif(full_name, ''), email) into who from profiles where id = new.assignee_id;
    for r in select id from profiles where role = 'admin' and id <> new.assignee_id loop
      perform notify_user(r.id, who || ' ' || new.status || ' a job', booking_label(b) || coalesce(' · ' || new.note, ''), '/host', b.id, false);
    end loop;
  end if;
  return new;
end $$;

-- When the guide the customer picked answers: accepting confirms the booking and sends the guide's welcome message;
-- declining tells the customer to pick another day or guide.
create or replace function public.respond_assignment(p_id uuid, p_accept boolean, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare a booking_assignments; b bookings; g profiles; v_name text; v_msg text;
begin
  select * into a from booking_assignments where id = p_id for update;
  if not found or a.assignee_id is distinct from auth.uid() then raise exception 'That job is not assigned to you'; end if;
  update booking_assignments set status = case when p_accept then 'accepted' else 'declined' end,
    note = coalesce(p_note, note), responded_at = now() where id = p_id;
  select * into b from bookings where id = a.booking_id;
  if b.guide_id = a.assignee_id and b.status = 'requested' then
    select * into g from profiles where id = a.assignee_id;
    v_name := coalesce(nullif(g.full_name, ''), 'Your guide');
    if p_accept then
      update bookings set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
        host_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), host_note) where id = b.id;
      v_msg := coalesce(nullif(btrim(coalesce(g.welcome_message, '')), ''),
        format('Thanks for booking with %s! I''ll be in touch before the trip about the time and where we meet.', v_name));
      if coalesce(g.phone, '') <> '' then v_msg := v_msg || E'\n\nCall or text ' || v_name || ': ' || g.phone; end if;
      insert into notifications (user_id, to_email, to_phone, title, body, link, booking_id, sms, email, kind)
      values (b.guest_id, case when b.guest_id is null then b.guest_email end, case when b.guest_id is null then b.guest_phone end,
        'Welcome from ' || v_name, v_msg, '/account', b.id, true, true, 'update');
      perform notify_user(a.assignee_id, 'You''re booked', b.guest_name || ' · ' || booking_label(b) || ' · ' || b.guests || ' guests' || coalesce(' · ' || nullif(b.guest_phone, ''), ''), '/guide', b.id, true);
    else
      update bookings set status = 'declined', decided_by = auth.uid(), decided_at = now(),
        host_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), v_name || ' can''t make that day. Pick another day or another guide.') where id = b.id;
    end if;
  end if;
  return case when p_accept then 'accepted' else 'declined' end;
end $$;

-- Booking notices, now also by text and email to people who booked without an account.
create or replace function public.on_booking_change() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; owner uuid;
begin
  select owner_id into owner from listings where id = new.listing_id;
  if tg_op = 'INSERT' then
    for r in select id from profiles where role = 'admin' or id = owner loop
      perform notify_user(r.id, 'New booking request', new.guest_name || ' · ' || booking_label(new) || ' · ' || new.guests || ' guests', '/host', new.id, true);
    end loop;
  elsif new.status is distinct from old.status and new.status in ('accepted', 'declined') then
    insert into notifications (user_id, to_email, to_phone, title, body, link, booking_id, sms, email, kind)
    values (new.guest_id, case when new.guest_id is null then new.guest_email end, case when new.guest_id is null then new.guest_phone end,
      case when new.status = 'accepted' then 'Your booking is confirmed' else 'Your booking request was declined' end,
      booking_label(new) || coalesce(' · ' || new.host_note, ''), '/account', new.id, true, true, 'update');
  elsif new.status is distinct from old.status and new.status = 'cancelled' then
    for r in select id from profiles where role = 'admin' or id = owner
             union select assignee_id from booking_assignments where booking_id = new.id loop
      perform notify_user(r.id, 'Booking cancelled', new.guest_name || ' · ' || booking_label(new), '/host', new.id, true);
    end loop;
  end if;
  return new;
end $$;

-- Guest checkout can pick a guide too.
create or replace function public.guest_inquiry(p_items jsonb, p_name text, p_email text, p_phone text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  it jsonb;
  grp uuid := null;
  n int := 0;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := btrim(coalesce(p_phone, ''));
  s date; e date; g int; lid uuid;
begin
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Add your name.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then raise exception 'Add a valid email so we can send your quote.'; end if;
  if length(regexp_replace(v_phone, '\D', '', 'g')) < 10 or length(v_phone) > 40 then raise exception 'Add a phone number with area code.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 8 then raise exception 'Nothing to send.'; end if;
  if (select count(*) from bookings where guest_id is null and lower(guest_email) = v_email and created_at > now() - interval '1 hour') >= 16
     or (select count(*) from bookings where guest_id is null and created_at > now() - interval '10 minutes') >= 80 then
    raise exception 'Too many requests right now. Please call 361-210-8494.';
  end if;
  if jsonb_array_length(p_items) > 1 then grp := gen_random_uuid(); end if;
  for it in select * from jsonb_array_elements(p_items) loop
    lid := (it->>'listing_id')::uuid;
    s := (it->>'start_date')::date;
    e := coalesce((it->>'end_date')::date, s);
    g := coalesce((it->>'guests')::int, 1);
    if not exists (select 1 from listings where id = lid and published) then raise exception 'That listing is not available.'; end if;
    if s < current_date or s > current_date + 730 or e < s or e > s + 60 then raise exception 'Check your dates.'; end if;
    if g < 1 or g > 60 then raise exception 'Check the number of guests.'; end if;
    insert into bookings (listing_id, guest_id, guest_name, guest_email, guest_phone, start_date, end_date, start_time, guests, total_cents, status, notes, group_id, guide_id)
    values (lid, null, v_name, v_email, v_phone, s, e, left(it->>'start_time', 40), g, 0, 'requested',
            left('Guest checkout (no account). ' || coalesce(it->>'notes', ''), 2000), grp, nullif(it->>'guide_id', '')::uuid);
    n := n + 1;
  end loop;
  return n;
end $$;

-- A guide's customers: people they added, people who booked them, and people who picked them as their favorite.
create or replace function public.my_guide_customers()
returns table (key text, name text, phone text, email text, source text, marketing_sms boolean, marketing_email boolean, last_trip date, contact_id uuid, notes text)
language sql stable security definer set search_path = public as $$
  with mine as (
    select 'c-' || c.id::text as key, c.name, c.phone, c.email, 'added' as source, c.marketing_sms, c.marketing_email, null::date as last_trip, c.id as contact_id, c.notes, 1 as rank
      from customer_contacts c where c.guide_id = auth.uid()
    union all
    select 'p-' || p.id::text, coalesce(nullif(p.full_name, ''), p.email), p.phone, p.email, 'favorite', p.marketing_sms, p.marketing_email, null, null, null, 2
      from profiles p where p.favorite_guide_id = auth.uid()
    union all
    select case when k.guest_id is not null then 'p-' || k.guest_id::text else 'e-' || lower(coalesce(k.guest_email, k.guest_phone, k.id::text)) end,
      k.guest_name, coalesce(pp.phone, k.guest_phone), coalesce(pp.email, k.guest_email), 'booked',
      coalesce(pp.marketing_sms, gc.marketing_sms, false), coalesce(pp.marketing_email, gc.marketing_email, false), k.start_date, null, null, 3
      from bookings k
      left join profiles pp on pp.id = k.guest_id
      left join guest_contacts gc on lower(gc.email) = lower(k.guest_email)
      where k.status in ('requested', 'accepted')
        and (k.guide_id = auth.uid() or exists (select 1 from booking_assignments a where a.booking_id = k.id and a.assignee_id = auth.uid() and a.status = 'accepted'))
  )
  select distinct on (key) key, name, phone, email,
    (select string_agg(distinct m2.source, ',') from mine m2 where m2.key = m.key) as source,
    marketing_sms, marketing_email, (select max(m3.last_trip) from mine m3 where m3.key = m.key), contact_id, notes
  from mine m where is_guide()
  order by key, rank;
$$;
grant execute on function public.my_guide_customers() to authenticated;

-- A guide's own Message all: in the app for their customers with accounts, by text and email only to those who said yes.
create table if not exists public.guide_messages (
  id uuid primary key default gen_random_uuid(),
  guide_id uuid not null references public.profiles(id) on delete cascade,
  title text not null, body text not null, recipients int not null default 0,
  sent_at timestamptz not null default now()
);
alter table public.guide_messages enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'guide_messages' and policyname = 'guide sees own messages') then
    create policy "guide sees own messages" on public.guide_messages for select using (guide_id = auth.uid() or public.is_admin());
  end if;
end $$;
grant select on public.guide_messages to authenticated;

create or replace function public.send_guide_message(p_title text, p_body text, p_text boolean, p_email boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare n int := 0; m int := 0; v_from text; v_body text;
begin
  if not is_guide() then raise exception 'Only a guide can message their customers.'; end if;
  if length(btrim(coalesce(p_title, ''))) < 2 or length(p_title) > 120 then raise exception 'Add a short title.'; end if;
  if length(btrim(coalesce(p_body, ''))) < 2 or length(p_body) > 1200 then raise exception 'Add the message (up to 1,200 characters).'; end if;
  if (select count(*) from guide_messages where guide_id = auth.uid() and sent_at > now() - interval '1 day') >= 3 then
    raise exception 'That''s 3 messages today. Try again tomorrow so customers don''t tune you out.';
  end if;
  select coalesce(nullif(full_name, ''), 'Your guide') into v_from from profiles where id = auth.uid();
  v_body := btrim(p_body) || E'\n\n— ' || v_from;
  -- Customers with an account: always in the app; text and email only with their OK.
  insert into notifications (user_id, title, body, link, sms, email, kind)
  select distinct p.id, btrim(p_title), v_body, '/guides/' || auth.uid()::text, p_text and p.marketing_sms, p_email and p.marketing_email, 'promo'
  from my_guide_customers() c join profiles p on 'p-' || p.id::text = c.key;
  get diagnostics n = row_count;
  -- Everyone else on their list: only by text or email they said yes to.
  insert into notifications (user_id, to_email, to_phone, title, body, link, sms, email, kind)
  select null, nullif(c.email, ''), nullif(c.phone, ''), btrim(p_title), v_body, '/guides/' || auth.uid()::text,
    p_text and c.marketing_sms and coalesce(c.phone, '') <> '', p_email and c.marketing_email and coalesce(c.email, '') <> '', 'promo'
  from my_guide_customers() c
  where c.key not like 'p-%' and ((p_text and c.marketing_sms and coalesce(c.phone, '') <> '') or (p_email and c.marketing_email and coalesce(c.email, '') <> ''));
  get diagnostics m = row_count;
  insert into guide_messages (guide_id, title, body, recipients) values (auth.uid(), btrim(p_title), btrim(p_body), n + m);
  return n + m;
end $$;
grant execute on function public.send_guide_message(text, text, boolean, boolean) to authenticated;

-- Guides sign up themselves; an admin approves before their page shows.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare p preset_roles; v_wants boolean := coalesce((new.raw_user_meta_data->>'wants_guide')::boolean, false);
begin
  select * into p from preset_roles where lower(email) = lower(new.email);
  insert into profiles (id, email, full_name, phone, role, team_type, worker_type, guide_requested_at)
  values (new.id, new.email,
          coalesce(nullif(p.full_name, ''), new.raw_user_meta_data->>'full_name', ''),
          coalesce(p.phone, new.raw_user_meta_data->>'phone'),
          coalesce(p.role, 'guest'), p.team_type, p.worker_type,
          case when v_wants and p.role is null then now() end)
  on conflict (id) do nothing;
  if v_wants and p.role is null then
    insert into notifications (user_id, title, body, link, sms)
    select id, 'New guide sign-up', coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email) || ' wants a guide page. Tap Approve in Team.', '/host?tab=team', true
    from profiles where role = 'admin';
  end if;
  return new;
end $$;

create or replace function public.request_guide_page() returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if is_guide() then return; end if;
  update profiles set guide_requested_at = now() where id = auth.uid() and guide_requested_at is null returning coalesce(nullif(full_name, ''), email) into v_name;
  if found then
    insert into notifications (user_id, title, body, link, sms)
    select id, 'New guide sign-up', v_name || ' wants a guide page. Tap Approve in Team.', '/host?tab=team', true from profiles where role = 'admin';
  end if;
end $$;
grant execute on function public.request_guide_page() to authenticated;

create or replace function public.approve_guide(p_id uuid, p_ok boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only an admin can approve guides.'; end if;
  if p_ok then
    update profiles set role = case when role = 'admin' then role else 'partner' end, team_type = 'guide',
      worker_type = coalesce(worker_type, 'subcontractor'), guide_requested_at = null where id = p_id;
    perform notify_user(p_id, 'Your guide page is approved', 'Add your photo, bio, home town and where you fish, then share your page with your customers.', '/guide/profile', null, true);
  else
    update profiles set guide_requested_at = null where id = p_id;
    perform notify_user(p_id, 'Guide sign-up', 'Your guide page wasn''t approved. Call 361-210-8494 with any questions.', '/account', null, false);
  end if;
end $$;
grant execute on function public.approve_guide(uuid, boolean) to authenticated;

-- Sponsor ads in the Community feed (boat builders, tackle shops...). Admins manage them.
create table if not exists public.sponsors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  blurb text,
  image_url text,
  link_url text,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.sponsors enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'sponsors' and policyname = 'read live sponsors') then
    create policy "read live sponsors" on public.sponsors for select using (active or public.is_admin());
    create policy "admin manages sponsors" on public.sponsors for all using (public.is_admin()) with check (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'objects' and policyname = 'admin sponsor photos') then
    create policy "admin sponsor photos" on storage.objects for insert to authenticated
      with check (bucket_id = 'community' and (storage.foldername(name))[1] = 'sponsors' and public.is_admin());
  end if;
end $$;
grant select on public.sponsors to anon, authenticated;
grant insert, update, delete on public.sponsors to authenticated;
