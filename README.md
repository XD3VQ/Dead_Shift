# Dead_Shift

## Global leaderboard setup

The game uses Supabase for its optional global top-10 leaderboard. In the
Supabase project, open **SQL Editor**, paste in `supabase-setup.sql`, and run it.
The game's Supabase project URL and publishable key are configured in
`index.html`; never put a Supabase secret or `service_role` key in the game.

Scores are submitted only when a player chooses **Submit score** after a run.
Anyone can read and submit scores, so this is a casual leaderboard, not a
cheat-resistant ranking.

## Progression and controls

The **Armory / Shop** menu holds the starting loadout, weapon XP and perks,
cosmetics, and progression overview. Coins, player XP, weapon XP, purchases,
and equipped cosmetics are saved in this browser's local storage. They are
separate from leaderboard scores and are not synchronized between browsers.
They are client-side values, so they must not be used to validate competitive
online rewards or rankings.

Runs can drop timed power-ups and throwables. Use **G** or right-click to throw
the selected throwable and **T** to cycle it; mobile players can use the THROW
and NEXT touch buttons. Endless mode changes environmental themes every ten
waves, and the arena layout warns before rebuilding obstacles after every third
Warden defeat. Existing game modes, difficulty settings, leaderboard table,
and its SQL setup are unchanged; no additional Supabase migration is needed
for local progression.
