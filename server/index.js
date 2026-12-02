// HTTP + Socket.IO entry point. Authoritative server: clients only send intents.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { VERSION } from '../shared/rules.js';
import { Match } from './match.js';
import { playerView, lobbyView } from './engine/view.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const MAX_MATCHES = Number(process.env.MAX_MATCHES) || 50;
const IDLE_MS = 30 * 60 * 1000;

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 25000, pingTimeout: 20000, maxHttpBufferSize: 64 * 1024 });

/** code -> Match */
const matches = new Map();
const pending = new Set();

function broadcast(match) {
  if (pending.has(match.code)) return;
  pending.add(match.code);
  setImmediate(() => {
    pending.delete(match.code);
    for (const s of io.sockets.adapter.rooms.get(match.code) ?? []) {
      const sock = io.sockets.sockets.get(s);
      const player = sock && match.byId(sock.data.playerId);
      if (player) sock.emit('view', playerView(match, player));
    }
  });
}

function attach(socket, match, player) {
  for (const room of socket.rooms) if (room !== socket.id) socket.leave(room);
  socket.data.code = match.code;
  socket.data.playerId = player.id;
  socket.join(match.code);
  match.setConnected(player, true);
}

function context(socket) {
  const match = matches.get(socket.data.code);
  const player = match?.byId(socket.data.playerId);
  if (!match || !player) throw new Error('You are not in a match.');
  return { match, player };
}

io.on('connection', (socket) => {
  // Simple rate limit: 40 events per 10 seconds per connection.
  let budget = 40;
  const refill = setInterval(() => { budget = 40; }, 10_000);

  const on = (event, fn) => socket.on(event, (payload, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    if (--budget < 0) { reply({ error: 'Too many requests. Slow down.' }); return; }
    try {
      const result = fn(payload && typeof payload === 'object' ? payload : {});
      reply({ ok: true, ...(result || {}) });
    } catch (e) {
      reply({ error: e?.message || 'Request failed.' });
    }
  });

  on('create', ({ name, password, orderSeconds, aiFill, mode }) => {
    if (matches.size >= MAX_MATCHES) throw new Error('The server is at capacity. Try again later.');
    let match;
    do { match = new Match({ password, orderSeconds, aiFill: aiFill !== false }); } while (matches.has(match.code));
    if (mode === 'skirmish') match.settings.mode = 'skirmish';
    matches.set(match.code, match);
    const player = match.addPlayer(name);
    attach(socket, match, player);
    broadcast(match);
    return { code: match.code, token: player.token };
  });

  on('peek', ({ code }) => {
    const match = matches.get(String(code || '').toUpperCase());
    if (!match) throw new Error('Match code not found.');
    return { match: lobbyView(match) };
  });

  on('join', ({ code, name, password }) => {
    const match = matches.get(String(code || '').trim().toUpperCase());
    if (!match) throw new Error('Match code not found.');
    if (match.password && String(password || '') !== match.password) throw new Error('Incorrect match password.');
    const player = match.addPlayer(name);
    attach(socket, match, player);
    broadcast(match);
    return { code: match.code, token: player.token };
  });

  on('resume', ({ code, token }) => {
    const match = matches.get(String(code || '').toUpperCase());
    const player = match?.byToken(String(token || ''));
    if (!player) throw new Error('Session expired.');
    attach(socket, match, player);
    broadcast(match);
    return { code: match.code };
  });

  on('leave', () => {
    const { match, player } = context(socket);
    match.leave(player);
    socket.leave(match.code);
    socket.data.code = null;
    socket.data.playerId = null;
    broadcast(match);
  });

  const act = (event, fn) => on(event, (p) => {
    const { match, player } = context(socket);
    const result = fn(match, player, p);
    broadcast(match);
    return result;
  });

  act('chooseOrg', (m, pl, { org }) => m.chooseOrg(pl, org));
  act('chooseStrain', (m, pl, { kind }) => m.chooseStrain(pl, kind));
  act('settings', (m, pl, s) => m.updateSettings(pl, s));
  act('start', (m, pl) => m.start(pl));
  act('order', (m, pl, { action, target }) => ({ order: m.order(pl, action, target) }));
  act('cancelOrder', (m, pl, { id }) => m.cancel(pl, id));
  act('ready', (m, pl, { ready }) => m.setReady(pl, ready));
  act('advance', (m, pl) => m.forceAdvance(pl));
  act('propose', (m, pl, terms) => ({ treaty: m.propose(pl, terms) }));
  act('respond', (m, pl, { id, accept }) => m.respond(pl, id, accept));
  act('denounce', (m, pl, { id }) => m.denounce(pl, id));
  act('chat', (m, pl, { channel, text }) => { m.chat(pl, channel, text); });
  act('evolve', (m, pl, { trait }) => { m.evolve(pl, trait); });
  act('move', (m, pl, { team, region }) => { m.move(pl, team, region); });
  act('pause', (m, pl) => { m.togglePause(pl); });
  act('decide', (m, pl, { id, option }) => { m.decide(pl, String(id), String(option)); });

  socket.on('disconnect', () => {
    clearInterval(refill);
    const match = matches.get(socket.data.code);
    const player = match?.byId(socket.data.playerId);
    if (!player) return;
    const stillHere = [...(io.sockets.adapter.rooms.get(match.code) ?? [])]
      .some((id) => io.sockets.sockets.get(id)?.data.playerId === player.id);
    if (!stillHere) {
      match.setConnected(player, false);
      broadcast(match);
    }
  });
});

// Timers, host handover and cleanup.
const ticker = setInterval(() => {
  const now = Date.now();
  for (const [code, match] of matches) {
    try {
      if (match.tick()) broadcast(match);
    } catch (e) {
      console.error(`tick failed for ${code}:`, e);
    }
    const anyone = match.players.some((p) => !p.isAI && p.connected);
    if (!anyone && now - match.lastActivity > IDLE_MS) matches.delete(code);
    if (match.phase === 'finished' && now - match.lastActivity > IDLE_MS) matches.delete(code);
  }
}, 1000);

app.get('/health', (req, res) => res.json({ ok: true, service: 'global-crisis', version: VERSION, matches: matches.size }));
app.use(express.static(path.join(ROOT, 'dist'), { maxAge: '1h', index: false }));
app.get(/.*/, (req, res) => res.sendFile(path.join(ROOT, 'dist', 'index.html')));

server.listen(PORT, '0.0.0.0', () => console.log(`GLOBAL CRISIS ${VERSION} listening on ${PORT}`));

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  clearInterval(ticker);
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
