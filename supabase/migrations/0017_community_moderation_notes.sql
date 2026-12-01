-- Approve or deny community posts and reviews from the Admin Approvals tab. Deny keeps a reason and tells the poster.
alter table public.posts add column if not exists deny_reason text;
alter table public.posts add column if not exists decided_by uuid references public.profiles(id) on delete set null;
alter table public.posts add column if not exists decided_at timestamptz;
alter table public.reviews add column if not exists deny_reason text;
alter table public.reviews add column if not exists decided_by uuid references public.profiles(id) on delete set null;
alter table public.reviews add column if not exists decided_at timestamptz;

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
  else
    raise exception 'Unknown type';
  end if;
  if not found then raise exception 'That % is gone.', p_type; end if;
  if v_author is not null and v_author <> auth.uid() then
    insert into notifications (user_id, title, body, link, sms)
    values (v_author,
      case when p_approve then format('Your %s is up', v_title) else format('Your %s wasn''t approved', v_title) end,
      case when p_approve then format('Thanks for sharing! Your %s is now in Community.', v_title)
           else format('Reason: %s. You can post again any time.', v_reason) end,
      '/community', false);
  end if;
end $$;
revoke all on function public.moderate(text, uuid, boolean, text) from public;
grant execute on function public.moderate(text, uuid, boolean, text) to authenticated;

-- Admin notices now open the Approvals tab.
create or replace function public.notify_admins_pending() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); what text;
begin
  if not new.pending or (tg_op = 'UPDATE' and (to_jsonb(old) ->> 'pending')::boolean) then return new; end if;
  what := case when tg_table_name = 'posts'
    then format('%s shared a post%s.', new.author_name, case when cardinality(new.photos) > 0 then format(' with %s photo%s', cardinality(new.photos), case when cardinality(new.photos) > 1 then 's' else '' end) else '' end)
    else format('%s left a %s-star review.', new.author_name, j ->> 'stars') end;
  insert into notifications (user_id, title, body, link, sms)
  select p.id, case when tg_table_name = 'posts' then 'Community post to approve' else 'Review to approve' end,
         what || ' Tap to approve or deny it.', '/host?tab=approvals', false
  from profiles p where p.role = 'admin';
  return new;
end $$;
