-- =====================================================================
-- FLAGFALL – Supabase schema, RLS, room RPCs and Realtime authorization
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table if not exists public.rooms (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique check (code ~ '^[A-Z0-9]{5}$'),
  host_id           uuid not null references auth.users(id) on delete cascade,
  status            text not null default 'lobby'
                    check (status in ('lobby', 'starting', 'playing', 'finished')),
  match_seq         int  not null default 0,
  status_changed_at timestamptz not null default now(),
  server_id         text,
  server_heartbeat  timestamptz,
  last_result       jsonb,
  created_at        timestamptz not null default now()
);

create table if not exists public.room_players (
  room_id   uuid not null references public.rooms(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  name      text not null check (char_length(name) between 1 and 16),
  team      text not null check (team in ('red', 'blue')),
  class     text not null default 'scout' check (class in ('scout', 'engineer', 'guardian', 'shadow')),
  ready     boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists room_players_user_idx on public.room_players (user_id);
create index if not exists rooms_status_idx on public.rooms (status);

create table if not exists public.match_results (
  id          bigint generated always as identity primary key,
  room_id     uuid references public.rooms(id) on delete set null,
  match_seq   int  not null,
  winner      text check (winner in ('red', 'blue')),
  red_score   int  not null,
  blue_score  int  not null,
  duration_s  real not null,
  aborted     boolean not null default false,
  players     jsonb not null,
  created_at  timestamptz not null default now()
);

create or replace function public.ff_touch_status() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end $$;

drop trigger if exists ff_rooms_status on public.rooms;
create trigger ff_rooms_status before update on public.rooms
  for each row execute function public.ff_touch_status();

-- ---------------------------------------------------------------- RLS
-- Clients can only READ rooms they belong to. Every write goes through the
-- security-definer functions below (validated server-side) or through the
-- game server using the service-role key. Scores are never client-writable.

alter table public.rooms         enable row level security;
alter table public.room_players  enable row level security;
alter table public.match_results enable row level security;

create or replace function public.ff_is_member(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_players where room_id = p_room and user_id = auth.uid());
$$;

drop policy if exists "members read room" on public.rooms;
create policy "members read room" on public.rooms
  for select to authenticated using (public.ff_is_member(id));

drop policy if exists "members read players" on public.room_players;
create policy "members read players" on public.room_players
  for select to authenticated using (public.ff_is_member(room_id));

drop policy if exists "members read results" on public.match_results;
create policy "members read results" on public.match_results
  for select to authenticated using (room_id is not null and public.ff_is_member(room_id));

revoke insert, update, delete on public.rooms, public.room_players, public.match_results from anon, authenticated;
grant select on public.rooms, public.room_players, public.match_results to authenticated;

-- ---------------------------------------------------------------- helpers

create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;

create or replace function public.ff_new_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..5 loop
      c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from rooms where code = c);
  end loop;
  return c;
end $$;

create or replace function public.ff_clean_name(p_name text) returns text
language sql immutable as $$
  select nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[^[:alnum:] _.!-]', '', 'g')), 16), '');
$$;

-- Internal helpers must not be callable by clients.
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;
revoke execute on function public.ff_new_code() from public, anon, authenticated;

-- ---------------------------------------------------------------- RPCs

create or replace function public.ff_create_room(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_name text := ff_clean_name(p_name);
  v_code text;
  v_room uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if v_name is null then raise exception 'bad_name'; end if;
  if (select count(*) from rooms where host_id = v_uid and created_at > now() - interval '10 minutes') >= 6 then
    raise exception 'rate_limited: too many rooms, try again in a few minutes';
  end if;
  v_code := ff_new_code();
  insert into rooms (code, host_id) values (v_code, v_uid) returning id into v_room;
  insert into room_players (room_id, user_id, name, team) values (v_room, v_uid, v_name, 'red');
  return v_code;
end $$;

create or replace function public.ff_join_room(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  v_name text := ff_clean_name(p_name);
  r      rooms;
  v_red  int;
  v_blue int;
  v_team text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if v_name is null then raise exception 'bad_name'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;

  -- Already a member (reconnect / page reload): keep your slot, even mid-match.
  if exists (select 1 from room_players where room_id = r.id and user_id = v_uid) then
    if r.status in ('lobby', 'finished') then
      update room_players set name = v_name where room_id = r.id and user_id = v_uid;
    end if;
    return ff_room_json(r.id);
  end if;

  if r.status not in ('lobby', 'finished') then raise exception 'match_in_progress'; end if;
  select count(*) filter (where team = 'red'), count(*) filter (where team = 'blue')
    into v_red, v_blue from room_players where room_id = r.id;
  if v_red + v_blue >= 8 then raise exception 'room_full'; end if;

  -- Automatic team balancing
  v_team := case when v_red < v_blue then 'red'
                 when v_blue < v_red then 'blue'
                 when random() < 0.5 then 'red' else 'blue' end;
  insert into room_players (room_id, user_id, name, team, class)
  values (r.id, v_uid, v_name, v_team,
          (array['scout', 'engineer', 'guardian', 'shadow'])[1 + floor(random() * 4)::int]);
  return ff_room_json(r.id);
end $$;

create or replace function public.ff_get_room(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_room uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select id into v_room from rooms where code = upper(p_code);
  if not found then raise exception 'room_not_found'; end if;
  if not ff_is_member(v_room) then raise exception 'not_member'; end if;
  return ff_room_json(v_room);
end $$;

create or replace function public.ff_set_loadout(p_code text, p_team text, p_class text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  r      rooms;
  v_cur  text;
  v_cnt_target int;
  v_cnt_cur    int;
begin
  if p_team not in ('red', 'blue') or p_class not in ('scout', 'engineer', 'guardian', 'shadow') then
    raise exception 'bad_input';
  end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  select team into v_cur from room_players where room_id = r.id and user_id = v_uid;
  if not found then raise exception 'not_member'; end if;
  if v_cur <> p_team then
    select count(*) into v_cnt_target from room_players where room_id = r.id and team = p_team;
    select count(*) into v_cnt_cur    from room_players where room_id = r.id and team = v_cur;
    if abs((v_cnt_target + 1) - (v_cnt_cur - 1)) > 1 then raise exception 'unbalanced'; end if;
  end if;
  update room_players set team = p_team, class = p_class where room_id = r.id and user_id = v_uid;
end $$;

create or replace function public.ff_set_ready(p_code text, p_ready boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where code = upper(p_code);
  if not found then raise exception 'room_not_found'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update room_players set ready = coalesce(p_ready, false) where room_id = r.id and user_id = auth.uid();
  if not found then raise exception 'not_member'; end if;
end $$;

create or replace function public.ff_start_match(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r      rooms;
  v_red  int;
  v_blue int;
  v_from text;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  if (select count(*) from room_players where room_id = r.id) < 2 then raise exception 'not_enough_players'; end if;
  if exists (select 1 from room_players where room_id = r.id and user_id <> r.host_id and not ready) then
    raise exception 'players_not_ready';
  end if;

  -- Final auto-balance: move the most recent non-host joiners until |red-blue| <= 1
  loop
    select count(*) filter (where team = 'red'), count(*) filter (where team = 'blue')
      into v_red, v_blue from room_players where room_id = r.id;
    exit when abs(v_red - v_blue) <= 1;
    v_from := case when v_red > v_blue then 'red' else 'blue' end;
    update room_players set team = case when v_from = 'red' then 'blue' else 'red' end
     where room_id = r.id and user_id = (
       select user_id from room_players where room_id = r.id and team = v_from
       order by (user_id = r.host_id), joined_at desc limit 1);
  end loop;

  update rooms set status = 'starting', match_seq = match_seq + 1, server_id = null,
                   server_heartbeat = null, last_result = null
   where id = r.id;
end $$;

-- If no game server claims the match, any member can cancel back to the lobby.
create or replace function public.ff_cancel_start(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if not ff_is_member(r.id) then raise exception 'not_member'; end if;
  if r.status = 'starting' then
    update rooms set status = 'lobby',
      last_result = jsonb_build_object('winner', null, 'scores', jsonb_build_object('red', 0, 'blue', 0), 'aborted', true)
     where id = r.id;
    update room_players set ready = false where room_id = r.id;
  end if;
end $$;

create or replace function public.ff_return_to_lobby(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if not ff_is_member(r.id) then raise exception 'not_member'; end if;
  if r.status = 'finished' then
    update rooms set status = 'lobby', server_id = null where id = r.id;
    update room_players set ready = false where room_id = r.id;
  end if;
end $$;

create or replace function public.ff_leave_room(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rooms;
  v_next uuid;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then return; end if;
  delete from room_players where room_id = r.id and user_id = auth.uid();
  if not found then return; end if;
  select user_id into v_next from room_players where room_id = r.id order by joined_at limit 1;
  if v_next is null then
    if r.status in ('lobby', 'finished', 'starting') then delete from rooms where id = r.id; end if;
  elsif r.host_id = auth.uid() then
    update rooms set host_id = v_next where id = r.id;
  end if;
end $$;

create or replace function public.ff_kick_player(p_code text, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  if p_user = r.host_id then raise exception 'bad_input'; end if;
  delete from room_players where room_id = r.id and user_id = p_user;
end $$;

-- Optional housekeeping (schedule with pg_cron: select cron.schedule('ff-cleanup','*/30 * * * *','select public.ff_cleanup()');)
create or replace function public.ff_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from rooms
   where created_at < now() - interval '12 hours'
     and (status <> 'playing' or server_heartbeat is null or server_heartbeat < now() - interval '5 minutes');
$$;
revoke execute on function public.ff_cleanup() from public, anon, authenticated;

-- ---------------------------------------------------------------- Realtime
-- Lobby live updates via Postgres Changes (RLS applies to these).
do $$
begin
  begin
    alter publication supabase_realtime add table public.rooms;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.room_players;
  exception when duplicate_object then null;
  end;
end $$;

-- Private channel authorization (Broadcast / Presence).
--   ff:<CODE>:<team>        game snapshots   -> members of that team may READ; nobody may WRITE (server uses service role)
--   ffin:<CODE>:<user_id>   player input     -> only that user may READ/WRITE
--   lobby:<CODE>            lobby presence   -> room members
-- Do NOT `alter table realtime.messages ...` – RLS is already enabled there.

drop policy if exists "ff team snapshots read" on realtime.messages;
create policy "ff team snapshots read" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and split_part((select realtime.topic()), ':', 1) = 'ff'
    and exists (
      select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id
       where r.code = split_part((select realtime.topic()), ':', 2)
         and rp.user_id = (select auth.uid())
         and rp.team = split_part((select realtime.topic()), ':', 3))
  );

drop policy if exists "ff input read" on realtime.messages;
create policy "ff input read" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and split_part((select realtime.topic()), ':', 1) = 'ffin'
    and split_part((select realtime.topic()), ':', 3) = (select auth.uid())::text
    and exists (
      select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id
       where r.code = split_part((select realtime.topic()), ':', 2) and rp.user_id = (select auth.uid()))
  );

drop policy if exists "ff input write" on realtime.messages;
create policy "ff input write" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and split_part((select realtime.topic()), ':', 1) = 'ffin'
    and split_part((select realtime.topic()), ':', 3) = (select auth.uid())::text
    and exists (
      select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id
       where r.code = split_part((select realtime.topic()), ':', 2) and rp.user_id = (select auth.uid()))
  );

drop policy if exists "ff lobby read" on realtime.messages;
create policy "ff lobby read" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part((select realtime.topic()), ':', 1) = 'lobby'
    and exists (
      select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id
       where r.code = split_part((select realtime.topic()), ':', 2) and rp.user_id = (select auth.uid()))
  );

drop policy if exists "ff lobby presence" on realtime.messages;
create policy "ff lobby presence" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and split_part((select realtime.topic()), ':', 1) = 'lobby'
    and exists (
      select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id
       where r.code = split_part((select realtime.topic()), ':', 2) and rp.user_id = (select auth.uid()))
  );
