# GLOBAL CRISIS — v0.6.1

A browser-based, real-time multiplayer geopolitical strategy and social-deduction game played on an accurate map of Earth. Four fictional alliances and two fictional transnational networks compete over 22 real-world strategic regions through diplomacy, secret treaties and double agents, while each network spreads and evolves its own invented strain and the alliances race to detect, quarantine and cure it.

All organisations, factions and threat mechanics are fictional and abstract.

- Rules: [`docs/RULES.md`](docs/RULES.md)
- Regions, country classification, alliance membership, data source and licence: [`docs/GEOGRAPHY.md`](docs/GEOGRAPHY.md)

## What is in this version

New in 0.6.1 — factions you can recognise: every alliance and network has an emblem and a readable name (Atlantic Treaty, Eastern Accord, Southern Compact, Eurasian Council, Free Territories, Liberation Front) everywhere the game used to show three-letter codes: tags, tables, map badges, legend, lobby, chat and headlines. The standings list shows emblem, name, leader and score, and a new Factions window (key 6) has a card per faction: leader and temperament, relation to you, reputation, regions held, edge and public goal.

New in 0.6 — strategy and small games, from the second playtest. Networks keep playing after a cure: the cure rolls out region by region, networks fight it with disinformation, engineer one variant, or take over unstable regions as puppet regimes (a second way to win). Strategy is visible: region values as stars on the map, two missions per cycle with map markers, a live score race, floating score changes and a per-cycle breakdown, and a "How you win" briefing. Small games and solo: an 8-cycle skirmish mode, a one-click solo game, three difficulty levels, and AI rivals with named leaders and temperaments who chat, bargain, taunt, betray and gang up on the leader.

New in 0.5 — immersion, from the first playtest. A breaking-news bar with tabloid headlines that interrupts for big stories (click to jump the map there); fictional world events as set pieces with a full-screen card, map effects, screen shake and a decision or a summit vote; synthesised sound effects with a mute button; a labelled command dock with unread badges that opens draggable floating windows instead of hidden tabs (keys 1–5); a layer switcher with icons and hover explanations; more to do: command points cap 6 and refill every 45 s, three operations at once, a rapid response team for alliances and a third agent for networks.

New in 0.4 — real time. No more turns: command points refill continuously, operations take 10–45 seconds and visibly fill up on the map before they land (two at a time, cancellable), field teams (intelligence, medical, stabilisation; agents for networks) travel border to border and work wherever they stand, flashpoints pop up with 60-second countdowns for alliances to race to, 150-second cycles (or 90-second Blitz) pay income and move the world on, ceasefires freeze everything for 60 seconds of diplomacy, and the host can pause. The map gained moving team tokens with marching trails, deploy-by-click with a route and travel-time preview, operation progress rings with radar sweeps and pulses, supply streaks from home regions, landing bursts and labels, flashpoint countdown rings and alarms, and a live cycle clock.


New in 0.3: player-driven outbreak (each network picks a parody strain of a historical outbreak — The Bleak Death, Strasbourg Disco Fever, CORVID-19, Ebolero, HIVeto and six more — then seeds and evolves it; per-country spread across land borders, regions, trade routes and air hubs; detection, quarantine and a per-strain cure race with research credit), a world that advances every 5 seconds between turns, and an animated map (outbreak layer, hotspot pulses, infection ripples, flight arcs, trade-route traffic, collapse shockwaves, cure waves, action pulses, round banner, news ticker).

- Real world map: all Natural Earth 1:50m countries in the Equal Earth projection, bundled locally (no map service, no API key). Pan, wheel/pinch zoom, country and region selection.
- 193 UN member states as playable countries with ISO codes; observer, partially recognised, disputed and dependent territories shown and classified, neutral.
- 22 strategic regions (`REGION_001`–`REGION_022`) with adjacency, trade routes and economic value.
- Original alliance membership spread across continents, with contested and 74 neutral countries.
- Seven map layers with legends: political control, strategic regions, diplomatic relations, trade routes, threat pressure, intelligence, infrastructure.
- Authoritative real-time server engine: 12 cycles, 4 epochs, ceasefires, command points, timed operations, field teams, flashpoints, pause, collapse and recovery, emergency administration, income.
- Diplomacy: global, organisation and pairwise private channels; five treaty types with terms, duration, public/secret visibility, breach penalties, denunciation, leaks and infiltration.
- Social deduction: secret personal objectives, a double agent at 7+ players, covert disclosure, internal investigations.
- Three-layer victory: global outcome, a single deterministic organisation winner (optional negotiated co-winner), individual objectives.
- Multiple simultaneous private matches with codes, invite links (`/?join=CODE`), optional passwords, AI delegates for empty seats, token-based reconnection, host handover, lobby clean-up, rate limiting.
- Per-player state: each client receives only what that player may see (no other organisations' funds, orders, private messages or secret treaties; network cells only with 50+ intelligence).
- Responsive layout: desktop command centre; tablet and phone with drawers and a bottom sheet.
- Onboarding: a role briefing at match start (organisation goal, secret objective, strain, double-agent instructions, how real time works), a guided checklist for cycles 1–3 with "Show me" buttons that open the right panel, select a suggested region or country and highlight the control to press, and an advisor for the rest of the match (full command points with nothing running, open flashpoints, waiting proposals, detected strains, collapses, quarantine suggestions). Guidance (briefing, first steps, recommended moves with one-click Start or Send, advisor, cycle reports) is on by default; switch it off or on with the Guide button in the top bar.

## Run locally

Requires Node.js 20+ (22 recommended).

```bash
npm install
npm run dev        # Vite on :5173 (proxies Socket.IO) + server on :3000
npm test           # 64 tests including a scripted real-time match
npm run build && npm start   # production-like on http://localhost:3000
```

## Deploy (Coolify)

Unchanged from before: Dockerfile build pack, port **3000**, health check `GET /health`.

- `/health` returns `{"ok":true,"service":"global-crisis","version":"0.3.0","matches":N}`.
- The Docker build runs `npm run build` **and** `npm test`; if either fails the build fails and Coolify keeps the previous container running.
- The image has a Docker `HEALTHCHECK`, runs as the `node` user and shuts down cleanly on SIGTERM.
- No environment variables are required. Optional: `PORT` (default 3000), `MAX_MATCHES` (default 50).
- WebSockets work behind the Coolify proxy; the client falls back to long-polling if needed.

### Limits of this prototype

- Match state is in memory. A redeploy or restart ends running matches; run a single replica.
- Matches idle for 30 minutes with nobody connected are removed.
- `world.json` (~409 KB) is served uncompressed by Express; enable compression in the proxy if bandwidth matters.

## Project layout

```
shared/          data shared by server and client
  regions.json   22 regions, members, adjacency
  membership.json  starting alliance alignment
  organisations.json, routes.json, rules.js
  geo/countries.json  generated country metadata
public/geo/world.json  generated, pre-projected map paths
scripts/build-geo.py   Natural Earth -> data files (stdlib Python)
server/
  index.js       Express + Socket.IO transport, health, timers
  match.js       lobby, allocation, phases, timers, reconnection
  engine/        world, orders, resolve, diplomacy, objectives, victory, ai, view
src/ui/          React client (map, lobby, command interface, panels)
tests/           node:test suites
docs/            rules and geography reference
```

## Rebuilding map data

```bash
# Natural Earth GeoJSON: github.com/nvkelso/natural-earth-vector  geojson/ne_50m_admin_0_countries.geojson
npm run geo -- /path/to/ne_50m_admin_0_countries.geojson
npm test
```
