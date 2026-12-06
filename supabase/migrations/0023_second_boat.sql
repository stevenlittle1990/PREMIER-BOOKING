-- Guide price and extra boats (Steven 2026-12-06): a guided half-day fishing trip is $700 a boat (bait, fuel, tackle included),
-- up to 4 people a boat. A bigger group still requests just the guide they picked; that guide accepts and then picks the
-- other guide(s) from the guides free those dates, or taps "pick at random". If a second guide says no, the first guide is
-- told and picks again. Price and people per boat live in app_settings so they are easy to change.

insert into public.app_settings (key, value) values ('guide_trip_price', '700'), ('guests_per_boat', '4') on conflict (key) do nothing;

alter table public.bookings add column if not exists boats int;

create or replace function public.boats_for(p_guests int) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, ceil(greatest(coalesce(p_guests, 1), 1)::numeric
    / greatest(1, coalesce((select nullif(value, '')::int from app_settings where key = 'guests_per_boat'), 4)))::int);
$$;
grant execute on function public.boats_for(int) to anon, authenticated;

-- Check the guide and the day; work out boats and the price.
create or replace function public.bookings_check_guide() returns trigger language plpgsql security definer set search_path = public as $$
declare v_price int;
begin
  if new.guide_id is null then return new; end if;
  if not is_guide(new.guide_id) then raise exception 'That guide is not on the app.'; end if;
  if exists (select 1 from guide_busy_days(new.guide_id, new.start_date, greatest(new.end_date, new.start_date))) then
    raise exception '% is not available that day. Pick another day.', coalesce((select nullif(full_name, '') from profiles where id = new.guide_id), 'That guide');
  end if;
  new.boats := boats_for(new.guests);
  v_price := coalesce((select nullif(value, '')::int from app_settings where key = 'guide_trip_price'), 700);
  if coalesce(new.total_cents, 0) = 0 then new.total_cents := new.boats * v_price * 100; end if;
  return new;
end $$;

-- Job notices: the picked guide hears how many boats; an extra-boat guide hears who asked; the first guide hears the answer.
create or replace function public.on_assignment_change() returns trigger language plpgsql security definer set search_path = public as $$
declare b bookings; r record; who text; lead text;
begin
  select * into b from bookings where id = new.booking_id;
  if tg_op = 'INSERT' then
    if b.guide_id = new.assignee_id then
      perform notify_user(new.assignee_id, 'Booking request for you',
        b.guest_name || ' wants to fish with you · ' || booking_label(b) || ' · ' || b.guests || ' guests'
        || case when coalesce(b.boats, 1) > 1 then ' · needs ' || b.boats || ' boats, you pick the other guide when you accept' else '' end
        || ' · tap to accept', '/guide', b.id, true);
    elsif b.guide_id is not null then
      select coalesce(nullif(full_name, ''), 'A guide') into lead from profiles where id = b.guide_id;
      perform notify_user(new.assignee_id, 'Extra boat: can you fish this trip?',
        lead || ' needs another boat · ' || booking_label(b) || ' · ' || b.guests || ' guests · tap to accept', '/guide', b.id, true);
    else
      perform notify_user(new.assignee_id, 'New job: ' || new.job, booking_label(b) || ' · ' || b.guests || ' guests · tap to accept', '/guide', b.id, true);
    end if;
  elsif new.status is distinct from old.status then
    select coalesce(nullif(full_name, ''), email) into who from profiles where id = new.assignee_id;
    for r in select id from profiles where role = 'admin' and id <> new.assignee_id and id is distinct from b.guide_id loop
      perform notify_user(r.id, who || ' ' || new.status || ' a job', booking_label(b) || coalesce(' · ' || new.note, ''), '/host', b.id, false);
    end loop;
    if b.guide_id is not null and b.guide_id <> new.assignee_id then
      if new.status = 'accepted' then
        perform notify_user(b.guide_id, who || ' is taking the other boat', booking_label(b), '/guide', b.id, true);
      elsif new.status = 'declined' then
        perform notify_user(b.guide_id, who || ' can''t take the other boat', booking_label(b) || coalesce(' · ' || nullif(new.note, ''), '') || ' · pick another guide', '/guide', b.id, true);
      end if;
    end if;
  end if;
  return new;
end $$;

-- The picked guide answers. Accepting confirms the trip and sends their welcome message.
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
      if coalesce(b.boats, 1) > 1 then
        v_msg := v_msg || format(E'\n\nYour group of %s needs %s boats. I''m lining up the other guide and we''ll fish together.', b.guests, b.boats);
      end if;
      if coalesce(g.phone, '') <> '' then v_msg := v_msg || E'\n\nCall or text ' || v_name || ': ' || g.phone; end if;
      insert into notifications (user_id, to_email, to_phone, title, body, link, booking_id, sms, email, kind)
      values (b.guest_id, case when b.guest_id is null then b.guest_email end, case when b.guest_id is null then b.guest_phone end,
        'Welcome from ' || v_name, v_msg, '/account', b.id, true, true, 'update');
      perform notify_user(a.assignee_id, 'You''re booked',
        b.guest_name || ' · ' || booking_label(b) || ' · ' || b.guests || ' guests' || coalesce(' · ' || nullif(b.guest_phone, ''), '')
        || case when coalesce(b.boats, 1) > 1 then ' · pick the other guide now' else '' end, '/guide', b.id, true);
    else
      update bookings set status = 'declined', decided_by = auth.uid(), decided_at = now(),
        host_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), v_name || ' can''t make that day. Pick another day or another guide.') where id = b.id;
    end if;
  end if;
  return case when p_accept then 'accepted' else 'declined' end;
end $$;

-- Who is on each boat of a trip (for the picked guide and admins).
create or replace function public.booking_boats(p_booking uuid)
returns table (assignment_id uuid, assignee_id uuid, name text, photo_url text, job text, status text, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or exists (select 1 from bookings where id = p_booking and guide_id = auth.uid())
          or exists (select 1 from booking_assignments where booking_id = p_booking and assignee_id = auth.uid())) then
    raise exception 'Not your trip.';
  end if;
  return query
    select a.id, a.assignee_id, coalesce(nullif(p.full_name, ''), p.email), p.photo_url, a.job, a.status, a.note
    from booking_assignments a join profiles p on p.id = a.assignee_id
    where a.booking_id = p_booking and a.job like 'Guide%'
    order by a.created_at;
end $$;
grant execute on function public.booking_boats(uuid) to authenticated;

-- Guides free on the trip's dates who aren't already asked for it.
create or replace function public.boat_guide_options(p_booking uuid)
returns table (id uuid, full_name text, photo_url text, home_town text)
language plpgsql stable security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if not found or not (is_admin() or b.guide_id = auth.uid()) then raise exception 'Only the guide on this trip can pick the other guide.'; end if;
  return query
    select p.id, p.full_name, p.photo_url, p.home_town from profiles p
    where p.id in (select guides_free(b.start_date, greatest(b.end_date, b.start_date)))
      and not exists (select 1 from booking_assignments a where a.booking_id = b.id and a.assignee_id = p.id)
    order by p.full_name;
end $$;
grant execute on function public.boat_guide_options(uuid) to authenticated;

-- Ask another guide to take a boat. No guide given = pick one at random from those free.
create or replace function public.add_boat_guide(p_booking uuid, p_guide uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare b bookings; v_have int; v_pick uuid := p_guide;
begin
  select * into b from bookings where id = p_booking for update;
  if not found or not (is_admin() or b.guide_id = auth.uid()) then raise exception 'Only the guide on this trip can pick the other guide.'; end if;
  if b.status not in ('requested', 'accepted') then raise exception 'This trip is not active.'; end if;
  select count(*) into v_have from booking_assignments where booking_id = b.id and job like 'Guide%' and status <> 'declined';
  if v_have >= coalesce(b.boats, 1) then raise exception 'Every boat already has a guide.'; end if;
  if v_pick is null then
    select o.id into v_pick from boat_guide_options(b.id) o order by random() limit 1;
    if v_pick is null then raise exception 'No other guides are free those dates. Call the office at 361-210-8494.'; end if;
  elsif not exists (select 1 from boat_guide_options(b.id) o where o.id = v_pick) then
    raise exception 'That guide isn''t free those dates or was already asked. Pick someone else.';
  end if;
  insert into booking_assignments (booking_id, assignee_id, job, status, assigned_by)
  values (b.id, v_pick, 'Guide (boat ' || (v_have + 1) || ')', 'pending', auth.uid());
  return v_pick;
end $$;
grant execute on function public.add_boat_guide(uuid, uuid) to authenticated;
