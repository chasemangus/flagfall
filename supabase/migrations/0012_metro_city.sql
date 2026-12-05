-- FLAGFALL 0012: adds the Metro City map (metro) to online rooms.

alter table public.rooms drop constraint if exists rooms_map_check;
alter table public.rooms add constraint rooms_map_check
  check (map in ('neon', 'glacier', 'desert', 'volcano', 'jungle', 'sky', 'metro', 'random'));
alter table public.rooms drop constraint if exists rooms_match_map_check;
alter table public.rooms add constraint rooms_match_map_check
  check (match_map is null or match_map in ('neon', 'glacier', 'desert', 'volcano', 'jungle', 'sky', 'metro'));

create or replace function public.ff_resolve_map() returns trigger
language plpgsql as $$
begin
  if new.status = 'starting' and old.status is distinct from 'starting' then
    new.match_map := case
      when new.map = 'random'
        then (array['neon', 'glacier', 'desert', 'volcano', 'jungle', 'sky', 'metro'])[1 + floor(random() * 7)::int]
      else new.map
    end;
  end if;
  return new;
end $$;

create or replace function public.ff_set_map(p_code text, p_map text) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  if p_map not in ('neon', 'glacier', 'desert', 'volcano', 'jungle', 'sky', 'metro', 'random') then raise exception 'bad_input'; end if;
  select * into r from rooms where code = upper(p_code) for update;
  if not found then raise exception 'room_not_found'; end if;
  if r.host_id <> auth.uid() then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'bad_state'; end if;
  update rooms set map = p_map where id = r.id;
end $$;

-- keep the hardened search path (0006)
alter function public.ff_resolve_map() set search_path = public;
