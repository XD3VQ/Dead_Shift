-- Apply after supabase-account-setup.sql.
begin;

create table if not exists public.coop_leaderboard_scores (
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('Regular', 'Holdout', 'Mayhem', 'Endless')),
  difficulty text not null check (difficulty in ('Easy', 'Normal', 'Nightmare')),
  score integer not null check (score >= 0),
  kills integer not null check (kills >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, mode, difficulty)
);

create index if not exists coop_leaderboard_ranking_idx
  on public.coop_leaderboard_scores (mode, difficulty, score desc, updated_at, user_id);

alter table public.coop_leaderboard_scores enable row level security;
revoke all on public.coop_leaderboard_scores from public, anon, authenticated;

create or replace function public.get_coop_leaderboard(p_mode text, p_difficulty text)
returns table (player_name text, score integer, kills integer, equipped_cosmetic text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.username, s.score, s.kills, p.public_cosmetic
  from public.coop_leaderboard_scores s
  join public.player_profiles p on p.user_id = s.user_id
  where s.mode = p_mode and s.difficulty = p_difficulty and p.username is not null
  order by s.score desc, s.updated_at, s.user_id
  limit 10;
$$;

create or replace function public.submit_coop_score(
  p_mode text, p_difficulty text, p_score integer, p_kills integer
)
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
  if p_mode is null or p_mode not in ('Regular', 'Holdout', 'Mayhem', 'Endless')
     or p_difficulty is null or p_difficulty not in ('Easy', 'Normal', 'Nightmare')
     or p_score is null or p_score < 0 or p_kills is null or p_kills < 0 then
    return pg_catalog.jsonb_build_object('error', 'score_invalid');
  end if;
  if not public.allow_player_rpc('leaderboard', 5, 3600) then
    return pg_catalog.jsonb_build_object('error', 'rate_limited', 'retry_after', 3600);
  end if;
  if not exists (
    select 1 from public.player_profiles p where p.user_id = v_uid and p.username is not null
  ) then
    return pg_catalog.jsonb_build_object('error', 'username_required');
  end if;

  insert into public.coop_leaderboard_scores as saved (user_id, mode, difficulty, score, kills)
  values (v_uid, p_mode, p_difficulty, p_score, p_kills)
  on conflict (user_id, mode, difficulty) do update
    set score = excluded.score, kills = excluded.kills, updated_at = pg_catalog.now()
    where excluded.score > saved.score;

  return pg_catalog.jsonb_build_object('submitted', true);
end;
$$;

revoke all on function public.get_coop_leaderboard(text, text) from public, anon, authenticated;
grant execute on function public.get_coop_leaderboard(text, text) to anon, authenticated;
revoke all on function public.submit_coop_score(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.submit_coop_score(text, text, integer, integer) to authenticated;

commit;
