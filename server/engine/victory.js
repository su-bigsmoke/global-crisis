// Three scoring layers: global outcome, organisation outcome, individual outcome.
import { ALLIANCES, NETWORKS, ORG_IDS, GLOBAL } from '../../shared/rules.js';
import { ORG_OBJECTIVES, evaluatePersonal } from './objectives.js';
import { controlledBy } from './world.js';
import { PLAYABLE } from '../data.js';

export function crisisIndex(world) {
  const regions = Object.values(world.regions);
  const avg = regions.reduce((s, r) => s + r.pressure, 0) / regions.length;
  const collapsed = regions.filter((r) => r.collapsed).length;
  return { index: Math.round(avg + 4 * collapsed), avgPressure: Math.round(avg), collapsed };
}

/** Global outcome. 'coalition' = alliances contained the crisis; 'crisis' = the networks' crisis prevailed. */
export function globalOutcome(world, final) {
  const c = crisisIndex(world);
  if (c.collapsed >= GLOBAL.collapsedImmediate) return { side: 'crisis', reason: `${c.collapsed} regions collapsed`, ...c };
  if (!final) return { side: null, ...c };
  if (c.index <= GLOBAL.containment && world.countermeasure) return { side: 'coalition', reason: 'Crisis contained and countermeasure deployed', ...c };
  if (c.index <= GLOBAL.containment - 8) return { side: 'coalition', reason: 'Crisis contained', ...c };
  if (c.index >= GLOBAL.crisis || c.collapsed >= GLOBAL.collapsedCrisis) return { side: 'crisis', reason: 'The crisis overwhelmed the alliances', ...c };
  return { side: 'stalemate', reason: 'Fragile stalemate', ...c };
}

const round1 = (v) => Math.round(v * 10) / 10;

/** Organisation score 0..~110 on one scale for alliances and networks. */
export function orgScores(match, global) {
  const w = match.world;
  const out = {};
  for (const org of ORG_IDS) {
    const o = w.orgs[org];
    const parts = {};
    if (ALLIANCES.includes(org)) {
      const own = controlledBy(w, org).filter((r) => !r.collapsed);
      // Control is measured against the alliance's own starting position (asymmetric starts).
      const value = own.reduce((s, r) => s + r.value, 0);
      parts.control = 30 * Math.min(1, own.length / ((o.startRegions || 3) + 1))
        + 10 * Math.min(1, value / Math.max(1, o.startValue || 1));
      parts.stability = own.length ? 15 * (own.reduce((s, r) => s + r.stability, 0) / own.length / 100) : 0;
      const aligned = PLAYABLE.filter((c) => w.alignment[c.id]?.alliance === org).length;
      parts.influence = 10 * Math.min(1, aligned / Math.max(1, o.startAligned || 25));
      parts.reputation = 10 * (o.reputation / 100);
      parts.global = global.side === 'coalition' ? 10 : global.side === 'crisis' ? -10 : 0;
    } else {
      const cells = Object.values(w.regions).filter((r) => r.cells[org] >= 1);
      const strong = cells.filter((r) => r.cells[org] >= 2);
      parts.reach = 25 * Math.min(1, cells.length / 8) + 10 * Math.min(1, strong.length / 4);
      parts.pressure = cells.length ? 20 * Math.min(1, cells.reduce((s, r) => s + r.pressure, 0) / cells.length / 60) : 0;
      parts.collapse = 10 * Math.min(1, cells.filter((r) => r.collapsed).length / 2);
      parts.secrecy = 10 * (1 - o.exposure / 100);
      parts.global = global.side === 'crisis' ? 10 : global.side === 'coalition' ? -10 : 0;
    }
    parts.objective = 15 * ORG_OBJECTIVES[org].progress(w);
    parts.accords = 3 * match.treaties.filter((t) => t.status === 'active' && t.kind === 'accord' && t.parties.includes(org)).length;
    parts.breaches = -5 * o.breaches;
    const total = Object.values(parts).reduce((s, v) => s + v, 0);
    out[org] = { total: round1(total), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round1(v)])) };
  }
  return out;
}

/**
 * Final outcome. Exactly one organisation winner, chosen by score, then controlled/held regions,
 * then reputation, then fixed organisation order. A negotiated co-winner is named only when the
 * runner-up is within 2 points and shares an active public accord with the winner.
 */
export function finalOutcome(match) {
  const w = match.world;
  const global = globalOutcome(w, true);
  const scores = orgScores(match, global);
  const regionsHeld = (org) => (NETWORKS.includes(org)
    ? Object.values(w.regions).filter((r) => r.cells[org] >= 2).length
    : controlledBy(w, org).length);
  const ranking = [...ORG_IDS].sort((a, b) =>
    scores[b].total - scores[a].total
    || regionsHeld(b) - regionsHeld(a)
    || w.orgs[b].reputation - w.orgs[a].reputation
    || ORG_IDS.indexOf(a) - ORG_IDS.indexOf(b));
  const winner = ranking[0];
  const runner = ranking[1];
  const accord = match.treaties.find((t) => t.status === 'active' && t.kind === 'accord' && t.visibility === 'public'
    && t.parties.includes(winner) && t.parties.includes(runner));
  const coWinner = accord && scores[winner].total - scores[runner].total <= 2 ? runner : null;
  const flat = Object.fromEntries(ORG_IDS.map((o) => [o, scores[o].total]));
  const individuals = match.players.filter((p) => !p.isAI).map((p) => {
    const r = evaluatePersonal(match, p, flat);
    return { playerId: p.id, name: p.name, org: p.org, doubleAgent: p.secret?.doubleAgent?.network ?? null,
      exposed: !!p.exposed, objective: r.text, completed: r.done };
  });
  return { global, scores, ranking, winner, coWinner, individuals, endedRound: match.round };
}
