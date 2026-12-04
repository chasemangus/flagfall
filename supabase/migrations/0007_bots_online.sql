-- FLAGFALL 0007: online rooms can be filled with server-run bots.
--   rooms.team_size  players per team the match is played at (1–8); the game server fills empty slots with bots
--   rooms.bot_skill  how well those bots play

alter table public.rooms
  add column if not exists team_size int not null default 4,
  add column if not exists bot_skill text not null default 'Normal';

alter table public.rooms drop constraint if exists rooms_team_size_check;
alter table public.rooms add constraint rooms_team_size_check check (team_size between 1 and 8);
alter table public.rooms drop constraint if exists rooms_bot_skill_check;
alter table public.rooms add constraint rooms_bot_skill_check
  check (bot_skill in ('Rookie', 'Easy', 'Normal', 'Hard', 'Expert'));

-- Host sets the match size and bot skill while in the lobby.
create or replace function public.ff_set_room_options(p_code text, p_team_size int, p_bot_skill text) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if p_team_size is null or p_team_size not between 1 and 8 then raise exception 'bad_input'; end if;
  if p_bot_skill not in ('Rookie', 'Easy', 'Normal', 'Hard', 'Expert') then raise exception 'bad_input'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update rooms set team_size = p_team_size, bot_skill = p_bot_skill where id = r.id;
end $$;
revoke execute on function public.ff_set_room_options(text, int, text) from public, anon;
grant execute on function public.ff_set_room_options(text, int, text) to authenticated;

-- Bots fill empty slots, so one person can start a match on their own.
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
  if (select count(*) from room_players where room_id = r.id) < 1 then raise exception 'not_enough_players'; end if;
  if exists (select 1 from room_players where room_id = r.id and user_id <> r.host_id and not ready) then
    raise exception 'players_not_ready';
  end if;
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
revoke execute on function public.ff_start_match(text) from public, anon;
grant execute on function public.ff_start_match(text) to authenticated;

-- Room JSON carries the new options.
create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'map', r.map, 'match_map', r.match_map,
    'team_size', r.team_size, 'bot_skill', r.bot_skill,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'skin', p.skin, 'effect', p.effect,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;
