-- Community safety: new posts and reviews wait for an admin to approve them, and every admin gets a notice.
-- Plus star ratings per house and trip for the cards and listing pages.

-- pending = waiting for an admin. hidden stays the "not shown to the public" switch.
alter table public.posts add column if not exists pending boolean not null default false;
alter table public.reviews add column if not exists pending boolean not null default false;

update public.app_settings set value = 'true' where key = 'community_needs_approval';

create or replace function public.posts_before_insert() returns trigger language plpgsql security definer set search_path = public as $$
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

-- A changed review goes back for approval too, since its photos may have changed.
create or replace function public.submit_review(p_token uuid, p_stars int, p_body text, p_photos text[], p_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare b record; rid uuid; prefix text := '%/storage/v1/object/public/community/reviews/' || p_token::text || '/%'; ph text;
  v_name text; v_hold boolean;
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
  insert into reviews (booking_id, listing_id, author_id, author_name, stars, body, photos, hidden, pending)
  values (b.id, b.listing_id, b.guest_id, v_name, p_stars, btrim(coalesce(p_body, '')), coalesce(p_photos, '{}'), v_hold, v_hold)
  on conflict (booking_id) do update set stars = excluded.stars, body = excluded.body, photos = excluded.photos,
    author_name = excluded.author_name, updated_at = now(),
    hidden = case when v_hold then true else reviews.hidden end,
    pending = case when v_hold then true else reviews.pending end
  returning id into rid;
  return rid;
end $$;

-- Tell every admin when something is waiting. In-app notice and email (texts stay off so a busy day doesn't blow up phones).
create or replace function public.notify_admins_pending() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); what text;
begin
  if not new.pending or (tg_op = 'UPDATE' and (to_jsonb(old) ->> 'pending')::boolean) then return new; end if;
  what := case when tg_table_name = 'posts'
    then format('%s shared a post%s.', new.author_name, case when cardinality(new.photos) > 0 then format(' with %s photo%s', cardinality(new.photos), case when cardinality(new.photos) > 1 then 's' else '' end) else '' end)
    else format('%s left a %s-star review.', new.author_name, j ->> 'stars') end;
  insert into notifications (user_id, title, body, link, sms)
  select p.id, case when tg_table_name = 'posts' then 'Community post to approve' else 'Review to approve' end,
         what || ' Look it over and tap Approve or Remove.', '/community', false
  from profiles p where p.role = 'admin';
  return new;
end $$;
create trigger posts_notify_pending after insert on public.posts for each row execute function public.notify_admins_pending();
create trigger reviews_notify_pending after insert or update of pending on public.reviews for each row execute function public.notify_admins_pending();

-- Average stars and count for each house and trip, approved reviews only.
create or replace view public.listing_ratings with (security_invoker = true) as
  select listing_id, round(avg(stars)::numeric, 1)::float8 as avg, count(*)::int as count,
         count(*) filter (where stars = 5)::int as s5, count(*) filter (where stars = 4)::int as s4, count(*) filter (where stars = 3)::int as s3,
         count(*) filter (where stars = 2)::int as s2, count(*) filter (where stars = 1)::int as s1
  from public.reviews where not hidden group by listing_id;
grant select on public.listing_ratings to anon, authenticated;
