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

To enable Google sign-in:

1. Create a Google OAuth client for a web application.
2. In Google Cloud, add the Supabase callback shown in the Supabase Google
   provider settings as an **Authorized redirect URI**. It has this form:
   `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Enter the Google client ID and client secret only in Supabase
   **Authentication → Providers → Google**. Never add the secret to this
   repository.
4. The game requests only `openid email profile` and uses the player's chosen
   gaming username—not Google profile data—as leaderboard identity.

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
