# Dead_Shift

## Global leaderboard setup

The game uses Supabase for its optional global top-10 leaderboard. In the
Supabase project, open **SQL Editor**, paste in `supabase-setup.sql`, and run it.
The game's Supabase project URL and publishable key are configured in
`index.html`; never put a Supabase secret or `service_role` key in the game.

Scores are submitted only when a player chooses **Submit score** after a run.
Anyone can read and submit scores, so this is a casual leaderboard, not a
cheat-resistant ranking.
