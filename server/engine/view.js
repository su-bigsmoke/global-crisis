// Per-player projection of match state. Nothing secret leaves the server unless this viewer may see it.
import { ALLIANCES, NETWORKS, ORG_IDS, EPOCHS, TICK_SECONDS } from '../../shared/rules.js';
import { countriesInfected, strainShare, POP, WORLD_POP } from './outbreak.js';
import { STRAIN } from '../data.js';
import { canSeeTreaty, activeTreaties, partnerOf, publicRelations } from './diplomacy.js';
import { visibleEvents } from './events.js';
import { ORG_OBJECTIVES } from './objectives.js';
import { apUsed } from './orders.js';
import { crisisIndex, orgScores, globalOutcome } from './victory.js';
import { suggestions } from './ai.js';
import { canSeeTeam } from './teams.js';
import { runningOps } from './orders.js';
import { CP_MAX, CP_REGEN_SECONDS } from '../../shared/rules.js';
import { worldEventsView } from './worldevents.js';
import { missionsView } from './missions.js';

export const channelAllowed = (player, channel) => {
  if (channel === 'global') return true;
  if (!player?.org) return false;
  if (channel === `org:${player.org}`) return true;
  if (channel.startsWith('pair:')) {
    const [a, b] = channel.slice(5).split('|');
    return ORG_IDS.includes(a) && ORG_IDS.includes(b) && a !== b && (a === player.org || b === player.org);
  }
  return false;
};

export const pairChannel = (a, b) => `pair:${[a, b].sort().join('|')}`;

function publicPlayer(p, match) {
  return {
    id: p.id, name: p.name, org: p.org, role: p.role, isAI: !!p.isAI, connected: !!p.connected, persona: p.persona ?? null,
    ready: !!p.ready, exposed: !!p.exposed, isHost: p.id === match.hostId,
    preferred: match.phase === 'lobby' ? p.preferred ?? null : null,
  };
}

export function lobbyView(match) {
  return {
    code: match.code, phase: match.phase, hasPassword: !!match.password,
    players: match.players.filter((p) => !p.isAI).length,
  };
}

export function playerView(match, player) {
  const w = match.world;
  const org = player.org;
  const isNet = NETWORKS.includes(org);
  const base = {
    code: match.code,
    phase: match.phase,
    round: match.round,
    epoch: match.epoch,
    epochName: EPOCHS[match.epoch - 1]?.name,
    deadline: match.deadline,
    paused: !!match.paused,
    serverNow: match.now ? match.now() : Date.now(),
    settings: { orderSeconds: match.settings.orderSeconds, aiFill: match.settings.aiFill, hasPassword: !!match.password, speed: match.settings.speed,
      mode: match.settings.mode, difficulty: match.settings.difficulty, cycles: match.totalCycles ?? 12, ceasefires: match.ceasefireCycles ?? [4, 7, 10] },
    clock: {
      cycleEndsAt: match.cycleEndsAt ?? null, ceasefireEndsAt: match.phase === 'ceasefire' ? match.ceasefireEndsAt : null,
      cycleSeconds: match.cycleSeconds ?? null, pausedBy: match.paused ? match.pausedBy : null,
      pausedAt: match.paused ? match.pausedAt : null,
      // Operations, teams, command points and the cycle clock stand still from this moment (ceasefire or pause).
      frozenAt: match.phase === 'ceasefire' ? match.ceasefireStartedAt ?? null : match.paused ? match.pausedAt : null,
    },
    hostId: match.hostId,
    players: match.players.map((p) => publicPlayer(p, match)),
    you: {
      id: player.id, name: player.name, org, preferred: player.preferred ?? null, role: player.role, ap: player.ap,
      apUsed: apUsed(match, player.id), ready: !!player.ready, exposed: !!player.exposed,
      cp: Math.round((player.cp ?? 0) * 1000) / 1000, cpMax: player.cpMax ?? CP_MAX, cpSeconds: match.world ? match.cpSeconds : CP_REGEN_SECONDS,
      cpRate: player.org && match.world?.orgs[player.org]?.emergency ? 0.5 : 1, running: match.ops ? runningOps(match, player.id).length : 0,
      objective: player.secret?.objective ?? null,
      doubleAgent: player.secret?.doubleAgent ?? null,
    },
    messages: match.messages.filter((m) => channelAllowed(player, m.channel)).slice(-150),
    strainChoice: match.phase === 'lobby' ? match.strainChoice : undefined,
  };
  if (!w) return base;

  // Intelligence available to this viewer (own plus intelligence-sharing partners).
  const sharers = org && !isNet ? [org, ...activeTreaties(match, org, 'intel-sharing').map((t) => partnerOf(t, org)).filter((o) => ALLIANCES.includes(o))] : [];
  const regions = {};
  for (const [id, r] of Object.entries(w.regions)) {
    const intel = sharers.length ? Math.max(...sharers.map((a) => r.intel[a] || 0)) : 0;
    let cells = null;
    if (isNet) {
      cells = { [org]: r.cells[org] };
      if (r.cells[org] > 0) for (const n of NETWORKS) cells[n] = r.cells[n];
    } else if (intel >= 50) {
      cells = Object.fromEntries(NETWORKS.map((n) => [n, r.cells[n]]));
    }
    regions[id] = {
      id, stability: Math.round(r.stability), infra: Math.round(r.infra), pressure: Math.round(r.pressure), confidence: Math.round(r.confidence),
      collapsed: r.collapsed, recovery: r.recovery, controller: r.controller, contested: r.contested,
      controlShare: r.controlShare, value: r.value, intel, cells, puppet: r.puppet ?? null,
    };
  }
  const orgs = {};
  for (const id of ORG_IDS) {
    const o = w.orgs[id];
    const own = id === org;
    orgs[id] = {
      id, reputation: o.reputation, research: ALLIANCES.includes(id) ? o.research : undefined,
      emergency: o.emergency, breaches: o.breaches,
      controlled: Object.values(w.regions).filter((r) => r.controller === id).length,
      funds: own ? o.funds : null,
      exposure: own ? Math.round(o.exposure) : null,
      objective: { text: ORG_OBJECTIVES[id].text, progress: Math.round(100 * ORG_OBJECTIVES[id].progress(w)) },
      members: match.players.filter((p) => p.org === id).map((p) => p.id),
    };
  }
  const t = match.now ? match.now() : Date.now();
  const PUBLIC_OPS = new Set(['aid', 'stabilise', 'develop', 'quarantine', 'lift', 'research', 'recover']);
  const opView = (o) => ({ id: o.id, org: o.org, playerId: o.playerId, action: o.action, target: o.target, region: o.region,
    startAt: o.startAt, endAt: o.endAt, done: o.done, cancelled: !!o.cancelled, ap: o.ap, funds: o.funds });
  const orders = (match.ops ?? []).filter((o) => o.org === org && !o.done).map(opView);
  const ops = (match.ops ?? []).filter((o) => (!o.done || t - (o.completedAt ?? 0) < 8000)
    && (o.org === org || (PUBLIC_OPS.has(o.action) && ALLIANCES.includes(o.org)))).map(opView);
  const teams = (w.teams ?? []).filter((tm) => canSeeTeam(match, tm, org)).map((tm) => ({
    id: tm.id, org: tm.org, kind: tm.kind, label: tm.label, icon: tm.icon, region: tm.region, dest: tm.dest,
    path: tm.path ? [...tm.path] : null, departAt: tm.departAt, arriveAt: tm.arriveAt, mine: tm.org === org,
  }));
  const flashpoints = (match.flashpoints ?? []).filter((f) => f.status === 'open' || t - (f.resolvedAt ?? f.expiresAt) < 20000).map((f) => ({ ...f }));

  // Live standing: your own score, breakdown and rank (other organisations' scores stay private).
  let standing = null;
  if (org) {
    const scores = orgScores(match, globalOutcome(w, false));
    const rank = 1 + ORG_IDS.filter((o) => scores[o].total > scores[org].total).length;
    standing = { score: scores[org].total, parts: scores[org].parts, rank, of: ORG_IDS.length };
    // What moved your score last cycle.
    const hist = match.history.scores ?? [];
    const last = hist[hist.length - 1];
    const prev = hist[hist.length - 2];
    if (last) {
      const a = last.scores[org];
      const b = prev?.scores[org];
      standing.lastCycle = { round: last.round, delta: Math.round((a.total - (b?.total ?? 0)) * 10) / 10,
        parts: Object.fromEntries(Object.keys(a.parts).map((k) => [k, Math.round((a.parts[k] - (b?.parts[k] ?? 0)) * 10) / 10]).filter(([, v]) => Math.abs(v) >= 0.5)) };
    }
    // The race: every organisation's score. Hidden networks only show a rough figure.
    standing.race = ORG_IDS.map((o) => {
      const hidden = NETWORKS.includes(o) && o !== org;
      return { org: o, score: hidden ? Math.round(scores[o].total / 5) * 5 : scores[o].total, approx: hidden, me: o === org };
    }).sort((x, y) => y.score - x.score);
  }

  // Outbreak: a strain is visible to its own network and to everyone once detected.
  const ob = w.outbreak;
  const visible = NETWORKS.filter((n) => n === org || ob.strains[n].detectedRound);
  const infection = {};
  for (const [id, row] of Object.entries(ob.infection)) {
    const vals = NETWORKS.map((n) => (visible.includes(n) ? Math.round(row[n] * 10) / 10 : null));
    if (vals.some((v) => v)) infection[id] = vals;
  }
  let visibleInfection = 0;
  for (const [id, row] of Object.entries(ob.infection)) {
    visibleInfection += visible.reduce((s, n) => s + row[n], 0) * (POP[id] || 0);
  }
  visibleInfection = Math.round((visibleInfection / WORLD_POP) * 10) / 10;
  const strains = {};
  for (const n of NETWORKS) {
    const s = ob.strains[n];
    if (!visible.includes(n)) { strains[n] = { network: n, hidden: true, seeded: s.seeded && n === org }; continue; }
    strains[n] = {
      network: n, name: s.name, kind: s.kind, parodyOf: STRAIN[s.kind]?.parodyOf, era: STRAIN[s.kind]?.era,
      blurb: STRAIN[s.kind]?.blurb, quirk: STRAIN[s.kind]?.quirk, traits: s.traits, seeded: s.seeded,
      ep: n === org ? Math.floor(s.ep) : null,
      origin: n === org || s.detectedRound ? s.origin : null,
      detectedRound: s.detectedRound, detectedBy: s.detectedBy,
      cure: Math.round(s.cure * 10) / 10, cureCredit: Object.fromEntries(Object.entries(s.cureCredit).map(([k, v]) => [k, Math.round(v)])),
      cured: s.cured, curedRound: s.curedRound, eradicated: s.eradicated, variants: s.variants ?? 0,
      rollout: s.cured ? Object.fromEntries(Object.entries(s.rollout ?? {}).map(([k, v]) => [k, Math.round(v)])) : null,
      countries: countriesInfected(ob, n), share: Math.round(strainShare(ob, n) * 10) / 10,
    };
  }
  return {
    ...base,
    world: {
      regions,
      influence: w.influence,
      alignment: w.alignment,
      orgs,
      crisis: { ...crisisIndex(w), infection: visibleInfection },
      crisisHistory: match.history.crisis.map((h) => ({ round: h.round, index: h.index, collapsed: h.collapsed })),
      relations: publicRelations(match),
      outbreak: {
        strains, infection, quarantine: ob.quarantine, progress: ob.progress,
        tickSeconds: TICK_SECONDS, columns: NETWORKS,
        feed: ob.feed.filter((e) => visible.includes(e.strain)).slice(-30),
        flights: (ob.flights || []).filter((e) => visible.includes(e.strain)).slice(-10),
      },
    },
    orders,
    ops,
    teams,
    flashpoints,
    worldEvents: match.world ? worldEventsView(match, player) : [],
    treaties: match.treaties.filter((t) => canSeeTreaty(match, t, org)).map((t) => ({
      ...t, known: !t.parties.includes(org) && t.visibility === 'secret',
    })),
    events: visibleEvents(match, org).slice(-80),
    reports: (match.reports[org] || []).slice(-40),
    outcome: match.outcome ?? null,
    standing,
    missions: org && match.world ? missionsView(match, org) : [],
    missionLog: org ? (match.missionLog ?? []).filter((x) => x.org === org).slice(-6) : [],
    suggestions: suggestions(match, player, 3, 'neutral'),
    suggestionsByStance: {
      aggressive: suggestions(match, player, 3, 'aggressive'),
      neutral: suggestions(match, player, 3, 'neutral'),
      defensive: suggestions(match, player, 3, 'defensive'),
    },
  };
}
