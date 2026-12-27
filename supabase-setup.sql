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

alter table public.leaderboard_scores enable row level security;

grant usage on schema public to anon;
grant select, insert on public.leaderboard_scores to anon;

drop policy if exists "Anyone can view leaderboard scores"
  on public.leaderboard_scores;
create policy "Anyone can view leaderboard scores"
  on public.leaderboard_scores
  for select
  to anon
  using (true);

drop policy if exists "Anyone can submit leaderboard scores"
  on public.leaderboard_scores;
create policy "Anyone can submit leaderboard scores"
  on public.leaderboard_scores
  for insert
  to anon
  with check (true);
