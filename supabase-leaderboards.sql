-- Optional upgrade for the mode and difficulty leaderboard browser.
-- Apply after supabase-account-setup.sql to show Guest labels and equipped cosmetics.
begin;

create index if not exists leaderboard_scores_mode_difficulty_ranking_idx
  on public.leaderboard_scores (mode, difficulty, score desc, created_at asc, id);

create or replace function public.get_mode_leaderboard(p_mode text, p_difficulty text)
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
stable
security definer
set search_path = ''
as $$
  select
    case
      when s.user_id is null and s.player_name <> 'Deleted Player'
        then 'Guest · ' || s.player_name
      when s.user_id is null then 'Deleted Player'
      else coalesce(p.username, 'Deleted Player')
    end,
    s.score, s.mode, s.difficulty, s.kills, s.created_at,
    case when s.user_id is null then null else p.public_cosmetic end
  from public.leaderboard_scores s
  left join public.player_profiles p on p.user_id = s.user_id
  where s.mode = p_mode
    and s.difficulty = p_difficulty
    and p_mode in ('Regular', 'Holdout', 'Mayhem', 'Endless')
    and p_difficulty in ('Easy', 'Normal', 'Nightmare')
  order by s.score desc, s.created_at asc, s.id
  limit 10;
$$;

revoke all on function public.get_mode_leaderboard(text, text)
  from public, anon, authenticated;
grant execute on function public.get_mode_leaderboard(text, text)
  to anon, authenticated;

commit;
