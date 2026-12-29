-- Run supabase-setup.sql first, then this additive account/cloud-progression
-- migration. It retains existing leaderboard records while adding account data.

begin;

create table if not exists public.leaderboard_scores (
  id uuid primary key default gen_random_uuid(),
  player_name text not null
    check (char_length(btrim(player_name)) between 1 and 16),
  score integer not null check (score between 0 and 2147483647),
  mode text not null
    check (mode in ('Regular', 'Holdout', 'Mayhem', 'Endless')),
  difficulty text not null
    check (difficulty in ('Easy', 'Normal', 'Nightmare')),
  kills integer not null check (kills between 0 and 2147483647),
  created_at timestamptz not null default now()
);

create index if not exists leaderboard_scores_ranking_idx
  on public.leaderboard_scores (score desc, created_at asc);

alter table public.leaderboard_scores
  add column if not exists user_id uuid
  references auth.users(id) on delete set null;

create index if not exists leaderboard_scores_user_id_idx
  on public.leaderboard_scores (user_id)
  where user_id is not null;

create index if not exists leaderboard_scores_guest_name_created_idx
  on public.leaderboard_scores (pg_catalog.lower(pg_catalog.btrim(player_name)), created_at desc)
  where user_id is null;

create index if not exists leaderboard_scores_created_at_idx
  on public.leaderboard_scores (created_at desc);

update public.leaderboard_scores
set player_name = 'Guest'
where pg_catalog.btrim(player_name) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';

create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text,
  public_cosmetic text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint player_profiles_username_format_ck
    check (username is null or (
      username ~ '^[A-Za-z0-9_]{3,16}$'
      and pg_catalog.lower(username) <> 'guest'
    ))
);

update public.player_profiles
set username = null
where pg_catalog.lower(username) = 'guest';

alter table public.player_profiles
  drop constraint if exists player_profiles_username_format_ck;
alter table public.player_profiles
  add constraint player_profiles_username_format_ck
  check (username is null or (
    username ~ '^[A-Za-z0-9_]{3,16}$'
    and pg_catalog.lower(username) <> 'guest'
  ));

create unique index if not exists player_profiles_username_lower_uidx
  on public.player_profiles (lower(username))
  where username is not null;

create table if not exists public.player_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  reward_sequence bigint not null default 0 check (reward_sequence >= 0),
  last_reward_event_id uuid,
  reward_window_started_at timestamptz not null default now(),
  reward_window_events integer not null default 0 check (reward_window_events >= 0),
  reward_window_coins bigint not null default 0 check (reward_window_coins >= 0),
  reward_window_xp bigint not null default 0 check (reward_window_xp >= 0),
  reward_window_weapon_xp bigint[] not null default array[0, 0, 0, 0]::bigint[],
  progress jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.player_progress
  add column if not exists reward_sequence bigint not null default 0,
  add column if not exists last_reward_event_id uuid,
  add column if not exists reward_window_started_at timestamptz not null default now(),
  add column if not exists reward_window_events integer not null default 0,
  add column if not exists reward_window_coins bigint not null default 0,
  add column if not exists reward_window_xp bigint not null default 0,
  add column if not exists reward_window_weapon_xp bigint[] not null
    default array[0, 0, 0, 0]::bigint[];

create table if not exists public.guest_progress_migrations (
  guest_id uuid primary key,
  user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.guest_progress_migrations
  alter column user_id drop not null;
alter table public.guest_progress_migrations
  drop constraint if exists guest_progress_migrations_user_id_fkey;
alter table public.guest_progress_migrations
  add constraint guest_progress_migrations_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

create table if not exists public.player_rpc_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in (
    'username', 'progress_save', 'reward', 'guest_migration',
    'purchase', 'leaderboard'
  )),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, action)
);

do $$
begin
  if to_regclass('public.progress_reward_events') is not null then
    update public.player_progress p
    set reward_sequence = greatest(p.reward_sequence, e_stats.event_count),
        last_reward_event_id = case
          when e_stats.event_count > p.reward_sequence then e_stats.last_event_id
          else p.last_reward_event_id
        end
    from (
      select e.user_id, pg_catalog.count(*) as event_count,
             (pg_catalog.array_agg(e.event_id order by e.created_at desc, e.event_id desc))[1]
               as last_event_id
      from public.progress_reward_events e
      group by e.user_id
    ) e_stats
    where e_stats.user_id = p.user_id;
  end if;
end;
$$;

drop table if exists public.progress_reward_events;

create table if not exists public.cosmetic_catalog (
  id text primary key,
  price integer not null check (price >= 0),
  purchasable boolean not null default true
);

insert into public.cosmetic_catalog (id, price, purchasable) values
  ('survivor', 0, false),
  ('arctic', 600, true),
  ('hazmat', 900, true),
  ('crimson', 750, true),
  ('desert', 850, true),
  ('nightwatch', 1200, true),
  ('solar-flare', 1600, true),
  ('spectral', 2200, true),
  ('foundry', 1450, true),
  ('marsh-scout', 1050, true),
  ('cap', 120, true),
  ('helmet', 180, true),
  ('chrome', 220, true),
  ('ember', 280, true),
  ('cyan-trail', 200, true),
  ('ember-trail', 200, true),
  ('neon-burst', 260, true),
  ('frost-burst', 280, true),
  ('aqua-aura', 300, true),
  ('ember-aura', 300, true)
on conflict (id) do update
set price = excluded.price, purchasable = excluded.purchasable;

alter table public.player_profiles enable row level security;
alter table public.player_progress enable row level security;
alter table public.guest_progress_migrations enable row level security;
alter table public.player_rpc_limits enable row level security;
alter table public.cosmetic_catalog enable row level security;
alter table public.leaderboard_scores enable row level security;

drop policy if exists "Players can read their own profile"
  on public.player_profiles;
create policy "Players can read their own profile"
  on public.player_profiles for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Players can read their own progression"
  on public.player_progress;
create policy "Players can read their own progression"
  on public.player_progress for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Anyone can view leaderboard scores"
  on public.leaderboard_scores;
drop policy if exists "Anyone can submit leaderboard scores"
  on public.leaderboard_scores;
drop policy if exists "Guests can submit unclaimed usernames"
  on public.leaderboard_scores;
drop policy if exists "Public can read leaderboard scores"
  on public.leaderboard_scores;
create policy "Guests can submit unclaimed usernames"
  on public.leaderboard_scores for insert to anon
  with check (user_id is null);
create policy "Public can read leaderboard scores"
  on public.leaderboard_scores for select to anon, authenticated
  using (true);

revoke all on public.player_profiles from anon, authenticated;
grant select (user_id, username) on public.player_profiles to authenticated;
revoke all on public.player_progress from anon, authenticated;
grant select on public.player_progress to authenticated;
revoke all on public.guest_progress_migrations from anon, authenticated;
revoke all on public.player_rpc_limits from anon, authenticated;
revoke all on public.cosmetic_catalog from anon, authenticated;
revoke all on public.leaderboard_scores from anon, authenticated;
grant select (player_name, score, mode, difficulty, kills, created_at)
  on public.leaderboard_scores to anon, authenticated;
grant insert (player_name, score, mode, difficulty, kills)
  on public.leaderboard_scores to anon;
grant usage on schema public to anon, authenticated;

create or replace function public.valid_player_progress(p jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_text text;
  v_key text;
  v_category text;
  v_item text;
  v_count integer;
  v_i integer;
  v_player_level integer;
  v_weapon_level integer;
  v_required_weapon_level integer;
  v_required_player_level integer;
begin
  if p is null or pg_catalog.jsonb_typeof(p) <> 'object'
     or pg_catalog.pg_column_size(p) > 196608 then
    return false;
  end if;

  for v_key in select pg_catalog.jsonb_object_keys(p) loop
    if v_key not in (
      'coins', 'xp', 'weaponXp', 'perks', 'loadout', 'ownedCosmetics',
      'equipped', 'claimedChallenges', 'achievements', 'stats',
      'bestScores', 'settings'
    ) then
      return false;
    end if;
  end loop;
  if exists (
    select 1
    from unnest(array[
      'kills', 'wardenKills', 'waves', 'runs', 'survivalSeconds',
      'raiderKills', 'rescues'
    ]) required(key)
    where not (p -> 'stats' ? required.key)
  ) then
    return false;
  end if;

  foreach v_key in array array['coins', 'xp'] loop
    v_text := p ->> v_key;
    if pg_catalog.jsonb_typeof(p -> v_key) is distinct from 'number'
       or v_text is null or v_text !~ '^[0-9]{1,10}$'
       or v_text::numeric > 1000000000 then
      return false;
    end if;
  end loop;

  if pg_catalog.jsonb_typeof(p -> 'weaponXp') is distinct from 'array' then
    return false;
  end if;
  if pg_catalog.jsonb_array_length(p -> 'weaponXp') <> 4 then
    return false;
  end if;
  for v in select value from pg_catalog.jsonb_array_elements(p -> 'weaponXp') loop
    v_text := v #>> '{}';
    if pg_catalog.jsonb_typeof(v) <> 'number'
       or v_text !~ '^[0-9]{1,10}$' or v_text::numeric > 1000000000 then
      return false;
    end if;
  end loop;

  if pg_catalog.jsonb_typeof(p -> 'perks') is distinct from 'array'
     or pg_catalog.jsonb_typeof(p -> 'ownedCosmetics') is distinct from 'array'
     or pg_catalog.jsonb_typeof(p -> 'equipped') is distinct from 'object'
     or pg_catalog.jsonb_typeof(p -> 'loadout') is distinct from 'object'
     or pg_catalog.jsonb_typeof(p -> 'claimedChallenges') is distinct from 'array'
     or pg_catalog.jsonb_typeof(p -> 'achievements') is distinct from 'array'
     or pg_catalog.jsonb_typeof(p -> 'stats') is distinct from 'object'
     or pg_catalog.jsonb_typeof(p -> 'bestScores') is distinct from 'object'
     or pg_catalog.jsonb_typeof(p -> 'settings') is distinct from 'object' then
    return false;
  end if;
  if pg_catalog.jsonb_array_length(p -> 'perks') <> 4
     or pg_catalog.jsonb_array_length(p -> 'ownedCosmetics') > 64 then
    return false;
  end if;
  select pg_catalog.count(distinct value) into v_count
    from pg_catalog.jsonb_array_elements_text(p -> 'ownedCosmetics');
  if v_count <> pg_catalog.jsonb_array_length(p -> 'ownedCosmetics') then
    return false;
  end if;

  v_text := p #>> '{loadout,gun}';
  if v_text is null or v_text !~ '^[0-3]$'
     or pg_catalog.jsonb_typeof(p #> '{loadout,throwables}') is distinct from 'array' then
    return false;
  end if;
  if pg_catalog.jsonb_array_length(p #> '{loadout,throwables}') <> 4 then
    return false;
  end if;
  select pg_catalog.count(distinct value) into v_count
    from pg_catalog.jsonb_array_elements_text(p #> '{loadout,throwables}');
  if v_count <> 4 then
    return false;
  end if;

  v_player_level := 1 + pg_catalog.floor((p ->> 'xp')::numeric / 400);
  for v_i in 0..3 loop
    v := p #> array['perks', pg_catalog.to_char(v_i, 'FM9')];
    if pg_catalog.jsonb_typeof(v) <> 'array'
       or pg_catalog.jsonb_array_length(v) > 3 then
      return false;
    end if;
    select pg_catalog.count(distinct value) into v_count
      from pg_catalog.jsonb_array_elements_text(v);
    if v_count <> pg_catalog.jsonb_array_length(v) then
      return false;
    end if;
    v_weapon_level := least(
      20,
      1 + pg_catalog.floor(
        (p #>> array['weaponXp', pg_catalog.to_char(v_i, 'FM9')])::numeric / 100
      )
    );
    for v_text in select jsonb_array_elements_text(v) loop
      if v_text is null or v_text not in (
        'burst', 'automatic', 'magazine', 'reserve', 'reload', 'fireRate',
        'accuracy', 'penetration', 'critical', 'recoil', 'switch'
      ) then
        return false;
      end if;
      v_required_weapon_level := case v_text
        when 'burst' then 5 when 'automatic' then 10 when 'magazine' then 3
        when 'reserve' then 4 when 'reload' then 6 when 'fireRate' then 7
        when 'accuracy' then 8 when 'penetration' then 11 when 'critical' then 13
        when 'recoil' then 15 when 'switch' then 18 else 99 end;
      v_required_player_level := case v_text
        when 'burst' then 2 when 'automatic' then 3 when 'magazine' then 2
        when 'reserve' then 2 when 'reload' then 3 when 'fireRate' then 4
        when 'accuracy' then 4 when 'penetration' then 5 when 'critical' then 6
        when 'recoil' then 7 when 'switch' then 8 else 99 end;
      if v_weapon_level < v_required_weapon_level
         or v_player_level < v_required_player_level
         or (v_text = 'burst' and v_i <> 0) then
        return false;
      end if;
    end loop;
  end loop;

  for v_text in select jsonb_array_elements_text(p -> 'ownedCosmetics') loop
    if not exists (select 1 from public.cosmetic_catalog c where c.id = v_text) then
      return false;
    end if;
  end loop;

  for v_text in select jsonb_array_elements_text(p #> '{loadout,throwables}') loop
    if v_text not in (
      'frag', 'freeze', 'blackhole', 'sticky', 'emp', 'molotov', 'decoy', 'cluster'
    ) then
      return false;
    end if;
  end loop;

  for v_category, v_item in
    select key, value from pg_catalog.jsonb_each_text(p -> 'equipped')
  loop
    if v_item is null or v_category not in (
      'Skin', 'Outfit', 'Hat', 'Helmet', 'Weapon Skin', 'Bullet Trail',
      'Kill Effect', 'Player Aura'
    ) then
      return false;
    end if;
    if v_item <> '' and (
      not exists (select 1 from public.cosmetic_catalog c where c.id = v_item)
      or not (p -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(v_item))
    ) then
      return false;
    end if;
  end loop;

  for v_text in select jsonb_array_elements_text(p -> 'claimedChallenges') loop
    if v_text is null or v_text not in ('infected25', 'warden', 'survive') then
      return false;
    end if;
  end loop;
  for v_text in select jsonb_array_elements_text(p -> 'achievements') loop
    if v_text is null or v_text not in ('first_blood', 'warden_slayer', 'wave_10', 'survivor') then
      return false;
    end if;
  end loop;

  select count(*) into v_count from pg_catalog.jsonb_object_keys(p -> 'bestScores');
  if v_count > 12 then
    return false;
  end if;
  for v_key, v_text in select key, value from pg_catalog.jsonb_each_text(p -> 'bestScores') loop
    if v_text is null or v_key not in (
      '0-0', '0-1', '0-2', '1-0', '1-1', '1-2',
      '2-0', '2-1', '2-2', '3-0', '3-1', '3-2'
    ) or v_text !~ '^[0-9]{1,10}$' or v_text::numeric > 2147483647 then
      return false;
    end if;
  end loop;
  for v_key, v_text in select key, value from pg_catalog.jsonb_each_text(p -> 'stats') loop
    if v_text is null or v_key not in (
      'kills', 'wardenKills', 'waves', 'runs', 'survivalSeconds', 'raiderKills', 'rescues'
    ) or v_text !~ '^[0-9]{1,10}$' or v_text::numeric > 1000000000 then
      return false;
    end if;
  end loop;
  if pg_catalog.jsonb_typeof(p #> '{settings,sound}') is distinct from 'boolean'
     or pg_catalog.jsonb_typeof(p #> '{settings,aimAssist}') is distinct from 'boolean' then
    return false;
  end if;
  return true;
end;
$$;

create or replace function public.create_player_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.player_profiles (user_id, username)
  values (new.id, null)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_player_profile_after_signup on auth.users;
create trigger create_player_profile_after_signup
  after insert on auth.users
  for each row execute function public.create_player_profile();

create or replace function public.allow_player_rpc(
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null or p_limit < 1 or p_window_seconds < 1 then
    return false;
  end if;
  insert into public.player_rpc_limits (
    user_id, action, window_started_at, request_count
  ) values (v_uid, p_action, pg_catalog.now(), 1)
  on conflict (user_id, action) do update
  set window_started_at = case
        when public.player_rpc_limits.window_started_at
          <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds)
        then pg_catalog.now()
        else public.player_rpc_limits.window_started_at
      end,
      request_count = case
        when public.player_rpc_limits.window_started_at
          <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds)
        then 1
        else least(
          public.player_rpc_limits.request_count + 1, p_limit + 1
        )
      end
  returning request_count into v_count;
  return v_count <= p_limit;
end;
$$;

create or replace function public.set_my_username(p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_username text := pg_catalog.btrim(p_username);
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.allow_player_rpc('username', 10, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if v_username is null or v_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'username_invalid' using errcode = '22023';
  end if;
  if pg_catalog.lower(v_username) = 'guest' then
    raise exception 'username_reserved' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(7263, 1);
  update public.leaderboard_scores
    set player_name = 'Guest'
    where user_id is null
      and pg_catalog.lower(pg_catalog.btrim(player_name))
        = pg_catalog.lower(v_username);
  insert into public.player_profiles (user_id, username)
  values (v_uid, v_username)
  on conflict (user_id) do update
    set username = excluded.username, updated_at = pg_catalog.now();
  update public.leaderboard_scores
    set player_name = v_username
    where user_id = v_uid and player_name is distinct from v_username;
  return v_username;
end;
$$;

create or replace function public.get_my_progress()
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'revision', revision,
    'progress', progress,
    'reward_sequence', reward_sequence
  )
  from public.player_progress
  where user_id = (select auth.uid());
$$;

-- Existing Auth users also need a profile when this migration is first applied.
insert into public.player_profiles (user_id)
select id from auth.users
on conflict (user_id) do nothing;

create or replace function public.initialize_my_progress()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  -- Serialize with the one-time guest import for this account.
  perform 1 from public.player_profiles where user_id = v_uid for update;
  if not found then
    return pg_catalog.jsonb_build_object('error', 'profile_not_initialized');
  end if;

  insert into public.player_progress (user_id, progress)
  values (v_uid, '{
    "coins": 0, "xp": 0, "weaponXp": [0,0,0,0], "perks": [[],[],[],[]],
    "loadout": {"gun": 0, "throwables": ["frag","freeze","blackhole","sticky"]},
    "ownedCosmetics": ["survivor"], "equipped": {"Skin": "survivor"},
    "claimedChallenges": [], "achievements": [],
    "stats": {"kills": 0, "wardenKills": 0, "waves": 0, "runs": 0,
              "survivalSeconds": 0, "raiderKills": 0, "rescues": 0},
    "bestScores": {}, "settings": {"sound": true, "aimAssist": true}
  }'::jsonb)
  on conflict (user_id) do nothing;
  return public.get_my_progress();
end;
$$;

create or replace function public.save_my_progress(
  p_progress jsonb,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current_revision bigint;
  v_current jsonb;
  v_revision bigint;
  v_progress jsonb;
  v_badge text;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.allow_player_rpc('progress_save', 60, 60) then
    return pg_catalog.jsonb_build_object(
      'error', 'rate_limited', 'retry_after', 60
    );
  end if;
  if p_expected_revision is null or p_expected_revision < 0
     or not public.valid_player_progress(p_progress) then
    return pg_catalog.jsonb_build_object('error', 'progress_invalid');
  end if;

  select revision, progress into v_current_revision, v_current
    from public.player_progress where user_id = v_uid for update;
  if found then
    if v_current_revision <> p_expected_revision then
      return pg_catalog.jsonb_build_object('error', '40001');
    end if;
    if p_progress -> 'ownedCosmetics' is distinct from v_current -> 'ownedCosmetics' then
      return pg_catalog.jsonb_build_object('error', '42501');
    end if;
    v_progress := pg_catalog.jsonb_set(p_progress, '{coins}', v_current -> 'coins');
    v_progress := pg_catalog.jsonb_set(v_progress, '{xp}', v_current -> 'xp');
    v_progress := pg_catalog.jsonb_set(v_progress, '{weaponXp}', v_current -> 'weaponXp');
    if not public.valid_player_progress(v_progress) then
      return pg_catalog.jsonb_build_object('error', 'progress_invalid');
    end if;
    update public.player_progress
      set progress = v_progress, revision = revision + 1,
          updated_at = pg_catalog.now()
      where user_id = v_uid returning revision into v_revision;
  else
    return pg_catalog.jsonb_build_object('error', 'progress_not_initialized');
  end if;

  v_badge := nullif(v_progress #>> '{equipped,Skin}', '');
  if v_badge is not null and not (
    v_progress -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(v_badge)
  ) then
    v_badge := null;
  end if;
  update public.player_profiles
    set public_cosmetic = v_badge, updated_at = pg_catalog.now()
    where user_id = v_uid;

  return pg_catalog.jsonb_build_object(
    'revision', v_revision,
    'progress', v_progress,
    'reward_sequence', (
      select reward_sequence from public.player_progress where user_id = v_uid
    )
  );
end;
$$;

drop function if exists public.award_game_progress(
  uuid, bigint, integer, integer, integer[], jsonb
);
drop function if exists public.award_game_progress(
  bigint, bigint, integer, integer, integer[], jsonb
);

create or replace function public.award_game_progress(
  p_event_seq bigint,
  p_event_id uuid,
  p_expected_revision bigint,
  p_coins integer,
  p_xp integer,
  p_weapon_xp integer[],
  p_profile jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_revision bigint;
  v_progress jsonb;
  v_current jsonb;
  v_weapon_xp jsonb;
  v_badge text;
  v_reward_sequence bigint;
  v_last_reward_event_id uuid;
  v_window_started_at timestamptz;
  v_window_events integer;
  v_window_coins bigint;
  v_window_xp bigint;
  v_window_weapon_xp bigint[];
  i integer;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_event_seq is null or p_event_seq < 1 or p_event_id is null then
    return pg_catalog.jsonb_build_object('error', 'progress_reward_invalid');
  end if;

  select revision, progress, reward_sequence, last_reward_event_id,
         reward_window_started_at, reward_window_events,
         reward_window_coins, reward_window_xp, reward_window_weapon_xp
    into v_revision, v_progress, v_reward_sequence, v_last_reward_event_id,
         v_window_started_at, v_window_events,
         v_window_coins, v_window_xp, v_window_weapon_xp
    from public.player_progress where user_id = v_uid for update;
  if not found then
    return pg_catalog.jsonb_build_object('error', 'progress_not_initialized');
  end if;

  if p_event_seq <= v_reward_sequence
     and p_event_seq = v_reward_sequence
     and p_event_id = v_last_reward_event_id then
    return pg_catalog.jsonb_build_object(
      'revision', v_revision,
      'progress', v_progress,
      'reward_sequence', v_reward_sequence,
      'duplicate', true
    );
  end if;
  if not public.allow_player_rpc('reward', 12, 60) then
    return pg_catalog.jsonb_build_object(
      'error', 'rate_limited', 'retry_after', 60
    );
  end if;
  if p_event_seq <= v_reward_sequence then
    return pg_catalog.jsonb_build_object('error', 'progress_sequence_conflict');
  end if;
  if p_event_seq <> v_reward_sequence + 1 then
    return pg_catalog.jsonb_build_object('error', 'progress_sequence_invalid');
  end if;

  if p_expected_revision is null
     or p_coins is null or p_coins < 0 or p_coins > 20000
     or p_xp is null or p_xp < 0 or p_xp > 20000
     or p_weapon_xp is null or pg_catalog.array_dims(p_weapon_xp) is distinct from '[1:4]'
     or exists (select 1 from pg_catalog.unnest(p_weapon_xp) n where n is null or n < 0 or n > 20000)
     or not public.valid_player_progress(p_profile) then
    return pg_catalog.jsonb_build_object('error', 'progress_reward_invalid');
  end if;

  if v_revision <> p_expected_revision then
    return pg_catalog.jsonb_build_object('error', '40001');
  end if;
  if p_profile -> 'ownedCosmetics' is distinct from v_progress -> 'ownedCosmetics' then
    return pg_catalog.jsonb_build_object('error', '42501');
  end if;

  if v_window_started_at <= pg_catalog.now() - interval '24 hours' then
    v_window_started_at := pg_catalog.now();
    v_window_events := 0;
    v_window_coins := 0;
    v_window_xp := 0;
    v_window_weapon_xp := array[0, 0, 0, 0]::bigint[];
  end if;
  if v_window_events >= 120
     or v_window_coins + p_coins > 50000
     or v_window_xp + p_xp > 50000 then
    return pg_catalog.jsonb_build_object(
      'error', 'reward_daily_cap', 'retry_after', 86400
    );
  end if;
  for i in 1..4 loop
    if v_window_weapon_xp[i] + p_weapon_xp[i] > 50000 then
      return pg_catalog.jsonb_build_object(
        'error', 'reward_daily_cap', 'retry_after', 86400
      );
    end if;
  end loop;

  v_current := v_progress;

  v_weapon_xp := v_current -> 'weaponXp';
  for i in 0..3 loop
    v_weapon_xp := pg_catalog.jsonb_set(
      v_weapon_xp, ARRAY[pg_catalog.to_char(i, 'FM9')],
      pg_catalog.to_jsonb(least(
        1000000000,
        (v_current #>> ARRAY['weaponXp', pg_catalog.to_char(i, 'FM9')])::bigint + p_weapon_xp[i + 1]
      ))
    );
  end loop;
  v_progress := pg_catalog.jsonb_set(
    p_profile, '{coins}',
    pg_catalog.to_jsonb(least(
      1000000000, (v_current ->> 'coins')::bigint + p_coins
    ))
  );
  v_progress := pg_catalog.jsonb_set(
    v_progress, '{xp}',
    pg_catalog.to_jsonb(least(
      1000000000, (v_current ->> 'xp')::bigint + p_xp
    ))
  );
  v_progress := pg_catalog.jsonb_set(v_progress, '{weaponXp}', v_weapon_xp);
  if not public.valid_player_progress(v_progress) then
    return pg_catalog.jsonb_build_object('error', 'progress_reward_invalid');
  end if;
  update public.player_progress
    set progress = v_progress,
        revision = revision + 1,
        reward_sequence = p_event_seq,
        last_reward_event_id = p_event_id,
        reward_window_started_at = v_window_started_at,
        reward_window_events = v_window_events + 1,
        reward_window_coins = v_window_coins + p_coins,
        reward_window_xp = v_window_xp + p_xp,
        reward_window_weapon_xp = array[
          v_window_weapon_xp[1] + p_weapon_xp[1],
          v_window_weapon_xp[2] + p_weapon_xp[2],
          v_window_weapon_xp[3] + p_weapon_xp[3],
          v_window_weapon_xp[4] + p_weapon_xp[4]
        ],
        updated_at = pg_catalog.now()
    where user_id = v_uid returning revision into v_revision;
  v_badge := nullif(v_progress #>> '{equipped,Skin}', '');
  if v_badge is not null and not (
    v_progress -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(v_badge)
  ) then
    v_badge := null;
  end if;
  update public.player_profiles
    set public_cosmetic = v_badge, updated_at = pg_catalog.now()
    where user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'revision', v_revision,
    'progress', v_progress,
    'reward_sequence', p_event_seq,
    'duplicate', false
  );
end;
$$;

create or replace function public.migrate_guest_progress(
  p_guest_id uuid,
  p_progress jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_claimed_guest uuid;
  v_revision bigint;
  v_progress jsonb;
  v_badge text;
  v_migration_budget bigint;
  v_xp_budget bigint;
  v_weapon_xp_budget bigint;
  v_cosmetic_cost bigint;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.allow_player_rpc('guest_migration', 2, 3600) then
    return pg_catalog.jsonb_build_object(
      'error', 'rate_limited', 'retry_after', 3600
    );
  end if;
  if p_guest_id is null or not public.valid_player_progress(p_progress) then
    return pg_catalog.jsonb_build_object('error', 'guest_progress_invalid');
  end if;
  if p_guest_id::text !~*
     '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or (p_progress ->> 'coins')::bigint > 100000
     or (p_progress ->> 'xp')::bigint > 500000
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements_text(p_progress -> 'weaponXp') x
       where x::bigint > 100000
     ) then
    return pg_catalog.jsonb_build_object('error', 'guest_progress_invalid');
  end if;
  select coalesce(pg_catalog.sum(c.price), 0) into v_cosmetic_cost
    from public.cosmetic_catalog c
    where p_progress -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(c.id);
  v_migration_budget :=
      (p_progress #>> '{stats,kills}')::bigint * 5
    + (p_progress #>> '{stats,wardenKills}')::bigint * 60
    + (p_progress #>> '{stats,raiderKills}')::bigint * 2
    + (p_progress #>> '{stats,rescues}')::bigint * 10
    + (p_progress #>> '{stats,runs}')::bigint * 1000
    + (p_progress #>> '{stats,waves}')::bigint * 20
    + (p_progress #>> '{stats,survivalSeconds}')::bigint / 10;
  v_xp_budget :=
      (p_progress #>> '{stats,kills}')::bigint * 50
    + (p_progress #>> '{stats,raiderKills}')::bigint * 10
    + (p_progress #>> '{stats,rescues}')::bigint * 25
    + (p_progress #>> '{stats,runs}')::bigint * 1000
    + (p_progress #>> '{stats,waves}')::bigint * 100
    + (p_progress #>> '{stats,survivalSeconds}')::bigint * 2;
  v_weapon_xp_budget :=
      (p_progress #>> '{stats,kills}')::bigint * 500
    + (p_progress #>> '{stats,runs}')::bigint * 20000
    + (p_progress #>> '{stats,survivalSeconds}')::bigint * 20;
  if (p_progress ->> 'coins')::bigint + v_cosmetic_cost > v_migration_budget
     or (p_progress ->> 'xp')::bigint > v_xp_budget
     or exists (
       select 1
       from pg_catalog.jsonb_array_elements_text(p_progress -> 'weaponXp') x
       where x::bigint > v_weapon_xp_budget
     ) then
    return pg_catalog.jsonb_build_object('error', 'guest_progress_invalid');
  end if;

  perform 1 from public.player_profiles where user_id = v_uid for update;
  if not found then
    return pg_catalog.jsonb_build_object('error', 'profile_not_initialized');
  end if;

  if exists (select 1 from public.player_progress where user_id = v_uid) then
    return public.get_my_progress();
  end if;

  select guest_id into v_claimed_guest
    from public.guest_progress_migrations where user_id = v_uid;
  if found and v_claimed_guest <> p_guest_id then
    return pg_catalog.jsonb_build_object('error', 'guest_migration_already_used');
  end if;

  select user_id into v_owner
    from public.guest_progress_migrations where guest_id = p_guest_id;
  if found and v_owner is distinct from v_uid then
    return pg_catalog.jsonb_build_object('error', 'guest_progress_already_transferred');
  end if;

  insert into public.guest_progress_migrations (guest_id, user_id)
  values (p_guest_id, v_uid)
  on conflict (guest_id) do nothing;

  select user_id into v_owner
    from public.guest_progress_migrations where guest_id = p_guest_id;
  if v_owner is distinct from v_uid then
    return pg_catalog.jsonb_build_object('error', 'guest_progress_already_transferred');
  end if;

  insert into public.player_progress (user_id, revision, progress)
  values (v_uid, 1, p_progress)
  on conflict (user_id) do nothing;

  select revision, progress into v_revision, v_progress
    from public.player_progress where user_id = v_uid;
  v_badge := nullif(v_progress #>> '{equipped,Skin}', '');
  if v_badge is not null and not (
    v_progress -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(v_badge)
  ) then
    v_badge := null;
  end if;
  update public.player_profiles
    set public_cosmetic = v_badge, updated_at = pg_catalog.now()
    where user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'revision', v_revision,
    'progress', v_progress,
    'reward_sequence', (
      select reward_sequence from public.player_progress where user_id = v_uid
    )
  );
end;
$$;

create or replace function public.purchase_cosmetic(p_cosmetic_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_price integer;
  v_revision bigint;
  v_progress jsonb;
  v_badge text;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.allow_player_rpc('purchase', 10, 60) then
    return pg_catalog.jsonb_build_object(
      'error', 'rate_limited', 'retry_after', 60
    );
  end if;
  select price into v_price from public.cosmetic_catalog
    where id = p_cosmetic_id and purchasable;
  if not found or v_price <= 0 then
    return pg_catalog.jsonb_build_object('error', 'cosmetic_unavailable');
  end if;

  select revision, progress into v_revision, v_progress
    from public.player_progress where user_id = v_uid for update;
  if not found then
    return pg_catalog.jsonb_build_object('error', 'progress_not_initialized');
  end if;
  if v_progress -> 'ownedCosmetics' @> pg_catalog.jsonb_build_array(p_cosmetic_id) then
    return pg_catalog.jsonb_build_object(
      'revision', v_revision, 'progress', v_progress, 'already_owned', true
    );
  end if;
  if (v_progress ->> 'coins')::bigint < v_price then
    return pg_catalog.jsonb_build_object('error', 'insufficient_coins');
  end if;

  v_progress := pg_catalog.jsonb_set(
    v_progress, '{coins}',
    pg_catalog.to_jsonb((v_progress ->> 'coins')::bigint - v_price)
  );
  v_progress := pg_catalog.jsonb_set(
    v_progress, '{ownedCosmetics}',
    (v_progress -> 'ownedCosmetics') || pg_catalog.jsonb_build_array(p_cosmetic_id)
  );
  update public.player_progress
    set progress = v_progress, revision = revision + 1,
        updated_at = pg_catalog.now()
    where user_id = v_uid returning revision into v_revision;

  v_badge := nullif(v_progress #>> '{equipped,Skin}', '');
  update public.player_profiles
    set public_cosmetic = v_badge, updated_at = pg_catalog.now()
    where user_id = v_uid;

  return pg_catalog.jsonb_build_object(
    'revision', v_revision,
    'progress', v_progress,
    'reward_sequence', (
      select reward_sequence from public.player_progress where user_id = v_uid
    ),
    'already_owned', false
  );
end;
$$;

create or replace function public.get_public_leaderboard()
returns table (
  player_name text,
  score integer,
  mode text,
  difficulty text,
  kills integer,
  created_at timestamptz,
  equipped_cosmetic text
)
language sql
security definer
set search_path = ''
as $$
  select
    case when s.user_id is null and s.player_name <> 'Deleted Player'
      then 'Guest · ' || s.player_name
      when s.user_id is null then 'Deleted Player'
      else coalesce(p.username, 'Deleted Player') end,
    s.score, s.mode, s.difficulty, s.kills, s.created_at,
    case when s.user_id is null then null else p.public_cosmetic end
  from public.leaderboard_scores s
  left join public.player_profiles p on p.user_id = s.user_id
  order by s.score desc, s.created_at asc
  limit 10;
$$;

create or replace function public.submit_my_score(
  p_score integer,
  p_mode text,
  p_difficulty text,
  p_kills integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_username text;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.allow_player_rpc('leaderboard', 5, 3600) then
    return pg_catalog.jsonb_build_object(
      'error', 'rate_limited', 'retry_after', 3600
    );
  end if;
  if p_score is null or p_score < 0 or p_kills is null or p_kills < 0
     or p_mode is null or p_difficulty is null
     or p_mode not in ('Regular', 'Holdout', 'Mayhem', 'Endless')
     or p_difficulty not in ('Easy', 'Normal', 'Nightmare') then
    return pg_catalog.jsonb_build_object('error', 'score_invalid');
  end if;
  -- Serialize score inserts with username claims and the global quota.
  perform pg_catalog.pg_advisory_xact_lock(7263, 1);
  select username into v_username from public.player_profiles
    where user_id = v_uid;
  if v_username is null then
    return pg_catalog.jsonb_build_object('error', 'username_required');
  end if;
  if (
    select pg_catalog.count(*) from public.leaderboard_scores
    where created_at >= pg_catalog.now() - interval '1 minute'
  ) >= 120 or (
    select pg_catalog.count(*) from public.leaderboard_scores
    where created_at >= pg_catalog.now() - interval '24 hours'
  ) >= 2000 then
    return pg_catalog.jsonb_build_object(
      'error', 'leaderboard_daily_cap', 'retry_after', 86400
    );
  end if;
  insert into public.leaderboard_scores
    (player_name, score, mode, difficulty, kills, user_id)
  values (v_username, p_score, p_mode, p_difficulty, p_kills, v_uid);
  return pg_catalog.jsonb_build_object('submitted', true);
end;
$$;

create or replace function public.guard_guest_score_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null then
    if auth.uid() is not null and new.user_id = auth.uid() then
      return new;
    end if;
    raise exception 'authenticated_scores_must_use_rpc' using errcode = '42501';
  end if;
  if pg_catalog.char_length(pg_catalog.btrim(new.player_name)) not between 1 and 16 then
    raise exception 'gaming_username_invalid' using errcode = '22023';
  end if;
  if pg_catalog.btrim(new.player_name) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'use_a_gaming_username' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(7263, 1);
  if exists (
    select 1 from public.player_profiles p
    where pg_catalog.lower(p.username)
      = pg_catalog.lower(pg_catalog.btrim(new.player_name))
  ) then
    raise exception 'username_reserved' using errcode = '23505';
  end if;
  if (
    select pg_catalog.count(*) from public.leaderboard_scores
    where created_at >= pg_catalog.now() - interval '1 minute'
  ) >= 120 or (
    select pg_catalog.count(*) from public.leaderboard_scores
    where created_at >= pg_catalog.now() - interval '24 hours'
  ) >= 2000 or (
    select pg_catalog.count(*) from public.leaderboard_scores
    where user_id is null
      and pg_catalog.lower(pg_catalog.btrim(player_name))
        = pg_catalog.lower(pg_catalog.btrim(new.player_name))
      and created_at >= pg_catalog.now() - interval '1 minute'
  ) >= 3 or (
    select pg_catalog.count(*) from public.leaderboard_scores
    where user_id is null
      and pg_catalog.lower(pg_catalog.btrim(player_name))
        = pg_catalog.lower(pg_catalog.btrim(new.player_name))
      and created_at >= pg_catalog.now() - interval '24 hours'
  ) >= 10 then
    raise exception 'leaderboard_rate_limited' using errcode = '54000';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_guest_score_username on public.leaderboard_scores;
create trigger guard_guest_score_username
  before insert on public.leaderboard_scores
  for each row execute function public.guard_guest_score_name();

create or replace function public.anonymize_deleted_player_scores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leaderboard_scores
    set player_name = 'Deleted Player', user_id = null
    where user_id = old.id;
  return old;
end;
$$;

drop trigger if exists anonymize_player_scores_before_delete on auth.users;
create trigger anonymize_player_scores_before_delete
  before delete on auth.users
  for each row execute function public.anonymize_deleted_player_scores();

create or replace function public.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  delete from auth.users where id = v_uid;
  return found;
end;
$$;

revoke all on function public.valid_player_progress(jsonb) from public, anon, authenticated;
revoke all on function public.create_player_profile() from public, anon, authenticated;
revoke all on function public.allow_player_rpc(text, integer, integer) from public, anon, authenticated;
revoke all on function public.guard_guest_score_name() from public, anon, authenticated;
revoke all on function public.set_my_username(text) from public, anon, authenticated;
revoke all on function public.get_my_progress() from public, anon, authenticated;
revoke all on function public.save_my_progress(jsonb, bigint) from public, anon, authenticated;
revoke all on function public.migrate_guest_progress(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.award_game_progress(bigint, uuid, bigint, integer, integer, integer[], jsonb) from public, anon, authenticated;
revoke all on function public.purchase_cosmetic(text) from public, anon, authenticated;
revoke all on function public.get_public_leaderboard() from public, anon, authenticated;
revoke all on function public.submit_my_score(integer, text, text, integer) from public, anon, authenticated;
revoke all on function public.anonymize_deleted_player_scores() from public, anon, authenticated;
revoke all on function public.initialize_my_progress() from public, anon, authenticated;
revoke all on function public.delete_my_account() from public, anon, authenticated;

grant execute on function public.set_my_username(text) to authenticated;
grant execute on function public.get_my_progress() to authenticated;
grant execute on function public.save_my_progress(jsonb, bigint) to authenticated;
grant execute on function public.migrate_guest_progress(uuid, jsonb) to authenticated;
grant execute on function public.award_game_progress(bigint, uuid, bigint, integer, integer, integer[], jsonb) to authenticated;
grant execute on function public.purchase_cosmetic(text) to authenticated;
grant execute on function public.get_public_leaderboard() to anon, authenticated;
grant execute on function public.submit_my_score(integer, text, text, integer) to authenticated;
grant execute on function public.initialize_my_progress() to authenticated;
grant execute on function public.delete_my_account() to authenticated;

commit;
