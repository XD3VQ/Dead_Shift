# Dead Shift

## Supabase setup

The game uses Supabase for its optional leaderboard and account-based cloud
progression. In the Supabase project's **SQL Editor**, run these files in order:

1. `supabase-setup.sql`
2. `supabase-account-setup.sql`

On an existing leaderboard installation, apply only the second file. The
account migration is transactional and safe to rerun. It retains
existing leaderboard rows and scores. It keeps the legacy public leaderboard
columns and guest insert path available while installing account tables,
policies, and the sanitized leaderboard RPC, so the currently deployed
frontend continues to work until the updated frontend is deployed.
Email-shaped historical display names are changed to `Guest`; score fields are
preserved.
The authentication trigger creates a profile without a username; username
uniqueness is checked after signup so a taken name cannot abort account
creation. Players can choose another available name in the Account menu.

The Supabase project URL and publishable key are configured in `index.html`.
They are intended for public browser use. Never put a Supabase `service_role`
key, Google OAuth client secret, or other private credential in the repository.

## Authentication configuration

In Supabase **Authentication → URL Configuration**, set:

- **Site URL:** `https://xd3vq.github.io/Dead_Shift/`
- **Redirect URLs:** add `https://xd3vq.github.io/Dead_Shift/`

If GitHub Pages is configured to use a different published URL or custom
domain, use that exact URL in both fields instead.

In **Authentication → Providers**, enable **Email** for password registration,
sign-in, and recovery. Supabase sends confirmation and recovery messages using
the project's configured email service; verify the email templates and service
limits in the dashboard.

Dead Shift currently offers email sign-in. New accounts use a gaming username,
email, and password. The first match results offer guests a link to create an
account or sign in to save progression across devices.

Account emails and auth IDs are private. Public leaderboard access is through
an RPC that returns only a gaming username, score details, and an optional
equipped cosmetic indicator. The migration also anonymizes email-shaped
legacy display names, labels guest entries separately, and changes an older
guest entry to `Guest` if an account later claims that display name. Players
can delete their account from the Account menu; private profile, progression,
and request-limit rows are deleted and linked scores are retained as
`Deleted Player`. A guest-ID-only claim is retained without the account ID so
the same guest save cannot be transferred again after deletion.

## Progression, privacy, and integrity

Coins, player XP, weapon XP, weapon perks/loadouts, cosmetics, achievements,
statistics, best scores, and settings are cached locally and synchronized to
one private Supabase progression record per account. Players without eligible
guest data can start with a clean cloud profile. Saves are batched at
meaningful gameplay checkpoints and use revisions to detect competing device
changes. Purchases are checked and applied atomically by Supabase. A guest's
local progression can be transferred once when registering or signing in.
Progression rewards use a per-account monotonically increasing sequence and
bounded daily totals for replay protection without keeping a full progression
snapshot per reward. The database limits authenticated rewards to 12 requests
per minute and 120 reward events per day, with daily caps of 50,000 Coins, XP,
and weapon XP per weapon. It also limits progression saves to 60/minute,
purchases to 10/minute, guest migrations to 2/hour, and authenticated scores
to 5/hour. Leaderboard inserts are capped at 120/minute and 2,000/day overall;
guest names are additionally capped at 3/minute and 10/day per normalized
display name. These database-side checks add no paid service or dependency.

The game is a static GitHub Pages app, so there is no trusted game server.
Database limits can reject oversized, out-of-order, duplicate, or overly
frequent writes, and migration checks validate progression shape, perk
eligibility, resource bounds, and a conservative consistency budget. They
cannot prove that a reward came from legitimate gameplay: a player can still
fabricate valid-looking progress and submit arbitrary scores from a modified
browser. SQL-level quotas limit accepted writes, not incoming HTTP requests;
without a trusted server or edge gateway they cannot enforce per-IP request
limits or guarantee protection from all Supabase request/bandwidth consumption.
The leaderboard remains casual and must not be used for competitive validation,
prizes, or other externally valuable rewards.
Session tokens are persisted in browser storage to keep players signed in
across refreshes. Static hosting cannot protect them with `HttpOnly` cookies,
so keep the site and its same-origin scripts trusted.

## Gameplay and controls

The **Armory / Shop** menu holds weapon XP and perks, starting loadouts, and
cosmetics. Runs can drop timed power-ups and throwables. Use **G** or
right-click to throw the selected throwable and **T** to cycle it; mobile
players can use the THROW and NEXT touch buttons. Endless mode changes
environmental themes every ten waves, and the arena warns before rebuilding
obstacles after every third Warden defeat. Existing game modes, difficulties,
and leaderboard records are retained.

For review, testing, deployment order, and rollback details, see [HANDOFF.md](HANDOFF.md).

### Endless environments and audio

Endless starts in Neon District and changes maps at waves 11, 21, and every
ten waves after that. Each 120-wave pass covers all twelve maps and advances
the environment from Outbreak through Infested, Collapse, and Cataclysm.
Starting at wave 481, the run shuffles all twelve Cataclysm maps in groups
of twelve. Saved runs retain their shuffle seed. A third Warden defeat still
warns the player before rearranging the obstacles.

The tactical map identifies the current theme and tier and marks environmental
hazards. Gold rings warn before hazards activate. Ice changes movement,
currents and gravity can move the player, and higher tiers add more hazards
and stronger effects.

Open **Audio settings** from the menu or pause screen to set the master, music,
effects, and environment volumes. Boss music, dynamic music, and reduced
effects have separate switches. Guests keep these preferences on their
device. Signed-in players sync them between devices. The soundtrack and
environmental sounds are synthesized locally with Web Audio. The existing
account migration already accepts these settings.

### Map selection and ranked score views

Regular, Holdout, and Mayhem each let players choose a fixed map before the
match. Blackwater is open to everyone. The twelve themed maps unlock in
rotation order at account levels 2 through 13 and start at Tier I in the timed
modes. Guests can still earn XP locally for later account transfer. Player
levels and map unlocks become available after account sync. Endless keeps its
automatic rotation.

Pick a game mode from the opening menu to enter match setup. That screen shows
the mode’s leaderboard on the left and run setup on the right. **Easy** is
selected when setup opens. Choose **Easy**, **Normal**, or
**Nightmare** on either side to update both the board and the next run.
**Refresh** reloads the current board. On desktop, **L** focuses and refreshes
the leaderboard. Scores rank against the same mode and difficulty across all
maps.

The current Supabase leaderboard table works immediately for filtered
rankings. To show explicit guest labels and equipped cosmetic indicators on
those boards, apply `supabase-leaderboards.sql` once in the Supabase SQL Editor
after the account migration. This adds a read RPC and a ranking index without
changing existing scores or score submission.

## Solo bosses

Each map has a signature boss with four evolution tiers. Bosses change attacks
at 50% and 20% health. Advanced Endless waves can bring in mini-bosses, a
second main boss, or a secret encounter. The existing arena reshuffle still
triggers after every third Warden defeat.

Select **Boss Rush** from the main menu to fight the twelve signature bosses
in sequence. It's an unranked run without a resume slot. Each signature boss
has a 1% chance to drop its own temporary legendary weapon. The Chain Gun
drops only from the original Warden. The Armory’s **Boss Collection** tracks
defeats, highest cleared tier, fastest kill, and legendary drops in this browser.

## Multiplayer

Play multiplayer through the **Multiplayer** link. [Oracle room relay setup](multiplayer/README.md)

## Combat balance

Nightmare infected take one quarter of incoming damage. Boss health scales
separately with the run stage, Endless waves, and Boss Rush rounds. Heavy
and mutated infected look for flanking paths, and acid attacks can lead a
moving player.

Ambient infected spawn 20% less often and optional loot drops are less
frequent. Ammo pays out on 10% of supply and cache opportunities. Starting
ammo and the Warden's exclusive 1% Chain Gun drop remain available. The
main-engine Co-op and PvPvZ modes use the same rules.

## Daily missions and legendary skills

Apply `supabase-daily-missions.sql` after the account migration and before
publishing this build. It adds an account-scoped daily mission cycle and
updates shop prices, while keeping existing owned cosmetics. The three daily
objectives rotate at midnight UTC. Claim XP from **Daily Missions** after
playing solo. Completed dailies unlock Aegis, Overdrive and Nova.
Equip one from the mission screen, then press **V** or tap **Skill** to use
it once in a solo run.

Uncollected pickups expire after ten seconds. Endless bosses grow stronger each wave,
with stronger attack patterns and extra health at waves 50 and 100.

## Character models

Skin variants have distinct headgear, armor and equipment in the menu,
Armory and in-game sprite. Try on any item from the Cosmetics Shop.
Apply `supabase-character-skins.sql` before publishing to make Foundry
and Marsh Scout purchasable in the account shop.
