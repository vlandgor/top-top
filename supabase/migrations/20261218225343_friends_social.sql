-- Friends, more: best clears of each room (the room card's "Friends' best"), what friends did
-- lately (the Friends tab's Activity), and adding someone you played with by their id.
-- Every read and write goes through these functions, which check who is asking.

-- two players are friends (an accepted link either way)
create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friend_links
    where status = 'accepted' and ((requester = a and addressee = b) or (requester = b and addressee = a)));
$$;
revoke execute on function public.are_friends(uuid, uuid) from public, anon;

-- add someone you played with, by their id (their code isn't on your phone): as add_friend
create or replace function public.add_friend_id(p_id uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select code into c from public.profiles where id = p_id;
  if c is null then return json_build_object('result', 'not_found'); end if;
  return public.add_friend(c);
end $$;

-- ---- best clears ------------------------------------------------------------------------------
-- one row per room, group size and group (its players, sorted): that group's best time
create table public.room_clears (
  room text not null check (char_length(room) between 1 and 32),
  size smallint not null check (size between 1 and 4),
  players uuid[] not null check (cardinality(players) between 1 and 4),
  names text[] not null,
  ticks integer not null check (ticks > 0),
  at timestamptz not null default now(),
  primary key (room, size, players)
);
create index room_clears_best on public.room_clears (room, size, ticks);
alter table public.room_clears enable row level security;
revoke all on public.room_clears from anon, authenticated;

-- a clear of a room, by a group you were in (alone: just you); kept if it's the group's best
create or replace function public.record_clear(p_room text, p_size int, p_ticks int, p_players uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ps uuid[] := (select array_agg(x order by x) from (select distinct unnest(p_players) x) s);
  ns text[];
begin
  if me is null then raise exception 'not signed in'; end if;
  if not (me = any(ps)) or cardinality(ps) <> p_size then raise exception 'bad group'; end if;
  select array_agg(coalesce(p.name, '?') order by u.x) into ns
    from unnest(ps) u(x) left join public.profiles p on p.id = u.x;
  insert into public.room_clears (room, size, players, names, ticks) values (p_room, p_size, ps, ns, p_ticks)
  on conflict (room, size, players) do update set ticks = least(public.room_clears.ticks, excluded.ticks),
    names = excluded.names, at = case when excluded.ticks < public.room_clears.ticks then now() else public.room_clears.at end;
end $$;

-- the best three times on a room at a group size among groups with you or a friend of yours in them
create or replace function public.friends_best(p_room text, p_size int)
returns table (names text[], players uuid[], ticks int, mine boolean)
language sql stable security definer set search_path = '' as $$
  select c.names, c.players, c.ticks, auth.uid() = any(c.players)
  from public.room_clears c
  where c.room = p_room and c.size = p_size
    and (auth.uid() = any(c.players) or exists (select 1 from unnest(c.players) u(x) where public.are_friends(auth.uid(), u.x)))
  order by c.ticks
  limit 3;
$$;

-- ---- activity -----------------------------------------------------------------------------------
-- what a player did that their friends see: a first clear of a room, a boss beaten, a mode
-- unlocked, a Dungeon wing cleared
create table public.activity (
  id bigint generated always as identity primary key,
  player uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('clear', 'boss', 'unlock', 'wing')),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 1024),
  at timestamptz not null default now()
);
create index activity_player on public.activity (player, at desc);
alter table public.activity enable row level security;
revoke all on public.activity from anon, authenticated;

create or replace function public.post_activity(p_kind text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  -- keep it in check: at most 200 a day
  if (select count(*) from public.activity where player = me and at > now() - interval '1 day') >= 200 then return; end if;
  insert into public.activity (player, kind, data) values (me, p_kind, coalesce(p_data, '{}'::jsonb));
end $$;

-- your friends' activity of the last two weeks, newest first
create or replace function public.friends_activity()
returns table (player uuid, name text, kind text, data jsonb, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.player, p.name, a.kind, a.data, a.at
  from public.activity a join public.profiles p on p.id = a.player
  where a.at > now() - interval '14 days' and public.are_friends(auth.uid(), a.player)
  order by a.at desc
  limit 40;
$$;

revoke execute on function public.add_friend_id(uuid), public.record_clear(text, int, int, uuid[]), public.friends_best(text, int),
  public.post_activity(text, jsonb), public.friends_activity() from public, anon;
grant execute on function public.add_friend_id(uuid), public.record_clear(text, int, int, uuid[]), public.friends_best(text, int),
  public.post_activity(text, jsonb), public.friends_activity() to authenticated;
