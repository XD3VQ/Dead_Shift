# Dead Shift multiplayer

Multiplayer is a separate arena. Co-op pits up to four players against the
outbreak. PvPvZ adds friendly-player damage and respawns. Dark PvP uses a
limited field of view, a random starting weapon, and a different random
weapon on each respawn. Match scores and weather achievements stay in the
room. The solo account, score, and progression system is unchanged.

The player who starts a room runs the simulation in their browser. The free
Oracle VM relays room messages over WebSocket, so connections do not depend
on browser-to-browser networking or a paid TURN service. Share the room code with your friends. If you use a custom relay, everyone
needs to enter the same address under **Room server settings**. If the host closes the tab, the
room ends. Browser backgrounding can interrupt a host. Rooms are private by
code and have no public listing.

## Oracle Linux 9 deployment

These steps are staged for approval. The VM runs the relay and TLS proxy.
GitHub Pages serves the multiplayer page alongside the solo game. It uses
`wss://deadshift.duckdns.org/rooms` by default. The relay must allow the
`https://xd3vq.github.io` origin. No GitHub Pages domain or Supabase
configuration change is required.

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

For a custom deployment, open **Room server settings** and enter
`wss://games.example.net/rooms`. Host
a match in one browser and join with the room code in another. For local
tests, serve the branch over `http://localhost:8000`, set
`ALLOWED_ORIGINS=http://localhost:8000`, and use `ws://localhost:8787/rooms`.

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
