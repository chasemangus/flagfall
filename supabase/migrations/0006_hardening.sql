-- FLAGFALL 0006: security hardening (from the Supabase security advisor).
-- Every room RPC already rejects callers without a user; players sign in anonymously, which
-- uses the `authenticated` role, so the `anon` role never needs to call them.

revoke execute on function public.ff_create_room(text) from public, anon;
revoke execute on function public.ff_join_room(text, text) from public, anon;
revoke execute on function public.ff_get_room(text) from public, anon;
revoke execute on function public.ff_set_loadout(text, text, text, text, text) from public, anon;
revoke execute on function public.ff_set_ready(text, boolean) from public, anon;
revoke execute on function public.ff_start_match(text) from public, anon;
revoke execute on function public.ff_cancel_start(text) from public, anon;
revoke execute on function public.ff_return_to_lobby(text) from public, anon;
revoke execute on function public.ff_leave_room(text) from public, anon;
revoke execute on function public.ff_kick_player(text, uuid) from public, anon;
revoke execute on function public.ff_set_map(text, text) from public, anon;
revoke execute on function public.ff_is_member(uuid) from public, anon;

grant execute on function public.ff_create_room(text) to authenticated;
grant execute on function public.ff_join_room(text, text) to authenticated;
grant execute on function public.ff_get_room(text) to authenticated;
grant execute on function public.ff_set_loadout(text, text, text, text, text) to authenticated;
grant execute on function public.ff_set_ready(text, boolean) to authenticated;
grant execute on function public.ff_start_match(text) to authenticated;
grant execute on function public.ff_cancel_start(text) to authenticated;
grant execute on function public.ff_return_to_lobby(text) to authenticated;
grant execute on function public.ff_leave_room(text) to authenticated;
grant execute on function public.ff_kick_player(text, uuid) to authenticated;
grant execute on function public.ff_set_map(text, text) to authenticated;
grant execute on function public.ff_is_member(uuid) to authenticated; -- used by the RLS policies

-- Pin the search path of the remaining helpers.
alter function public.ff_touch_status() set search_path = public;
alter function public.ff_clean_name(text) set search_path = public;
alter function public.ff_resolve_map() set search_path = public;
