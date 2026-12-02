// Match lifecycle: lobby, player allocation, timers, reconnection and host handover.
// Transport-agnostic: index.js wires it to Socket.IO; tests drive it directly.
import { randomUUID, randomBytes } from 'node:crypto';
import {
  ALLIANCES, NETWORKS, ORG_IDS, MAX_PLAYERS, MIN_PLAYERS, MAX_PER_ORG, AP_PER_PLAYER,
  ORDER_SECONDS_DEFAULT, ORDER_SECONDS_MIN, ORDER_SECONDS_MAX, epochOf, EPOCHS, TICK_SECONDS,
  CYCLE_SECONDS, CP_MAX, CP_START, CP_REGEN_SECONDS, CEASEFIRE_SECONDS,
} from '../shared/rules.js';
import { advance as advanceOutbreak, tickFraction, evolve, assignStrains } from './engine/outbreak.js';
import { STRAIN } from './data.js';
import { makeRng } from './engine/rng.js';
import { createWorld } from './engine/world.js';
import { dealObjectives } from './engine/objectives.js';
import { startOp, cancelOp } from './engine/orders.js';
import { proposeTreaty, respondTreaty, denounceTreaty } from './engine/diplomacy.js';
import { applyOps, endCycle } from './engine/resolve.js';
import { aiAct, aiConsiderTreaty } from './engine/ai.js';
import { createTeams, teamsTick, moveTeam } from './engine/teams.js';
import { flashpointTick, scheduleNext, answer as answerFlashpoint } from './engine/flashpoints.js';
import { addEvent } from './engine/events.js';
import { nameAI, personaTick } from './engine/personas.js';
import { dealMissions, missionsTick } from './engine/missions.js';
import { scheduleWorldEvent, worldEventsTick, decide as decideWorldEvent } from './engine/worldevents.js';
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
  constructor({ code, password, orderSeconds, aiFill = true, seed, speed, now = () => Date.now() } = {}) {
    this.code = code || makeCode();
    this.password = password ? String(password).slice(0, 64) : null;
    this.now = now;
    this.seed = seed ?? (randomBytes(4).readUInt32LE(0));
    this.rng = makeRng(this.seed);
    this.settings = {
      orderSeconds: Math.max(ORDER_SECONDS_MIN, Math.min(ORDER_SECONDS_MAX, Number(orderSeconds) || ORDER_SECONDS_DEFAULT)),
      aiFill: !!aiFill,
      speed: 'normal',
      mode: 'full',        // 'full' (12 cycles) or 'skirmish' (8 cycles)
      difficulty: 'normal', // AI rivals: easy, normal, hard
    };
    if (speed === 'fast') this.settings.speed = 'fast';
    this.phase = 'lobby';
    this.round = 1;
    this.epoch = 1;
    this.deadline = null;
    this.paused = false;
    this.players = [];
    this.hostId = null;
    this.world = null;
    this.orders = [];     // legacy; operations live in this.ops
    this.ops = [];
    this.flashpoints = [];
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

  updateSettings(player, { orderSeconds, aiFill, speed, mode, difficulty }) {
    if (player.id !== this.hostId) throw new Error('Only the host can change settings.');
    if (this.phase !== 'lobby') throw new Error('Settings are locked after launch.');
    if (orderSeconds != null) {
      this.settings.orderSeconds = Math.max(ORDER_SECONDS_MIN, Math.min(ORDER_SECONDS_MAX, Number(orderSeconds) || ORDER_SECONDS_DEFAULT));
    }
    if (aiFill != null) this.settings.aiFill = !!aiFill;
    if (speed === 'normal' || speed === 'fast') this.settings.speed = speed;
    if (mode === 'full' || mode === 'skirmish') this.settings.mode = mode;
    if (['easy', 'normal', 'hard'].includes(difficulty)) this.settings.difficulty = difficulty;
  }

  /** Match length and ceasefire schedule for the chosen mode. */
  get totalCycles() { return this.settings.mode === 'skirmish' ? 8 : 12; }
  get ceasefireCycles() { return this.settings.mode === 'skirmish' ? [3, 6] : [4, 7, 10]; }
  /** AI strength: seconds between AI actions and command-point speed. */
  get aiTuning() {
    return { easy: { every: [7000, 4000], cp: 0.75 }, normal: { every: [4000, 3000], cp: 1 }, hard: { every: [2800, 1800], cp: 1.3 } }[this.settings.difficulty] ?? { every: [4000, 3000], cp: 1 };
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
    this.cycleSeconds = CYCLE_SECONDS[this.settings.speed] ?? CYCLE_SECONDS.normal;
    this.roundSeconds = this.cycleSeconds;
    this.world = createWorld(this.rng);
    createTeams(this.world);
    assignStrains(this, this.strainChoice);
    dealObjectives(this);
    const t = this.now();
    for (const p of this.players) { p.cp = CP_START; p.cpMax = CP_MAX; p.ap = CP_MAX; p.nextAiAt = t + 2000 + this.rng.int(0, 3000); }
    nameAI(this);
    this.startedAt = t;
    this.phase = 'live';
    this.cycleEndsAt = t + this.cycleSeconds * 1000;
    this.deadline = this.cycleEndsAt;
    this.lastTickAt = t;
    this.nextTickAt = t + TICK_SECONDS * 1000;
    scheduleNext(this);
    scheduleWorldEvent(this);
    dealMissions(this);
    addEvent(this, `The crisis begins. Epoch I — ${EPOCHS[0].name}. ${EPOCHS[0].summary}`, null, 'epoch');
    this.touch();
  }

  // ------------------------------------------------------------------ real-time loop
  /** Seconds for one command point at this speed. */
  get cpSeconds() { return CP_REGEN_SECONDS * (this.cycleSeconds / CYCLE_SECONDS.normal); }

  /** Push every running timer forward (after a ceasefire or a pause). */
  shiftTimes(ms) {
    for (const o of this.ops) if (!o.done) { o.startAt += ms; o.endAt += ms; }
    for (const t of this.world?.teams ?? []) if (t.dest) { t.departAt += ms; t.arriveAt += ms; }
    for (const f of this.flashpoints) if (f.status === 'open') { f.createdAt += ms; f.expiresAt += ms; }
    for (const e of this.worldEvents ?? []) if (e.status === 'open') { e.createdAt += ms; e.endsAt += ms; }
    for (const k of ['cycleEndsAt', 'nextFlashAt', 'nextTickAt', 'nextWorldEventAt']) if (this[k]) this[k] += ms;
    for (const p of this.players) if (p.nextAiAt) p.nextAiAt += ms;
    const st = this.world?.status;
    if (st) {
      for (const r of Object.values(st.concealed)) for (const k of Object.keys(r)) r[k] += ms;
      for (const k of Object.keys(st.countered)) st.countered[k] += ms;
    }
    this.deadline = this.phase === 'ceasefire' ? this.ceasefireEndsAt : this.cycleEndsAt;
  }

  pause(by) {
    if (this.paused || this.phase === 'lobby' || this.phase === 'finished') return;
    this.paused = true;
    this.pausedBy = by ?? null;
    this.pausedAt = this.now();
  }

  unpause() {
    if (!this.paused) return;
    const ms = this.now() - this.pausedAt;
    this.paused = false;
    this.pausedBy = null;
    if (this.phase === 'ceasefire') { this.ceasefireEndsAt += ms; this.ceasefireStartedAt += ms; }
    else this.shiftTimes(ms);
    this.lastTickAt = this.now();
  }

  togglePause(player) {
    if (player?.id !== this.hostId) throw new Error('Only the host can pause.');
    if (this.paused) this.unpause(); else this.pause('host');
  }

  /** Land every finished operation (in completion order). */
  completeOps(force = false) {
    const t = this.now();
    const due = this.ops.filter((o) => !o.done && (force || o.endAt <= t)).sort((a, b) => a.endAt - b.endAt);
    for (const op of due) {
      op.done = true;
      op.completedAt = t;
      applyOps(this, [op]);
      if (op.region) answerFlashpoint(this, { org: op.org, region: op.region, action: op.action });
    }
    if (this.ops.length > 400) this.ops = this.ops.filter((o) => !o.done || t - o.completedAt < 60_000);
    return due.length > 0;
  }

  /** End the current cycle. Running operations carry over unless `land` (host skip / tests) lands them first. */
  endCycleNow(land = false) {
    if (land) this.completeOps(true);
    endCycle(this);
    const t = this.now();
    if (this.phase === 'ceasefire') {
      // Time stops for operations, teams and the outbreak; endCeasefire() shifts every timer forward.
      this.ceasefireStartedAt = t;
      this.ceasefireEndsAt = t + CEASEFIRE_SECONDS * 1000;
      this.cycleEndsAt = t + this.cycleSeconds * 1000;
      this.deadline = this.ceasefireEndsAt;
      addEvent(this, `Ceasefire: ${CEASEFIRE_SECONDS} seconds of diplomacy. Operations and the outbreak are frozen. Treaties signed now give +2 reputation.`, null, 'epoch');
    } else if (this.phase === 'live') {
      this.cycleEndsAt = t + this.cycleSeconds * 1000;
      this.deadline = this.cycleEndsAt;
    }
    this.touch();
  }

  endCeasefire() {
    const ms = Math.max(0, this.now() - (this.ceasefireStartedAt ?? this.now()));
    this.phase = 'live';
    this.shiftTimes(ms);
    this.lastTickAt = this.now();
    this.deadline = this.cycleEndsAt;
  }

  /** Dev/test helper and host "skip": end a ceasefire, or end the current cycle. */
  advancePhase() {
    if (this.phase === 'ceasefire') {
      this.endCeasefire();
      return;
    }
    if (this.phase === 'live') this.endCycleNow(true);
  }

  forceAdvance(player) {
    if (player?.id !== this.hostId) throw new Error('Only the host can skip ahead.');
    this.advancePhase();
  }

  // Kept for compatibility: there is no "ready" in real time.
  setReady() {}
  pauseTimer() { this.pause('away'); }
  resumeTimer() { this.unpause(); }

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
    if (this.phase !== 'live' && this.phase !== 'ceasefire') return changed;
    const anyone = humans.some((p) => p.connected);
    if (!anyone && !this.paused) { this.pause('away'); return true; }
    if (anyone && this.paused && this.pausedBy === 'away') { this.unpause(); changed = true; }
    if (this.paused) { this.lastTickAt = now; return changed; }

    if (this.phase === 'ceasefire') {
      this.lastTickAt = now;
      if (now >= this.ceasefireEndsAt) { this.endCeasefire(); changed = true; }
      return changed;
    }

    const dt = Math.min(10, Math.max(0, (now - (this.lastTickAt ?? now)) / 1000));
    this.lastTickAt = now;
    // Command points refill (half speed in emergency administration).
    for (const p of this.players) {
      if (!p.org) continue;
      const rate = (this.world.orgs[p.org]?.emergency ? 0.5 : 1) * (p.isAI ? this.aiTuning.cp : 1) / this.cpSeconds;
      p.cp = Math.min(p.cpMax ?? CP_MAX, (p.cp ?? 0) + dt * rate);
    }
    if (this.completeOps()) changed = true;
    for (const team of teamsTick(this, dt)) {
      answerFlashpoint(this, { org: team.org, region: team.region, teamKind: team.kind });
      changed = true;
    }
    if (this.nextTickAt && now >= this.nextTickAt) {
      const left = 1 - this.world.outbreak.progress;
      if (left > 0.0001) advanceOutbreak(this, Math.min(tickFraction(this), left));
      this.nextTickAt = now + TICK_SECONDS * 1000;
      changed = true;
    }
    if (flashpointTick(this)) changed = true;
    if (worldEventsTick(this)) changed = true;
    // AI delegates act continuously.
    for (const p of this.players) {
      if (!p.isAI || now < (p.nextAiAt ?? 0)) continue;
      const [base, spread] = this.aiTuning.every;
      p.nextAiAt = now + base + this.rng.int(0, spread);
      if (aiAct(this, p)) changed = true;
    }
    if (personaTick(this)) changed = true;
    if (missionsTick(this)) changed = true;
    if (now >= this.cycleEndsAt) { this.endCycleNow(); changed = true; }
    return changed;
  }

  // ------------------------------------------------------------------ actions, diplomacy and chat
  order(player, action, target) { this.touch(); return startOp(this, player, action, target); }
  cancel(player, id) { this.touch(); cancelOp(this, player, id); }
  move(player, teamId, region) { this.touch(); return moveTeam(this, player, teamId, region); }
  decide(player, eventId, option) {
    if (this.phase === 'finished') throw new Error('The match is over.');
    this.touch();
    return decideWorldEvent(this, player, eventId, option);
  }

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
