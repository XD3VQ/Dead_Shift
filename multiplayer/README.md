# Dead Shift multiplayer

Choose **Multiplayer** from the main menu to play in the same game engine
as solo. Timed matches can use Blackwater or any of the twelve themed maps
from the solo game. Endless keeps its rotating maps and evolution tiers.
Solo map unlocks still apply to solo runs.

- **Co-op** shares the infected, bosses, and survival objectives. The creator
  picks Regular, Holdout, Mayhem, or Endless and a difficulty.
- **PvPvZ** adds player gunfire damage and respawns to those same runs. First
  to 15 player eliminations or the end of the run closes the match.
- **Dark PvP** is two minutes of player combat without infected, with
  limited visibility and a different randomized weapon on each respawn.
  A player can also end the match early with 15 eliminations.

The creator's browser runs the match and the Oracle VM relays inputs and
arena updates. Guest weapon switching, reload and dash messages require the
updated relay. Dark PvP uses its randomized weapons in place of manual
weapon switching. Guest throwables and individual power-up pickups are outside
this version. Shared runs do not update solo saves, progression, boss records
or rankings. The room closes if its creator leaves.

The old standalone arena is still available at
`/Dead_Shift/multiplayer/?arena`. Create and join a room from the same version.

## Oracle Linux 9 deployment

These steps are staged for approval. The VM runs the relay and TLS proxy.
GitHub Pages serves the multiplayer page alongside the solo game. It uses
`wss://deadshift.duckdns.org/rooms` by default. The relay must allow the
`https://xd3vq.github.io` origin. No GitHub Pages domain change is required. Friends uses the Supabase migration
described below.

### Dependencies and network

- Install Node.js 22 LTS and npm using Oracle Linux 9 AppStream. The unit
  expects `/usr/bin/node`. Verify the stream with `dnf module list nodejs`.
  The relay installs one production npm dependency, `ws`, from the lockfile.
- Install Caddy 2 from a trusted repository following the
  [official installation instructions](https://caddyserver.com/docs/install#fedora-redhat-centos).
  Use its packaged systemd service.
- Point a DNS hostname you control to the VM's public IPv4 address. For this
  VM the currently supplied address is `40.233.115.160`. Update the DNS record
  if Oracle reassigns the ephemeral address. Leave IPv6 DNS unset unless the
  VM is reachable over IPv6.
- Allow inbound TCP **80** and **443** in both OCI's network security rules
  and the active firewalld zone. These support certificate issuance, HTTPS,
  and secure WebSockets. Restrict TCP **22** to your administrative IP.
  TCP **8787** stays on `127.0.0.1`. Keep it out of public firewall rules.
  Package installation and certificate renewal need outbound internet access.

### Install and start after approval

Connect as `opc`. From the approved multiplayer checkout on the VM, run:

```sh
sudo dnf module install -y nodejs:22/common
/usr/bin/node --version
cd multiplayer/server
sudo install -d -o opc -g "$(id -gn)" -m 0755 /opt/dead-shift-relay
install -m 0644 server.mjs package.json package-lock.json /opt/dead-shift-relay/
(cd /opt/dead-shift-relay && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund)
sudo chown -R root:root /opt/dead-shift-relay
sudo install -m 0644 deploy/dead-shift-relay.service /etc/systemd/system/
sudo install -m 0640 deploy/dead-shift-relay.env.example /etc/dead-shift-relay.env
sudoedit /etc/dead-shift-relay.env
sudo systemctl daemon-reload
sudo systemctl enable --now dead-shift-relay
curl -fsS http://127.0.0.1:8787/health
```

Set `ALLOWED_ORIGINS` to the actual multiplayer test page origin, including
scheme and any port. Use comma-separated values for multiple origins. The
browser sends the origin without the URL path. Caddy preserves this header.

For the GitHub Pages launch, preserve access from the existing DuckDNS test
page by setting this line in `/etc/dead-shift-relay.env`:

```dotenv
ALLOWED_ORIGINS=https://xd3vq.github.io,https://deadshift.duckdns.org
```

Then run `sudo systemctl restart dead-shift-relay` when no matches are active.
Confirm a room can be created from the GitHub Pages origin before publishing
the menu integration.

If firewalld is active, check the interface's zone with
`sudo firewall-cmd --get-active-zones` and replace `YOUR_ZONE` below.
Apply the matching OCI ingress rules before enabling public HTTPS.

```sh
sudo firewall-cmd --permanent --zone=YOUR_ZONE --add-service=http
sudo firewall-cmd --permanent --zone=YOUR_ZONE --add-service=https
sudo firewall-cmd --reload
```

Add the site block from `deploy/Caddyfile.example` to
`/etc/caddy/Caddyfile`, replacing `games.example.net` with your DNS hostname.
Keep any existing Caddy sites in that file.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
curl -fsS https://games.example.net/health
```

Host a match in one browser and join with the room code in another. For
custom deployments or local development, point the development copy of
`client.mjs` at your relay and allow the frontend origin in the relay config.

### Resource limits and recovery

One Node process relays browser state without compression or a database.
The relay admits up to 32 sockets, 8 rooms, and 4 players per room. It limits
messages to 64 KiB and skips outgoing frames when a client falls behind.
A single heartbeat removes disconnected and idle unjoined sockets.

Systemd starts the relay at boot and restarts it five seconds after a
failure. It caps the V8 old-generation heap at 64 MiB, the relay's cgroup
at 128 MiB, and relay CPU use at 50% of one core. Caddy runs in a separate
service with its own memory use. Room state lives in RAM, so a restart
clears active matches. Check resource use on the 498 MB VM before inviting
larger groups.

```sh
systemctl status dead-shift-relay caddy
sudo journalctl -u dead-shift-relay -u caddy -n 80 --no-pager
systemctl show dead-shift-relay -p MemoryCurrent -p CPUUsageNSec -p NRestarts
```

With no running matches, use `sudo systemctl kill --signal=SIGKILL dead-shift-relay`
to verify recovery. Allow five seconds, then check the local health endpoint
and `NRestarts`. To take the relay offline, run
`sudo systemctl disable --now dead-shift-relay` and remove its Caddy site
block before reloading Caddy.

## Friends and room invites

Apply `supabase-friends.sql` after the existing account migration. For the
**All Players** tab, also apply the additive `supabase-player-directory.sql`
migration. The other Friends tabs work with the existing Friends migration. This adds authenticated RPCs for username
search, friend requests, and invites. The directory exposes gaming usernames
and relationship status. It does not return emails or account IDs.

Open **Multiplayer → Friends** to search by the first two or more characters
of a gaming username. After the other player accepts, create a multiplayer room and select
**Invite** next to their name. The recipient can join from **Room invites**
in Multiplayer. Invites refresh while Multiplayer is open, expire after ten
minutes, and still require the creator to keep the room open. Room codes
remain available for guest players. The relay and GitHub Pages settings
require no changes for this feature.

### Co-op revives, cosmetics, and rankings

- Enter a downed teammate’s circle for 10 uninterrupted seconds. Leaving the circle resets your progress. The revived player returns with 50 health and two seconds of protection.
- Update `multiplayer/server/server.mjs` on Oracle and restart `dead-shift-relay` between matches so the relay forwards guests’ equipped cosmetics. Verify `curl -fsS http://127.0.0.1:8787/health` on the VM before publishing the client.
- Apply `supabase-coop-leaderboards.sql` to the Supabase project after the account migration. The Co-op leaderboard groups scores by run type and difficulty and keeps each signed-in player's best team score per group. Public reads display gaming usernames and cosmetics. The relay and browser provide casual scores without trusted proof of play.
