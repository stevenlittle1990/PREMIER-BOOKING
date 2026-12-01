-- Admins can add a waiver for a guest (signed in person on the admin's phone, or on paper), fix one, or delete one.
alter table public.waivers add column if not exists signer_phone text;
alter table public.waivers add column if not exists added_by uuid references public.profiles(id) on delete set null;
alter table public.waivers add column if not exists note text;
alter table public.waivers add column if not exists edited_at timestamptz;
create policy "admin adds waivers" on public.waivers for insert to authenticated with check (is_admin());
create policy "admin edits waivers" on public.waivers for update to authenticated using (is_admin()) with check (is_admin());
create policy "admin deletes waivers" on public.waivers for delete to authenticated using (is_admin());
