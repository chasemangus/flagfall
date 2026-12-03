-- FLAGFALL: raise the room cap from 8 to 16 players (8v8).
-- Re-creates ff_join_room with the new cap; everything else is unchanged.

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
  if v_red + v_blue >= 16 then raise exception 'room_full'; end if; -- up to 8v8

  -- Automatic team balancing
  v_team := case when v_red < v_blue then 'red'
                 when v_blue < v_red then 'blue'
                 when random() < 0.5 then 'red' else 'blue' end;
  insert into room_players (room_id, user_id, name, team, class)
  values (r.id, v_uid, v_name, v_team,
          (array['scout', 'engineer', 'guardian', 'shadow'])[1 + floor(random() * 4)::int]);
  return ff_room_json(r.id);
end $$;
