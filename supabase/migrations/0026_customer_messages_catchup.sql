-- Catch-up for 0014_customer_messages, which never reached the live database (found in the 2026-12-10 mock run).
-- Adds what was missing without undoing anything from 0015-0025:
--   * "We got your request" to the customer as soon as they send a request (one per grouped request).
--   * The confirmation for a trip carries Jason's what-to-expect / what-to-bring note (Settings: trip_confirmation_text).
--   * A friendlier decline message.
--   * A reminder about a week before each confirmed booking (every morning, 9 or 10 AM Texas time).
--   * Guest checkout keeps the "yes to texts / emails" boxes (the live version dropped them) and still takes a guide pick.
-- Keeps 0025's rule that the guide the customer picked doesn't also get the admin's "New booking request".

alter table public.bookings add column if not exists reminder_sent_at timestamptz;

insert into public.app_settings (key, value) values
('trip_confirmation_text', $t$Thank you for choosing Port O'Connor Premier Lodge for your guiding and/or lodging needs. We appreciate your business.

If you booked a guide, here is what to expect and what to bring. All trips are 4 to 5 hours long. Your guide will touch base with you on the time and where to meet.

1. Your guide supplies all the gear for fishing.
2. Your guide supplies all the ice, with an ice chest on board. Please don't bring your own ice chest. A small over-the-shoulder carry-on is OK, but large chests are not allowed on the boat.
3. Bring any food and drinks you like. Adult beverages are fine, but no glass bottles please, and no bananas.
4. No black-soled shoes please. Sunscreen, sunglasses and a hat are recommended.
5. At the end of the trip, all fish are cleaned and bagged for you to take on your way.

Thank you again for booking. We look forward to having you aboard.$t$)
on conflict (key) do nothing;

-- One helper that messages whoever made a booking, with or without an account.
create or replace function public.message_customer(b public.bookings, p_title text, p_body text, p_link text, p_sms boolean, p_sms_body text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if b.guest_id is not null then
    insert into notifications (user_id, title, body, link, booking_id, sms, sms_body)
    values (b.guest_id, p_title, p_body, p_link, b.id, p_sms, p_sms_body);
  elsif coalesce(b.guest_email, '') <> '' or coalesce(b.guest_phone, '') <> '' then
    insert into notifications (user_id, to_email, to_phone, title, body, link, booking_id, sms, sms_body)
    values (null, nullif(b.guest_email, ''), nullif(b.guest_phone, ''), p_title, p_body, p_link, b.id, p_sms, p_sms_body);
  end if;
end $$;
revoke all on function public.message_customer(public.bookings, text, text, text, boolean, text) from public, anon, authenticated;

-- Where a customer should look: their trips if they have an account, otherwise the listing page.
create or replace function public.customer_link(b public.bookings) returns text language sql stable security definer set search_path = public as $$
  select case when b.guest_id is not null then '/account'
    else coalesce((select case when l.kind = 'stay' then '/stays/' else '/trips/' end || l.slug from listings l where l.id = b.listing_id), '/') end;
$$;

-- Everything booked together, as one line.
create or replace function public.group_label(b public.bookings, p_status text default null) returns text language sql stable security definer set search_path = public as $$
  select coalesce(string_agg(booking_label(x), '; ' order by x.start_date, x.start_time), booking_label(b))
  from bookings x where (x.id = b.id or (b.group_id is not null and x.group_id = b.group_id)) and (p_status is null or x.status = p_status);
$$;

create or replace function public.on_booking_change() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; owner uuid; is_trip boolean; note text;
begin
  select l.owner_id, l.kind = 'trip' into owner, is_trip from listings l where l.id = new.listing_id;
  if tg_op = 'INSERT' then
    for r in select p.id from profiles p where (p.role = 'admin' or p.id = owner) and p.id is distinct from new.guide_id loop
      perform notify_user(r.id, 'New booking request', new.guest_name || ' · ' || booking_label(new) || ' · ' || new.guests || ' guests', '/host', new.id, true);
    end loop;
    -- One "we got it" per request, even when a stay and trips were sent together.
    if new.group_id is null or not exists (select 1 from notifications n join bookings x on x.id = n.booking_id
                                           where x.group_id = new.group_id and n.title = 'We got your request') then
      perform message_customer(new, 'We got your request',
        'Thanks, ' || split_part(new.guest_name, ' ', 1) || '! We got your request for ' || group_label(new) || '. ' ||
        case when new.guide_id is not null then 'Your guide will confirm shortly.' else 'We''ll check the dates and get back to you, usually within a day.' end ||
        ' Questions? Call 361-210-8494.',
        customer_link(new), true,
        'POC Premier Lodge: we got your request for ' || group_label(new) || '. We''ll confirm soon. Questions? 361-210-8494');
    end if;
  elsif new.status is distinct from old.status and new.status = 'accepted' then
    select value into note from app_settings where key = 'trip_confirmation_text';
    perform message_customer(new, 'Your booking is confirmed',
      booking_label(new) || ' is confirmed.' || coalesce(' Note from us: ' || nullif(new.host_note, ''), '') ||
      case when is_trip and note is not null then E'\n\n' || note else '' end,
      customer_link(new), true,
      'POC Premier Lodge: you''re confirmed for ' || booking_label(new) || '.' ||
      case when is_trip then ' Your guide will touch base on the time and where to meet.' else '' end);
  elsif new.status is distinct from old.status and new.status = 'declined' then
    perform message_customer(new, 'About your booking request',
      'We''re sorry, we can''t do ' || booking_label(new) || '.' || coalesce(' ' || nullif(new.host_note, ''), '') ||
      ' Pick another day or guide in the app, or call 361-210-8494 and we''ll help.',
      customer_link(new), true);
  elsif new.status is distinct from old.status and new.status = 'cancelled' then
    for r in select p.id from profiles p where p.role = 'admin' or p.id = owner
             union select a.assignee_id from booking_assignments a where a.booking_id = new.id loop
      perform notify_user(r.id, 'Booking cancelled', new.guest_name || ' · ' || booking_label(new), '/host', new.id, true);
    end loop;
  end if;
  return new;
end $$;

-- A text (and email) about a week before each confirmed booking. Runs every morning.
create or replace function public.send_trip_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; today date := (now() at time zone 'America/Chicago')::date; is_trip boolean;
begin
  for b in
    select distinct on (coalesce(x.group_id, x.id)) x.*
    from bookings x
    where x.status = 'accepted' and x.reminder_sent_at is null
      and x.start_date > today and x.start_date <= today + 7
      and (x.decided_at is null or x.decided_at < now() - interval '12 hours')
    order by coalesce(x.group_id, x.id), x.start_date
  loop
    select exists (select 1 from bookings y join listings l on l.id = y.listing_id
                   where (y.id = b.id or (b.group_id is not null and y.group_id = b.group_id)) and y.status = 'accepted' and l.kind = 'trip') into is_trip;
    perform message_customer(b::bookings, 'Your trip is coming up',
      'See you soon! ' || group_label(b::bookings, 'accepted') || '.' ||
      case when is_trip then ' Your guide will touch base with you on the time and where to meet. Remember: no black-soled shoes, no glass, no bananas, and no large ice chests.' else '' end ||
      ' Questions? Call 361-210-8494.',
      customer_link(b::bookings), true,
      'POC Premier Lodge: see you soon! ' || group_label(b::bookings, 'accepted') || '.' ||
      case when is_trip then ' Your guide will text you the time and where to meet. No glass, no bananas, no black-soled shoes.' else '' end);
    update bookings set reminder_sent_at = now()
      where status = 'accepted' and (id = b.id or (b.group_id is not null and group_id = b.group_id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.send_trip_reminders() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'trip-reminders';
    perform cron.schedule('trip-reminders', '0 15 * * *', 'select public.send_trip_reminders()');
  end if;
end $$;

-- Guest checkout with the opt-in boxes, and the guide pick from 0022.
drop function if exists public.guest_inquiry(jsonb, text, text, text);
create or replace function public.guest_inquiry(p_items jsonb, p_name text, p_email text, p_phone text,
  p_marketing_email boolean default false, p_marketing_sms boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  it jsonb; grp uuid := null; n int := 0;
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

  insert into guest_contacts (email, name, phone, marketing_email, marketing_sms, consent_at)
  values (v_email, v_name, v_phone, coalesce(p_marketing_email, false), coalesce(p_marketing_sms, false),
          case when p_marketing_email or p_marketing_sms then now() end)
  on conflict (email) do update set name = excluded.name, phone = excluded.phone,
    marketing_email = excluded.marketing_email, marketing_sms = excluded.marketing_sms,
    consent_at = coalesce(excluded.consent_at, guest_contacts.consent_at), updated_at = now();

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
revoke all on function public.guest_inquiry(jsonb, text, text, text, boolean, boolean) from public;
grant execute on function public.guest_inquiry(jsonb, text, text, text, boolean, boolean) to anon, authenticated;
