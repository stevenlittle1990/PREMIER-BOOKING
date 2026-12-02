-- Texts and emails to people with no account (callers the admin added, guest checkouts) are stored with no user.
alter table public.notifications alter column user_id drop not null;
