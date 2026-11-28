-- test bots: friends anyone can add (codes TEST22, TEST33, TEST44) to try friends and co-op
-- invites without a second phone. They accept at once and, invited, join your lobby, played by
-- the game's own bot. Remove before release (delete the users; the column can stay).
alter table public.profiles add column bot_skill text check (bot_skill in ('easy', 'normal', 'hard'));

insert into auth.users (id, instance_id, aud, role, is_anonymous, raw_user_meta_data, created_at, updated_at) values
  ('b0700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true, '{"name":"Pip"}', now(), now()),
  ('b0700000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true, '{"name":"Juno"}', now(), now()),
  ('b0700000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true, '{"name":"Bolt"}', now(), now());

update public.profiles set code = 'TEST22', bot_skill = 'easy'   where id = 'b0700000-0000-4000-8000-000000000001';
update public.profiles set code = 'TEST33', bot_skill = 'normal' where id = 'b0700000-0000-4000-8000-000000000002';
update public.profiles set code = 'TEST44', bot_skill = 'hard'   where id = 'b0700000-0000-4000-8000-000000000003';

-- adding a bot makes you friends at once
create or replace function public.add_friend(p_code text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  them public.profiles%rowtype;
  link public.friend_links%rowtype;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into them from public.profiles where code = upper(btrim(p_code));
  if not found then return json_build_object('result', 'not_found'); end if;
  if them.id = me then return json_build_object('result', 'self'); end if;

  select * into link from public.friend_links
    where (requester = me and addressee = them.id) or (requester = them.id and addressee = me);
  if found then
    if link.status = 'accepted' then
      return json_build_object('result', 'already', 'id', them.id, 'name', them.name);
    elsif link.requester = me then
      return json_build_object('result', 'pending', 'id', them.id, 'name', them.name);
    else
      update public.friend_links set status = 'accepted', accepted_at = now()
        where requester = them.id and addressee = me;
      return json_build_object('result', 'accepted', 'id', them.id, 'name', them.name);
    end if;
  end if;

  if them.bot_skill is not null then
    insert into public.friend_links (requester, addressee, status, accepted_at) values (me, them.id, 'accepted', now());
    return json_build_object('result', 'accepted', 'id', them.id, 'name', them.name);
  end if;

  -- keep request spam in check
  if (select count(*) from public.friend_links where requester = me and status = 'pending') >= 50 then
    return json_build_object('result', 'limit');
  end if;
  insert into public.friend_links (requester, addressee) values (me, them.id);
  return json_build_object('result', 'sent', 'id', them.id, 'name', them.name);
end $$;

-- the list now says which friends are bots, and how good
drop function public.my_friends();
create function public.my_friends()
returns table (id uuid, name text, kind text, since timestamptz, last_seen timestamptz, bot_skill text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name,
    case when l.status = 'accepted' then 'friend'
         when l.requester = auth.uid() then 'outgoing'
         else 'incoming' end,
    coalesce(l.accepted_at, l.created_at), p.last_seen, p.bot_skill
  from public.friend_links l
  join public.profiles p on p.id = case when l.requester = auth.uid() then l.addressee else l.requester end
  where auth.uid() in (l.requester, l.addressee)
  order by p.name;
$$;
revoke execute on function public.my_friends() from public, anon;
grant execute on function public.my_friends() to authenticated;
