-- Fix ambiguous column names in the extra-boat helpers, and don't send the picked guide the admin's
-- "New booking request" notice on top of their own "Booking request for you".
create or replace function public.booking_boats(p_booking uuid)
returns table (assignment_id uuid, assignee_id uuid, name text, photo_url text, job text, status text, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_admin() or exists (select 1 from bookings k where k.id = p_booking and k.guide_id = auth.uid())
          or exists (select 1 from booking_assignments x where x.booking_id = p_booking and x.assignee_id = auth.uid())) then
    raise exception 'Not your trip.';
  end if;
  return query
    select a.id, a.assignee_id, coalesce(nullif(p.full_name, ''), p.email), p.photo_url, a.job, a.status, a.note
    from booking_assignments a join profiles p on p.id = a.assignee_id
    where a.booking_id = p_booking and a.job like 'Guide%'
    order by a.created_at;
end $$;

create or replace function public.boat_guide_options(p_booking uuid)
returns table (id uuid, full_name text, photo_url text, home_town text)
language plpgsql stable security definer set search_path = public as $$
declare b bookings;
begin
  select k.* into b from bookings k where k.id = p_booking;
  if not found or not (is_admin() or b.guide_id = auth.uid()) then raise exception 'Only the guide on this trip can pick the other guide.'; end if;
  return query
    select p.id, p.full_name, p.photo_url, p.home_town from profiles p
    where p.id in (select f from guides_free(b.start_date, greatest(b.end_date, b.start_date)) f)
      and not exists (select 1 from booking_assignments a where a.booking_id = b.id and a.assignee_id = p.id)
    order by p.full_name;
end $$;

create or replace function public.on_booking_change() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; owner uuid;
begin
  select l.owner_id into owner from listings l where l.id = new.listing_id;
  if tg_op = 'INSERT' then
    for r in select p.id from profiles p where (p.role = 'admin' or p.id = owner) and p.id is distinct from new.guide_id loop
      perform notify_user(r.id, 'New booking request', new.guest_name || ' · ' || booking_label(new) || ' · ' || new.guests || ' guests', '/host', new.id, true);
    end loop;
  elsif new.status is distinct from old.status and new.status in ('accepted', 'declined') then
    insert into notifications (user_id, to_email, to_phone, title, body, link, booking_id, sms, email, kind)
    values (new.guest_id, case when new.guest_id is null then new.guest_email end, case when new.guest_id is null then new.guest_phone end,
      case when new.status = 'accepted' then 'Your booking is confirmed' else 'Your booking request was declined' end,
      booking_label(new) || coalesce(' · ' || new.host_note, ''), '/account', new.id, true, true, 'update');
  elsif new.status is distinct from old.status and new.status = 'cancelled' then
    for r in select p.id from profiles p where p.role = 'admin' or p.id = owner
             union select a.assignee_id from booking_assignments a where a.booking_id = new.id loop
      perform notify_user(r.id, 'Booking cancelled', new.guest_name || ' · ' || booking_label(new), '/host', new.id, true);
    end loop;
  end if;
  return new;
end $$;
