-- Apply after supabase-friends.sql. Existing friend requests and invites are retained.
begin;

create or replace function public.list_game_players(p_after text default null)
returns table(username text, relationship text)
language sql stable security definer set search_path = ''
as $$
  select p.username,
    case when f.accepted then 'friend'
         when f.requester = auth.uid() then 'sent'
         when f.recipient = auth.uid() then 'received'
         else 'none' end
  from public.player_profiles p
  left join public.player_friendships f on
    (f.requester = auth.uid() and f.recipient = p.user_id)
    or (f.recipient = auth.uid() and f.requester = p.user_id)
  where auth.uid() is not null
    and p.user_id <> auth.uid() and p.username is not null
    and (p_after is null or (
      p_after ~ '^[A-Za-z0-9_]{3,16}$' and lower(p.username) > lower(p_after)
    ))
  order by lower(p.username)
  limit 16
$$;

revoke all on function public.list_game_players(text) from public, anon, authenticated;
grant execute on function public.list_game_players(text) to authenticated;
commit;
