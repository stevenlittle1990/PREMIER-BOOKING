-- Only an admin can make someone a guide or house owner (guides now edit their own profile row).
create or replace function public.guard_profile_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() and (
       new.role is distinct from old.role
    or new.team_type is distinct from old.team_type
    or new.worker_type is distinct from old.worker_type) then
    raise exception 'Only an admin can change roles';
  end if;
  return new;
end $$;
