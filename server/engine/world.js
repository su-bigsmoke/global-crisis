// World state creation and derived political control.
import { ALLIANCES, NETWORKS, ORG_IDS } from '../../shared/rules.js';
import { PLAYABLE, REGIONS, REGION_COUNTRIES, REGION_WEIGHT, REGION_VALUE, MEMBERSHIP } from '../data.js';
import { createOutbreak } from './outbreak.js';

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
export { clamp };

const START_INFLUENCE = { founding: 70, member: 60, partner: 45 };

/** Initial alliance influence per country from the membership table. */
export function initialInfluence(rng) {
  const influence = {};
  for (const c of PLAYABLE) {
    influence[c.id] = Object.fromEntries(ALLIANCES.map((a) => [a, rng.int(4, 12)]));
  }
  for (const [alliance, tiers] of Object.entries(MEMBERSHIP.members)) {
    for (const [tier, ids] of Object.entries(tiers)) {
      for (const id of ids) influence[id][alliance] = START_INFLUENCE[tier];
    }
  }
  for (const { country, alliances } of MEMBERSHIP.contested) {
    influence[country][alliances[0]] = 46;
    influence[country][alliances[1]] = 40;
  }
  return influence;
}

/** Starting network cells: each network starts in three regions. */
const NETWORK_START = {
  FTM: ['REGION_005', 'REGION_015', 'REGION_008'],
  PLF: ['REGION_003', 'REGION_016', 'REGION_019'],
};

export function createWorld(rng) {
  const regions = {};
  for (const r of REGIONS) {
    const avgWeight = REGION_WEIGHT[r.id] / Math.max(1, r.members.length);
    regions[r.id] = {
      id: r.id,
      stability: rng.int(58, 80),
      infra: clamp(Math.round(30 + avgWeight * 9 + rng.int(-5, 5))),
      pressure: rng.int(4, 14),
      confidence: rng.int(55, 72),
      collapsed: false,
      collapsedRound: null,
      recovery: 0,
      cells: Object.fromEntries(NETWORKS.map((n) => [n, 0])),
      intel: Object.fromEntries(ALLIANCES.map((a) => [a, 0])),
      controller: null,
      contested: false,
      value: REGION_VALUE[r.id],
    };
  }
  for (const [net, ids] of Object.entries(NETWORK_START)) for (const id of ids) regions[id].cells[net] = 2;

  const orgs = {};
  for (const id of ORG_IDS) {
    const network = NETWORKS.includes(id);
    orgs[id] = {
      id,
      funds: network ? 8 : id === 'WATO' ? 14 : id === 'EAC' ? 12 : 10,
      reputation: 60,
      research: 0,
      exposure: network ? 20 : 0,
      emergency: false,
      knownSecrets: [],   // treaty ids revealed to this org by infiltration or leaks
      breaches: 0,
      investigated: [],   // region ids investigated (for objectives)
    };
  }
  const world = {
    influence: initialInfluence(rng),
    alignment: {},
    regions,
    orgs,
    outbreak: createOutbreak(),
    globalEvents: [],
  };
  recomputeControl(world);
  for (const a of ALLIANCES) {
    const held = Object.values(regions).filter((r) => r.controller === a);
    orgs[a].startRegions = held.length;
    orgs[a].startValue = held.reduce((s, r) => s + r.value, 0);
    orgs[a].startAligned = Object.values(world.alignment).filter((x) => x.alliance === a).length;
  }
  return world;
}

/** Country alignment: leading alliance with >=40 and a lead of >=10; contested if top two >=30 within 10. */
export function alignmentOf(inf) {
  const ranked = ALLIANCES.map((a) => [a, inf[a]]).sort((x, y) => y[1] - x[1]);
  const [[a1, v1], [a2, v2]] = ranked;
  if (v1 >= 40 && v1 - v2 >= 10) return { alliance: a1, contested: false };
  if (v1 >= 30 && v2 >= 30) return { alliance: null, contested: true, between: [a1, a2] };
  return { alliance: null, contested: false };
}

/** Region control from weighted influence of member countries. */
export function regionControlScores(world, regionId) {
  const scores = Object.fromEntries(ALLIANCES.map((a) => [a, 0]));
  for (const c of REGION_COUNTRIES[regionId]) {
    const inf = world.influence[c.id];
    for (const a of ALLIANCES) scores[a] += (c.economicWeight * inf[a]) / 100;
  }
  return scores;
}

export function recomputeControl(world) {
  for (const c of PLAYABLE) world.alignment[c.id] = alignmentOf(world.influence[c.id]);
  for (const r of REGIONS) {
    const scores = regionControlScores(world, r.id);
    const total = REGION_WEIGHT[r.id] || 1;
    const ranked = Object.entries(scores).sort((x, y) => y[1] - x[1]);
    const [[a1, s1], [, s2]] = ranked;
    const region = world.regions[r.id];
    if (region.puppet) {
      region.controller = null;
      region.contested = false;
    } else if (s1 / total >= 0.25 && (s1 - s2) / total >= 0.08) {
      region.controller = a1;
      region.contested = false;
    } else {
      region.controller = null;
      region.contested = s1 / total >= 0.2 && s2 / total >= 0.2;
    }
    region.controlShare = Object.fromEntries(ranked.map(([a, s]) => [a, Math.round((100 * s) / total)]));
  }
}

export const controlledBy = (world, alliance) =>
  Object.values(world.regions).filter((r) => r.controller === alliance);
