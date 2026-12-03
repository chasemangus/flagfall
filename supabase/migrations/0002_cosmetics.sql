-- =====================================================================
-- FLAGFALL 0002 – cosmetic loadouts (skins + trail effects) for online rooms
-- Run after 0001. Purely cosmetic: no gameplay effect.
-- =====================================================================

alter table public.room_players
  add column if not exists skin text not null default 'standard',
  add column if not exists effect text not null default 'none';

do $$
begin
  alter table public.room_players
    add constraint room_players_skin_check
    check (skin in ('standard', 'neon', 'chrome', 'void', 'prism', 'gold', 'phantom'));
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.room_players
    add constraint room_players_effect_check
    check (effect in ('none', 'sparks', 'comet', 'prism', 'embers', 'stardust'));
exception when duplicate_object then null;
end $$;

-- Room JSON now includes each player's cosmetics.
create or replace function public.ff_room_json(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'host_id', r.host_id, 'status', r.status,
    'match_seq', r.match_seq, 'status_changed_at', r.status_changed_at,
    'last_result', r.last_result,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'name', p.name, 'team', p.team, 'class', p.class,
        'skin', p.skin, 'effect', p.effect,
        'ready', p.ready, 'joined_at', p.joined_at) order by p.joined_at)
      from room_players p where p.room_id = r.id), '[]'::jsonb))
  from rooms r where r.id = p_room;
$$;
revoke execute on function public.ff_room_json(uuid) from public, anon, authenticated;

-- Replace the 3-argument loadout RPC with one that also accepts cosmetics
-- (older clients that send only team + class still work via the defaults).
drop function if exists public.ff_set_loadout(text, text, text);

create or replace function public.ff_set_loadout(
  p_code text, p_team text, p_class text, p_skin text default null, p_effect text default null
) returns void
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
  if p_skin is not null and p_skin not in ('standard', 'neon', 'chrome', 'void', 'prism', 'gold', 'phantom') then
    raise exception 'bad_input';
  end if;
  if p_effect is not null and p_effect not in ('none', 'sparks', 'comet', 'prism', 'embers', 'stardust') then
    raise exception 'bad_input';
  end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.status not in ('lobby', 'finished') then raise exception 'bad_state'; end if;
  select team into v_cur from room_players where room_id = r.id and user_id = v_uid;
  if not found then raise exception 'not_member'; end if;
  if v_cur <> p_team then
    if r.status <> 'lobby' then raise exception 'bad_state'; end if;
    select count(*) into v_cnt_target from room_players where room_id = r.id and team = p_team;
    select count(*) into v_cnt_cur    from room_players where room_id = r.id and team = v_cur;
    if abs((v_cnt_target + 1) - (v_cnt_cur - 1)) > 1 then raise exception 'unbalanced'; end if;
  end if;
  update room_players
     set team = p_team,
         class = p_class,
         skin = coalesce(p_skin, skin),
         effect = coalesce(p_effect, effect)
   where room_id = r.id and user_id = v_uid;
end $$;
