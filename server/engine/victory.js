// Three scoring layers: global outcome, organisation outcome, individual outcome.
import { ALLIANCES, NETWORKS, ORG_IDS, GLOBAL } from '../../shared/rules.js';
import { ORG_OBJECTIVES, evaluatePersonal } from './objectives.js';
import { controlledBy } from './world.js';
import { missionPoints } from './missions.js';
import { PLAYABLE } from '../data.js';
import { worldInfection, countriesInfected, strainShare, regionsWithStrain } from './outbreak.js';
import { CURE_NEEDED, PUPPET } from '../../shared/rules.js';

export function crisisIndex(world) {
  const regions = Object.values(world.regions);
  const avg = regions.reduce((s, r) => s + r.pressure, 0) / regions.length;
  const collapsed = regions.filter((r) => r.collapsed).length;
  const infection = Math.round(worldInfection(world.outbreak) * 10) / 10;
  return { index: Math.round(avg + 4 * collapsed), avgPressure: Math.round(avg), collapsed, infection };
}

/**
 * Global outcome. 'coalition' = alliances contained the crisis; 'crisis' = the crisis prevailed.
 * Immediate end: 8 collapsed regions or 65% of the world infected.
 */
export function globalOutcome(world, final) {
  const c = crisisIndex(world);
  if (c.collapsed >= GLOBAL.collapsedImmediate) return { side: 'crisis', reason: `${c.collapsed} regions collapsed`, ...c };
  if (c.infection >= GLOBAL.worldInfectionImmediate) return { side: 'crisis', reason: `${Math.round(c.infection)}% of the world is infected`, ...c };
  if (!final) return { side: null, ...c };
  const strains = Object.values(world.outbreak.strains).filter((s) => s.seeded);
  const allCured = strains.length > 0 && strains.every((s) => s.cured);
  if ((allCured || c.infection <= GLOBAL.worldInfectionContained) && c.index <= GLOBAL.containment) {
    return { side: 'coalition', reason: allCured ? 'Every strain cured and the crisis contained' : 'The outbreak was contained', ...c };
  }
  if (c.infection >= GLOBAL.worldInfectionCrisis || c.index >= GLOBAL.crisis || c.collapsed >= GLOBAL.collapsedCrisis) {
    return { side: 'crisis', reason: 'The crisis overwhelmed the alliances', ...c };
  }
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
      const value = own.reduce((s, r) => s + r.value, 0);
      // Control is measured against the alliance's own starting position (asymmetric starts).
      parts.control = 25 * Math.min(1, own.length / Math.min((o.startRegions || 3) + 1, 6))
        + 5 * Math.min(1, value / Math.max(1, o.startValue || 1));
      parts.stability = own.length ? 10 * (own.reduce((s, r) => s + r.stability, 0) / own.length / 100) : 0;
      const aligned = PLAYABLE.filter((c) => w.alignment[c.id]?.alliance === org).length;
      parts.influence = 10 * Math.min(1, aligned / Math.max(1, o.startAligned || 25));
      parts.reputation = 5 * (o.reputation / 100);
      const strains = Object.values(w.outbreak.strains).filter((s) => s.seeded);
      parts.cure = strains.length ? 15 * strains.reduce((s, st) => s + st.cureCredit[org], 0) / (CURE_NEEDED * strains.length) : 0;
      parts.global = global.side === 'coalition' ? 10 : global.side === 'crisis' ? -10 : 0;
    } else {
      const st = w.outbreak.strains[org];
      const cells = Object.values(w.regions).filter((r) => r.cells[org] >= 1);
      // Networks score on the peak reach of their strain, so an early cure does not erase what they achieved.
      parts.spread = 25 * Math.min(1, Math.max(countriesInfected(w.outbreak, org), st.peakCountries) / 140);
      // Breadth across regions, not population share (which would just reward starting next to India).
      st.peakRegions = Math.max(st.peakRegions || 0, regionsWithStrain(w.outbreak, org).length);
      parts.regions = 10 * Math.min(1, st.peakRegions / 18);
      parts.cells = 10 * Math.min(1, cells.length / 8);
      // Turmoil: regions where you hold cells that collapsed or sit at 60+ pressure.
      parts.collapse = 10 * Math.min(1, cells.filter((r) => r.collapsed || r.pressure >= 60).length / 3);
      parts.secrecy = 5 * (1 - o.exposure / 100);
      parts.uncured = st.seeded && !st.cured ? 8 : 0;
      // Shadow government: puppet regimes held at the end.
      parts.puppets = Math.min(PUPPET.maxPoints, PUPPET.points * Object.values(w.regions).filter((r) => r.puppet === org).length);
      parts.global = global.side === 'crisis' ? 10 : global.side === 'coalition' ? -4 : 0;
    }
    parts.objective = 15 * ORG_OBJECTIVES[org].progress(w);
    parts.missions = missionPoints(w, org);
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
