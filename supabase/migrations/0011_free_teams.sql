-- FLAGFALL 0011: players pick their own team in the lobby.
-- Bots fill empty slots (0007), so people no longer need to be split evenly: anyone can join either team
-- while it has room (8 per team), and starting a match no longer reshuffles people.

create or replace function public.ff_set_loadout(
  p_code text, p_team text, p_class text, p_skin text default null, p_effect text default null, p_weapon text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid  uuid := auth.uid();
  r      rooms;
  v_cur  text;
  v_cnt_target int;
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
    if v_cnt_target >= 8 then raise exception 'team_full'; end if;
  end if;
  update room_players
     set team = p_team,
         class = p_class,
         skin = coalesce(p_skin, skin),
         effect = coalesce(p_effect, effect),
         weapon = coalesce(p_weapon, weapon)
   where room_id = r.id and user_id = v_uid;
end $$;

-- Start as the teams stand (bots even them out).
create or replace function public.ff_start_match(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rooms;
begin
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  if (select count(*) from room_players where room_id = r.id) < 1 then raise exception 'not_enough_players'; end if;
  if exists (select 1 from room_players where room_id = r.id and user_id <> r.host_id and not ready) then
    raise exception 'players_not_ready';
  end if;
  update rooms set status = 'starting', match_seq = match_seq + 1, server_id = null,
                   server_heartbeat = null, last_result = null
   where id = r.id;
end $$;
revoke execute on function public.ff_start_match(text) from public, anon;
grant execute on function public.ff_start_match(text) to authenticated;
