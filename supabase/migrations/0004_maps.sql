-- FLAGFALL 0004: map choice for online rooms.
--   rooms.map        the host's pick in the lobby ('random' allowed)
--   rooms.match_map  the map actually played; resolved when a match starts, so every
--                    client and the game server agree before anything is rendered.

alter table public.rooms
  add column if not exists map text not null default 'neon',
  add column if not exists match_map text;

alter table public.rooms drop constraint if exists rooms_map_check;
alter table public.rooms add constraint rooms_map_check
  check (map in ('neon', 'glacier', 'desert', 'volcano', 'jungle', 'random'));
alter table public.rooms drop constraint if exists rooms_match_map_check;
alter table public.rooms add constraint rooms_match_map_check
  check (match_map is null or match_map in ('neon', 'glacier', 'desert', 'volcano', 'jungle'));

-- Resolve the map whenever a room moves into 'starting'.
create or replace function public.ff_resolve_map() returns trigger
language plpgsql as $$
begin
  if new.status = 'starting' and old.status is distinct from 'starting' then
    new.match_map := case
      when new.map = 'random'
        then (array['neon', 'glacier', 'desert', 'volcano', 'jungle'])[1 + floor(random() * 5)::int]
      else new.map
    end;
  end if;
  return new;
end $$;

drop trigger if exists ff_rooms_resolve_map on public.rooms;
create trigger ff_rooms_resolve_map before update on public.rooms
  for each row execute function public.ff_resolve_map();

-- Host picks the map while in the lobby.
create or replace function public.ff_set_map(p_code text, p_map text) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if p_map not in ('neon', 'glacier', 'desert', 'volcano', 'jungle', 'random') then raise exception 'bad_input'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update rooms set map = p_map where id = r.id;
end $$;
grant execute on function public.ff_set_map(text, text) to authenticated;

-- Room JSON now carries the map fields.
create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'map', r.map, 'match_map', r.match_map,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'skin', p.skin, 'effect', p.effect,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;
