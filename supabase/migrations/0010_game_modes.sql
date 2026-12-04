-- FLAGFALL 0010: online rooms pick a game mode.
--   rooms.mode  'ctf' (Capture the Flag), 'koth' (King of the Hill) or 'zombies' (Zombie Survival, co-op)

alter table public.rooms
  add column if not exists mode text not null default 'ctf';

alter table public.rooms drop constraint if exists rooms_mode_check;
alter table public.rooms add constraint rooms_mode_check check (mode in ('ctf', 'koth', 'zombies'));

-- Host options gain an optional mode (older clients that omit it keep the current one).
drop function if exists public.ff_set_room_options(text, int, text);

create or replace function public.ff_set_room_options(
  p_code text, p_team_size int, p_bot_skill text, p_mode text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if p_team_size is null or p_team_size not between 1 and 8 then raise exception 'bad_input'; end if;
  if p_bot_skill not in ('Rookie', 'Easy', 'Normal', 'Hard', 'Expert') then raise exception 'bad_input'; end if;
  if p_mode is not null and p_mode not in ('ctf', 'koth', 'zombies') then raise exception 'bad_input'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update rooms set team_size = p_team_size, bot_skill = p_bot_skill, mode = coalesce(p_mode, mode) where id = r.id;
end $$;
revoke execute on function public.ff_set_room_options(text, int, text, text) from public, anon;
grant execute on function public.ff_set_room_options(text, int, text, text) to authenticated;

-- Room snapshot carries the mode.
create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'map', r.map, 'match_map', r.match_map,
    'team_size', r.team_size, 'bot_skill', r.bot_skill, 'mode', r.mode,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'skin', p.skin, 'effect', p.effect, 'weapon', p.weapon,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;
