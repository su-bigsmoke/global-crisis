// Per-player projection of match state. Nothing secret leaves the server unless this viewer may see it.
import { ALLIANCES, NETWORKS, ORG_IDS, COUNTERMEASURE_RESEARCH, EPOCHS } from '../../shared/rules.js';
import { canSeeTreaty, activeTreaties, partnerOf, publicRelations } from './diplomacy.js';
import { visibleEvents } from './events.js';
import { ORG_OBJECTIVES } from './objectives.js';
import { apUsed } from './orders.js';
import { crisisIndex } from './victory.js';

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
    id: p.id, name: p.name, org: p.org, role: p.role, isAI: !!p.isAI, connected: !!p.connected,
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
    serverNow: Date.now(),
    settings: { orderSeconds: match.settings.orderSeconds, aiFill: match.settings.aiFill, hasPassword: !!match.password },
    hostId: match.hostId,
    players: match.players.map((p) => publicPlayer(p, match)),
    you: {
      id: player.id, name: player.name, org, preferred: player.preferred ?? null, role: player.role, ap: player.ap,
      apUsed: apUsed(match, player.id), ready: !!player.ready, exposed: !!player.exposed,
      objective: player.secret?.objective ?? null,
      doubleAgent: player.secret?.doubleAgent ?? null,
    },
    messages: match.messages.filter((m) => channelAllowed(player, m.channel)).slice(-150),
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
      id, stability: r.stability, infra: r.infra, pressure: r.pressure, confidence: r.confidence,
      collapsed: r.collapsed, recovery: r.recovery, controller: r.controller, contested: r.contested,
      controlShare: r.controlShare, value: r.value, intel, cells,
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
      exposure: own ? o.exposure : null,
      objective: { text: ORG_OBJECTIVES[id].text, progress: Math.round(100 * ORG_OBJECTIVES[id].progress(w)) },
      members: match.players.filter((p) => p.org === id).map((p) => p.id),
    };
  }
  const orders = match.orders.filter((o) => o.round === match.round && o.org === org);
  return {
    ...base,
    world: {
      regions,
      influence: w.influence,
      alignment: w.alignment,
      orgs,
      countermeasure: { deployed: w.countermeasure,
        research: ALLIANCES.reduce((s, a) => s + w.orgs[a].research, 0), needed: COUNTERMEASURE_RESEARCH },
      crisis: crisisIndex(w),
      crisisHistory: match.history.crisis,
      relations: publicRelations(match),
    },
    orders,
    treaties: match.treaties.filter((t) => canSeeTreaty(match, t, org)).map((t) => ({
      ...t, known: !t.parties.includes(org) && t.visibility === 'secret',
    })),
    events: visibleEvents(match, org).slice(-80),
    reports: (match.reports[org] || []).slice(-40),
    outcome: match.outcome ?? null,
  };
}
