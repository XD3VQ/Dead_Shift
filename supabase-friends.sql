-- Apply after supabase-account-setup.sql.
begin;

create table if not exists public.player_friendships (
  requester uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (requester, recipient),
  check (requester <> recipient)
);
create unique index if not exists player_friendships_pair_uidx
  on public.player_friendships (least(requester, recipient), greatest(requester, recipient));
create index if not exists player_friendships_recipient_idx
  on public.player_friendships (recipient, requester);

create table if not exists public.player_room_invites (
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  room_code text not null check (room_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  sent_at timestamptz not null default now(),
  dismissed boolean not null default false,
  primary key (sender, recipient)
);
create index if not exists player_room_invites_recipient_idx
  on public.player_room_invites (recipient, sent_at desc);

alter table public.player_friendships enable row level security;
alter table public.player_room_invites enable row level security;
revoke all on public.player_friendships, public.player_room_invites from public, anon, authenticated;

create or replace function public.find_game_players(p_prefix text)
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
  where auth.uid() is not null and p.user_id <> auth.uid()
    and p_prefix ~ '^[A-Za-z0-9_]{2,16}$'
    and starts_with(lower(p.username), lower(p_prefix))
  order by lower(p.username)
  limit 15
$$;

create or replace function public.get_my_friends()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('username', p.username, 'relationship',
        case when f.accepted then 'friend'
             when f.requester = auth.uid() then 'sent' else 'received' end)
        order by lower(p.username))
      from public.player_friendships f
      join public.player_profiles p on p.user_id =
        case when f.requester = auth.uid() then f.recipient else f.requester end
      where auth.uid() in (f.requester, f.recipient)
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('username', p.username, 'code', i.room_code) order by i.sent_at desc)
      from public.player_room_invites i
      join public.player_profiles p on p.user_id = i.sender
      where i.recipient = auth.uid() and not i.dismissed
        and i.sent_at > now() - interval '10 minutes'
    ), '[]'::jsonb)
  )
$$;

create or replace function public.manage_game_friend(p_username text, p_action text, p_code text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_friend public.player_friendships%rowtype;
  v_code text := upper(btrim(p_code));
begin
  if v_me is null or not exists (
    select 1 from public.player_profiles where user_id = v_me and username is not null
  ) then return 'username_required'; end if;
  if p_action is null or p_action not in ('request','accept','remove','invite','dismiss')
     or p_username is null or p_username !~ '^[A-Za-z0-9_]{3,16}$' then
    return 'invalid';
  end if;
  select user_id into v_other from public.player_profiles where lower(username) = lower(p_username);
  if v_other is null or v_other = v_me then return 'player_unavailable'; end if;

  -- Serialize per-player updates in the same order on both sides.
  perform 1 from public.player_profiles where user_id in (v_me, v_other) order by user_id for update;
  select * into v_friend from public.player_friendships
    where (requester = v_me and recipient = v_other) or (requester = v_other and recipient = v_me);

  case p_action
    when 'request' then
      if v_friend.requester is not null then return 'already_requested'; end if;
      if (select count(*) from public.player_friendships where v_me in (requester, recipient)) >= 50
         or (select count(*) from public.player_friendships where v_other in (requester, recipient)) >= 50 then
        return 'friend_limit';
      end if;
      insert into public.player_friendships (requester, recipient) values (v_me, v_other);
    when 'accept' then
      update public.player_friendships set accepted = true
        where requester = v_other and recipient = v_me and not accepted;
      if not found then return 'request_unavailable'; end if;
    when 'remove' then
      delete from public.player_friendships
        where (requester = v_me and recipient = v_other) or (requester = v_other and recipient = v_me);
      delete from public.player_room_invites
        where (sender = v_me and recipient = v_other) or (sender = v_other and recipient = v_me);
    when 'invite' then
      if v_friend.accepted is distinct from true then return 'friends_only'; end if;
      if v_code is null or v_code !~ '^[A-HJ-NP-Z2-9]{6}$' then return 'invalid'; end if;
      insert into public.player_room_invites as i (sender, recipient, room_code)
        values (v_me, v_other, v_code)
      on conflict (sender, recipient) do update
        set room_code = excluded.room_code, sent_at = now(), dismissed = false
        where i.sent_at <= now() - interval '30 seconds';
      if not found then return 'invite_cooldown'; end if;
    when 'dismiss' then
      update public.player_room_invites set dismissed = true
        where recipient = v_me and sender = v_other and room_code = v_code;
  end case;
  return 'ok';
end;
$$;

revoke all on function public.find_game_players(text), public.get_my_friends(),
  public.manage_game_friend(text,text,text) from public, anon, authenticated;
grant execute on function public.find_game_players(text), public.get_my_friends(),
  public.manage_game_friend(text,text,text) to authenticated;
commit;
