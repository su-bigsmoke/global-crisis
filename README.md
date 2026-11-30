# GLOBAL CRISIS — Prototype v0.1

A browser-based, real-time multiplayer geopolitical strategy prototype. It uses fictional organisations and abstract threat-pressure mechanics.

## Included

- Six organisations: WATO, EAC, SCC, CEC, FTM and PLF.
- 22 connected fictional territories, including Ember Isles as the central hub territory.
- Private match creation and join-by-code lobby.
- Up to 10 players; six human players are required to launch. Each organisation accepts up to two players.
- Server-authoritative action points and territory actions.
- Public chat, treaty proposals and treaty acceptance/rejection.
- 12-round match progression, four epochs and a simple final organisation score.
- Docker deployment suitable for Coolify.

## Run locally

Requirements: Node.js 20+ (Node 22 recommended).

```bash
npm install
npm run dev
```

Open http://localhost:5173. Vite proxies the Socket.IO websocket connection to the Node server on port 3000. For a production-like local test, use `npm run build && npm start` and open http://localhost:3000.

## Deploy on Coolify from a private GitHub repository

1. Create a new **private** GitHub repository, for example `global-crisis`.
2. Upload/push the contents of this folder to the repository root (the Dockerfile must be at the repository root).
3. In Coolify, create a new resource from your GitHub App / private repository.
4. Select the repository and branch (usually `main`).
5. Choose **Dockerfile** as the build pack / deployment method.
6. Set the exposed/container port to `3000`.
7. Set the domain you want to use, with HTTPS enabled by Coolify.
8. Deploy. No database or environment secrets are required for this prototype.
9. Verify `https://YOUR-DOMAIN/health` returns `{"ok":true,"service":"global-crisis","version":"0.1.0"}`.

### Important prototype limitation

This version keeps one match in server memory. It is suitable for a private playtest on one server instance, not production-scale public matchmaking. Restarting/redeploying the container resets the match. Do not run multiple replicas because each process would have separate match state. Private chat is currently a team-scoped message channel, not end-to-end encrypted. Treat this as a playtest build, not a secure communications product.

## Current rules in this prototype

- Six organisations are available; each can have up to two players.
- The match launches with six or more players, provided everyone has selected an organisation.
- Each player receives two action points per round.
- Defence organisations can investigate, stabilise and fortify territories.
- Network organisations can apply abstract influence pressure or organise.
- The host resolves rounds. The game ends after round 12.
- The final score is a simple territory-condition score. It is a placeholder for later collective/team/individual victory rules.

## Next recommended development steps

1. Add private match lobby roster controls and host reassignment on disconnect.
2. Implement proper hidden/secret treaty visibility and individual objective cards.
3. Improve team capacity and AI fill behaviour.
4. Replace placeholder scoring with explicit collective, organisation and individual victory logic.
5. Add durable storage only after playtesting confirms the rules.
