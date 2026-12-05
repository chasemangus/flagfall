-- FLAGFALL 0013: match rules for online rooms (captures to win, match length, bot style, flag
-- spawns, King of the Hill points) — the same rules as Play vs Bots, set by the host.

alter table public.rooms add column if not exists rules jsonb not null default '{}'::jsonb;

create or replace function public.ff_set_room_rules(p_code text, p_rules jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rooms;
  w int := (p_rules->>'winScore')::int;
  t int := (p_rules->>'matchTime')::int;
  h int := (p_rules->>'hillTarget')::int;
  s text := p_rules->>'botStyle';
  c text := p_rules->>'coreSpawn';
begin
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' then raise exception 'bad_input'; end if;
  if w is not null and w not between 1 and 10 then raise exception 'bad_input'; end if;
  if t is not null and t not between 120 and 900 then raise exception 'bad_input'; end if;
  if h is not null and h not between 25 and 500 then raise exception 'bad_input'; end if;
  if s is not null and s not in ('defensive', 'balanced', 'aggressive') then raise exception 'bad_input'; end if;
  if c is not null and c not in ('roam', 'base') then raise exception 'bad_input'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update rooms set rules = jsonb_strip_nulls(jsonb_build_object(
    'winScore', w, 'matchTime', t, 'hillTarget', h, 'botStyle', s, 'coreSpawn', c)) where id = r.id;
end $$;
revoke execute on function public.ff_set_room_rules(text, jsonb) from public, anon;
grant execute on function public.ff_set_room_rules(text, jsonb) to authenticated;

-- Room snapshot carries the rules.
create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'map', r.map, 'match_map', r.match_map,
    'team_size', r.team_size, 'bot_skill', r.bot_skill, 'mode', r.mode, 'rules', r.rules,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'skin', p.skin, 'effect', p.effect, 'weapon', p.weapon,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;
