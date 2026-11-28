-- Applied to the top-top Supabase project (ca-central-1). One profile per player
-- (anonymous now, linked to Google/Apple later: same id).
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 16),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- for now a player sees only their own row; the friends step widens this to friends
create policy "read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- the code and id are fixed: a player can only change their name
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;

-- a friend code: 6 characters, no 0/O/1/I so it reads aloud cleanly
create or replace function public.new_friend_code() returns text
language plpgsql set search_path = '' as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where code = c);
  end loop;
  return c;
end $$;

-- every new user (anonymous or not) gets a profile at once
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(coalesce(new.raw_user_meta_data->>'name', ''));
begin
  if char_length(n) not between 2 and 16 then n := 'Player'; end if;
  insert into public.profiles (id, name, code) values (new.id, n, public.new_friend_code());
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

revoke execute on function public.new_friend_code() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
