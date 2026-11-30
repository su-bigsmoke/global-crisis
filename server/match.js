// Match lifecycle: lobby, player allocation, timers, reconnection and host handover.
// Transport-agnostic: index.js wires it to Socket.IO; tests drive it directly.
import { randomUUID, randomBytes } from 'node:crypto';
import {
  ALLIANCES, NETWORKS, ORG_IDS, MAX_PLAYERS, MIN_PLAYERS, MAX_PER_ORG, AP_PER_PLAYER,
  ORDER_SECONDS_DEFAULT, ORDER_SECONDS_MIN, ORDER_SECONDS_MAX, SUMMIT_SECONDS, epochOf, EPOCHS, TICK_SECONDS,
} from '../shared/rules.js';
import { advance as advanceOutbreak, tickFraction, roundSeconds, evolve, assignStrains } from './engine/outbreak.js';
import { STRAIN } from './data.js';
import { makeRng } from './engine/rng.js';
import { createWorld } from './engine/world.js';
import { dealObjectives } from './engine/objectives.js';
import { submitOrder, cancelOrder } from './engine/orders.js';
import { proposeTreaty, respondTreaty, denounceTreaty } from './engine/diplomacy.js';
import { resolveRound } from './engine/resolve.js';
import { aiOrders, aiConsiderTreaty } from './engine/ai.js';
import { addEvent } from './engine/events.js';
import { channelAllowed } from './engine/view.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const HOST_HANDOVER_MS = 30_000;
export const LOBBY_DROP_MS = 60_000;

export function makeCode() {
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

const cleanName = (s, fallback) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24) || fallback;

export class Match {
  constructor({ code, password, orderSeconds, aiFill = true, seed, now = () => Date.now() } = {}) {
    this.code = code || makeCode();
    this.password = password ? String(password).slice(0, 64) : null;
    this.now = now;
    this.seed = seed ?? (randomBytes(4).readUInt32LE(0));
    this.rng = makeRng(this.seed);
    this.settings = {
      orderSeconds: Math.max(ORDER_SECONDS_MIN, Math.min(ORDER_SECONDS_MAX, Number(orderSeconds) || ORDER_SECONDS_DEFAULT)),
      aiFill: !!aiFill,
    };
    this.phase = 'lobby';
    this.round = 1;
    this.epoch = 1;
    this.deadline = null;
    this.paused = false;
    this.players = [];
    this.hostId = null;
    this.world = null;
    this.orders = [];
    this.treaties = [];
    this.messages = [];
    this.events = [];
    this.reports = {};
    this.hostilities = {};
    this.modifiers = {};
    this.nextModifiers = {};
    this.history = { actions: [], breaches: [], collapses: [], recoveries: [], accusations: [], crisis: [] };
    this.outcome = null;
    this.strainChoice = {};   // network -> roster id, chosen in the lobby
    this.createdAt = now();
    this.lastActivity = now();
    addEvent(this, 'Crisis watch established. Delegations are assembling.');
  }

  // ------------------------------------------------------------------ players
  addPlayer(name) {
    if (this.phase !== 'lobby') throw new Error('This match has already started.');
    if (this.players.filter((p) => !p.isAI).length >= MAX_PLAYERS) throw new Error('This match is full.');
    const player = {
      id: `P${randomBytes(4).toString('hex')}`,
      token: randomUUID(),
      name: cleanName(name, 'Delegate'),
      org: null, preferred: null, role: null, isAI: false,
      connected: true, lastSeen: this.now(), ap: AP_PER_PLAYER, ready: false,
      secret: null, exposed: false, apPenalty: 0,
    };
    if (this.players.some((p) => p.name.toLowerCase() === player.name.toLowerCase())) {
      player.name = `${player.name.slice(0, 20)} ${this.players.length + 1}`;
    }
    this.players.push(player);
    if (!this.hostId) this.hostId = player.id;
    this.touch();
    return player;
  }

  byToken(token) { return this.players.find((p) => p.token && p.token === token); }
  byId(id) { return this.players.find((p) => p.id === id); }
  touch() { this.lastActivity = this.now(); }

  setConnected(player, connected) {
    player.connected = connected;
    player.lastSeen = this.now();
    if (connected && this.paused) this.resumeTimer();
  }

  leave(player) {
    if (this.phase === 'lobby') {
      this.players = this.players.filter((p) => p !== player);
      if (this.hostId === player.id) this.hostId = this.players.find((p) => !p.isAI)?.id ?? null;
    } else {
      player.connected = false;
    }
  }

  chooseOrg(player, org) {
    if (this.phase !== 'lobby') throw new Error('Delegations are locked after launch.');
    if (org && !ORG_IDS.includes(org)) throw new Error('Unknown organisation.');
    if (org && this.players.filter((p) => p !== player && p.preferred === org).length >= MAX_PER_ORG) {
      throw new Error('That organisation already has two delegates.');
    }
    player.preferred = org || null;
    this.touch();
  }

  /** A delegate who has picked a network chooses its parody strain in the lobby. */
  chooseStrain(player, kind) {
    if (this.phase !== 'lobby') throw new Error('Strains are fixed once the match starts.');
    if (!NETWORKS.includes(player.preferred)) throw new Error('Pick FTM or PLF first; only networks run strains.');
    if (!STRAIN[kind]) throw new Error('Unknown strain.');
    const other = NETWORKS.find((n) => n !== player.preferred);
    if (this.strainChoice[other] === kind) throw new Error(`${other} has already chosen that strain.`);
    this.strainChoice[player.preferred] = kind;
    this.touch();
  }

  updateSettings(player, { orderSeconds, aiFill }) {
    if (player.id !== this.hostId) throw new Error('Only the host can change settings.');
    if (this.phase !== 'lobby') throw new Error('Settings are locked after launch.');
    if (orderSeconds != null) {
      this.settings.orderSeconds = Math.max(ORDER_SECONDS_MIN, Math.min(ORDER_SECONDS_MAX, Number(orderSeconds) || ORDER_SECONDS_DEFAULT));
    }
    if (aiFill != null) this.settings.aiFill = !!aiFill;
  }

  /**
   * Allocation: delegates keep their chosen organisation. Others fill empty organisations in fixed order
   * (alliances first, then networks), then join alliances with a single delegate. At most two per organisation.
   * Organisations still empty receive an AI delegate when AI fill is on.
   */
  allocate() {
    const humans = this.players.filter((p) => !p.isAI);
    for (const p of humans) p.org = p.preferred;
    const count = (o) => humans.filter((p) => p.org === o).length;
    for (const p of humans.filter((x) => !x.org)) {
      const empty = ORG_IDS.find((o) => count(o) === 0);
      const target = empty || [...ALLIANCES, ...NETWORKS].filter((o) => count(o) < MAX_PER_ORG)
        .sort((a, b) => count(a) - count(b) || ORG_IDS.indexOf(a) - ORG_IDS.indexOf(b))[0];
      if (!target) throw new Error('No seats left.');
      p.org = target;
    }
    for (const o of ORG_IDS) {
      const members = humans.filter((p) => p.org === o);
      members.forEach((p, i) => { p.role = i === 0 ? 'Director' : 'Envoy'; });
      if (!members.length) {
        if (!this.settings.aiFill) throw new Error(`Nobody represents ${o}. Add players or enable AI delegates.`);
        this.players.push({
          id: `AI-${o}`, token: null, name: `${o} AI`, org: o, preferred: o, role: 'AI delegate', isAI: true,
          connected: true, lastSeen: this.now(), ap: AP_PER_PLAYER, ready: true, secret: null, exposed: false, apPenalty: 0,
        });
      }
    }
  }

  start(player) {
    if (player?.id !== this.hostId) throw new Error('Only the host can launch the match.');
    if (this.phase !== 'lobby') throw new Error('The match has already started.');
    const humans = this.players.filter((p) => !p.isAI).length;
    if (!this.settings.aiFill && humans < MIN_PLAYERS) throw new Error(`At least ${MIN_PLAYERS} players are needed without AI delegates.`);
    this.allocate();
    this.world = createWorld(this.rng);
    assignStrains(this, this.strainChoice);
    dealObjectives(this);
    addEvent(this, `The crisis begins. Epoch I — ${EPOCHS[0].name}. ${EPOCHS[0].summary}`, null, 'epoch');
    this.enterOrders();
    this.touch();
  }

  // ------------------------------------------------------------------ phases and timers
  enterOrders(fromSummit = false) {
    this.phase = 'orders';
    this.deadline = this.now() + this.settings.orderSeconds * 1000;
    if (!fromSummit) this.roundSeconds = roundSeconds(this, false);
    this.nextTickAt = this.now() + TICK_SECONDS * 1000;
    for (const p of this.players.filter((x) => x.isAI)) aiOrders(this, p);
  }

  enterSummit() {
    this.phase = 'summit';
    this.deadline = this.now() + SUMMIT_SECONDS * 1000;
    this.roundSeconds = roundSeconds(this, true);
    this.nextTickAt = this.now() + TICK_SECONDS * 1000;
    addEvent(this, `Diplomatic summit: ${SUMMIT_SECONDS} seconds for negotiation before orders open. Treaties signed now gain +2 reputation.`, null, 'epoch');
  }

  resolve() {
    resolveRound(this);
    this.deadline = null;
    if (this.phase === 'summit') this.enterSummit();
    else if (this.phase === 'orders') this.enterOrders();
    this.touch();
  }

  forceAdvance(player) {
    if (player?.id !== this.hostId) throw new Error('Only the host can advance the round.');
    this.advancePhase();
  }

  advancePhase() {
    if (this.phase === 'summit') { this.enterOrders(true); this.touch(); return; }
    if (this.phase === 'orders') this.resolve();
  }

  pauseTimer() {
    if (this.paused || !this.deadline) return;
    this.paused = true;
    this.remaining = Math.max(5000, this.deadline - this.now());
  }

  resumeTimer() {
    if (!this.paused) return;
    this.paused = false;
    this.deadline = this.now() + (this.remaining || 30_000);
    this.nextTickAt = this.now() + TICK_SECONDS * 1000;
  }

  setReady(player, ready) {
    if (this.phase !== 'orders' && this.phase !== 'summit') throw new Error('Nothing to confirm right now.');
    player.ready = !!ready;
    this.checkAllReady();
  }

  checkAllReady() {
    const humans = this.players.filter((p) => !p.isAI && p.connected);
    if (humans.length && humans.every((p) => p.ready)) {
      for (const p of humans) p.ready = false;
      this.advancePhase();
      return true;
    }
    return false;
  }

  /** Called about once a second. Returns true when state changed and views must be re-sent. */
  tick() {
    const now = this.now();
    let changed = false;
    const humans = this.players.filter((p) => !p.isAI);
    if (this.phase === 'lobby') {
      const before = this.players.length;
      this.players = this.players.filter((p) => p.connected || now - p.lastSeen < LOBBY_DROP_MS);
      if (this.players.length !== before) changed = true;
    }
    const host = this.byId(this.hostId);
    if (!host || (!host.connected && now - host.lastSeen > HOST_HANDOVER_MS)) {
      const next = humans.find((p) => p.connected && this.players.includes(p));
      if (next && next.id !== this.hostId) {
        this.hostId = next.id;
        addEvent(this, `${next.name} is now the host.`);
        changed = true;
      }
    }
    if (this.phase === 'orders' || this.phase === 'summit') {
      const anyone = humans.some((p) => p.connected);
      if (!anyone && !this.paused) { this.pauseTimer(); changed = true; }
      if (anyone && this.paused) { this.resumeTimer(); changed = true; }
      // The outbreak advances continuously between turns.
      if (!this.paused && this.world && this.nextTickAt && now >= this.nextTickAt) {
        const left = 1 - this.world.outbreak.progress;
        if (left > 0.0001) advanceOutbreak(this, Math.min(tickFraction(this), left));
        this.nextTickAt = now + TICK_SECONDS * 1000;
        changed = true;
      }
      if (!this.paused && this.deadline && now >= this.deadline) {
        this.advancePhase();
        changed = true;
      }
    }
    return changed;
  }

  // ------------------------------------------------------------------ actions, diplomacy and chat
  order(player, action, target) { this.touch(); return submitOrder(this, player, action, target); }
  cancel(player, id) { this.touch(); cancelOrder(this, player, id); }

  propose(player, terms) {
    const t = proposeTreaty(this, player, terms);
    aiConsiderTreaty(this, t);
    this.touch();
    return t;
  }

  evolve(player, trait) { this.touch(); return evolve(this, player, trait); }

  respond(player, id, accept) { this.touch(); return respondTreaty(this, player, id, accept); }
  denounce(player, id) { this.touch(); denounceTreaty(this, player, id); }

  chat(player, channel, text) {
    const ch = String(channel || 'global');
    if (!channelAllowed(player, ch)) throw new Error('You cannot post in that channel.');
    const body = String(text || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 400);
    if (!body) throw new Error('Message is empty.');
    const msg = { id: randomBytes(5).toString('hex'), channel: ch, from: player.id, name: player.name, org: player.org,
      text: body, round: this.round, at: this.now() };
    this.messages.push(msg);
    if (this.messages.length > 500) this.messages.splice(0, this.messages.length - 500);
    this.touch();
    return msg;
  }
}

export { epochOf };
