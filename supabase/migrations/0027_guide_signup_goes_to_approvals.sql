-- The "New guide sign-up" notice told admins to look in Team, but the Approve guide button lives in Approvals.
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
    select id, 'New guide sign-up', coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email) || ' wants a guide page. Tap Approve guide in Approvals.', '/host?tab=approvals', true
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
    select id, 'New guide sign-up', v_name || ' wants a guide page. Tap Approve guide in Approvals.', '/host?tab=approvals', true from profiles where role = 'admin';
  end if;
end $$;
