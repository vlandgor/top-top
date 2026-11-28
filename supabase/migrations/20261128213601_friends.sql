-- when a player was last in the game, for "last seen" in friends lists
alter table public.profiles add column last_seen timestamptz not null default now();

-- one row per pair of players: a request (pending) or a friendship (accepted)
create table public.friend_links (
  requester uuid not null references public.profiles(id) on delete cascade,
  addressee uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);
-- a pair has one link, whoever asked first
create unique index friend_links_pair on public.friend_links (least(requester, addressee), greatest(requester, addressee));
create index friend_links_addressee on public.friend_links (addressee);

alter table public.friend_links enable row level security;
create policy "see own links" on public.friend_links
  for select to authenticated using ((select auth.uid()) in (requester, addressee));
revoke insert, update, delete on public.friend_links from anon, authenticated;
grant select on public.friend_links to authenticated;

-- every change goes through these functions, which check who is asking

-- add a friend by their code. If they already asked you, this accepts.
-- returns {result: sent|accepted|already|pending|not_found|self|limit, id, name}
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

  -- keep request spam in check
  if (select count(*) from public.friend_links where requester = me and status = 'pending') >= 50 then
    return json_build_object('result', 'limit');
  end if;
  insert into public.friend_links (requester, addressee) values (me, them.id);
  return json_build_object('result', 'sent', 'id', them.id, 'name', them.name);
end $$;

-- accept or decline a request someone sent you
create or replace function public.answer_friend(p_from uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_accept then
    update public.friend_links set status = 'accepted', accepted_at = now()
      where requester = p_from and addressee = me and status = 'pending';
  else
    delete from public.friend_links where requester = p_from and addressee = me and status = 'pending';
  end if;
end $$;

-- remove a friend, or cancel a request you sent
create or replace function public.remove_friend(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from public.friend_links
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
end $$;

-- your friends and requests, with their names and when they were last in the game
create or replace function public.my_friends()
returns table (id uuid, name text, kind text, since timestamptz, last_seen timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name,
    case when l.status = 'accepted' then 'friend'
         when l.requester = auth.uid() then 'outgoing'
         else 'incoming' end,
    coalesce(l.accepted_at, l.created_at), p.last_seen
  from public.friend_links l
  join public.profiles p on p.id = case when l.requester = auth.uid() then l.addressee else l.requester end
  where auth.uid() in (l.requester, l.addressee)
  order by p.name;
$$;

-- the game says it is still here
create or replace function public.seen() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set last_seen = now() where id = auth.uid();
$$;

revoke execute on function public.add_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid),
  public.my_friends(), public.seen() from public, anon;
grant execute on function public.add_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid),
  public.my_friends(), public.seen() to authenticated;
