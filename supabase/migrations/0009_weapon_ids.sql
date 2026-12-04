-- FLAGFALL 0009 – any well-formed blaster id is accepted, so new guns need no migration.
-- (The game server maps ids it doesn't know to the default Pulse Blaster.)

alter table public.room_players drop constraint if exists room_players_weapon_check;
alter table public.room_players
  add constraint room_players_weapon_check check (weapon ~ '^[a-z]{2,16}$');

create or replace function public.ff_set_loadout(
  p_code text, p_team text, p_class text, p_skin text default null, p_effect text default null, p_weapon text default null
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
  if p_weapon is not null and p_weapon !~ '^[a-z]{2,16}$' then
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
         effect = coalesce(p_effect, effect),
         weapon = coalesce(p_weapon, weapon)
   where room_id = r.id and user_id = v_uid;
end $$;

