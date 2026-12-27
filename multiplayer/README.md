# Dead Shift multiplayer

Multiplayer is a separate arena. Co-op pits up to four players against the
outbreak. PvPvZ adds friendly-player damage and respawns. Dark PvP uses a
limited field of view, a random starting weapon, and a different random
weapon on each respawn. Match scores and weather achievements stay in the
room. The solo account, score, and progression system is unchanged.

The player who starts a room runs the simulation in their browser. The free
Oracle VM relays room messages over WebSocket, so connections do not depend
on browser-to-browser networking or a paid TURN service. Share the room code
and the same server URL with your friends. If the host closes the tab, the
room ends. Browser backgrounding can interrupt a host. Rooms are private by
code and have no public listing.

## Run the relay on Oracle

Install a supported Node.js LTS release and Caddy on the existing VM. Use an
existing DNS hostname or a free DNS hostname pointed at the VM. Allow inbound
TCP 80 and 443 in the VM firewall and Oracle network rules. Keep TCP 8787
bound to loopback.

From the repository checkout on the VM:

```sh
cd multiplayer/server
npm ci --omit=dev
ALLOWED_ORIGINS=https://xd3vq.github.io npm start
```

Run that command under your existing service manager for automatic restarts.
Configure Caddy with the hostname you control:

```caddyfile
games.example.net {
    reverse_proxy 127.0.0.1:8787
}
```

Check `https://games.example.net/health` for `ok`. Open Multiplayer and enter
`wss://games.example.net/rooms` as the room server. The browser remembers it
locally. For a local test, serve the repo at `http://localhost:8000`, start the
relay with `ALLOWED_ORIGINS=http://localhost:8000`, and use
`ws://localhost:8787/rooms`.

The relay limits rooms, players, connections, and message sizes. It adds no
database or paid service. Oracle network and resource limits still apply.
