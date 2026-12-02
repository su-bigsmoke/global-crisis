// Outbreak model: each network runs one fictional strain described only by abstract game statistics.
// Infection values are "% of a country affected" in game terms. The world advances continuously between
// turns: Match.tick() calls advance() with a fraction of a round; resolution applies whatever remains.
import {
  ALLIANCES, NETWORKS, TRAITS, TRAIT_MAX, TRAIT_COST, CURE_NEEDED, INFECTED, TICK_SECONDS, SUMMIT_SECONDS, ROLLOUT,
} from '../../shared/rules.js';
import { COUNTRY, PLAYABLE, REGION, REGIONS, REGION_IDS, ROUTES, STRAINS, STRAIN } from '../data.js';
import { clamp } from './world.js';
import { addEvent, report } from './events.js';
import { personaReact } from './personas.js';


/** Air hubs: the 25 largest economies. */
export const HUBS = PLAYABLE.slice().sort((a, b) => b.gdpMillionsUsd - a.gdpMillionsUsd).slice(0, 25).map((c) => c.id);
const POP = Object.fromEntries(PLAYABLE.map((c) => [c.id, Math.max(1, c.population)]));
const REGION_POP = Object.fromEntries(REGIONS.map((r) => [r.id, r.members.reduce((s, m) => s + POP[m], 0)]));
const WORLD_POP = PLAYABLE.reduce((s, c) => s + POP[c.id], 0);
const LARGEST = Object.fromEntries(REGIONS.map((r) => [r.id, r.members.slice().sort((a, b) => POP[b] - POP[a])[0]]));
const PLAYABLE_SET = new Set(PLAYABLE.map((c) => c.id));

export function createOutbreak() {
  const strains = {};
  for (const n of NETWORKS) {
    strains[n] = {
      network: n, kind: null, name: `${n} strain`, perk: {},
      traits: Object.fromEntries(Object.keys(TRAITS).map((t) => [t, 0])),
      ep: 4, seeded: false, origin: null, seededRound: null,
      detectedRound: null, detectedBy: null,
      cure: 0, cureCredit: Object.fromEntries(ALLIANCES.map((a) => [a, 0])), cured: false, curedRound: null,
      eradicated: false, peakCountries: 0, peakShare: 0,
      rollout: Object.fromEntries(REGION_IDS.map((id) => [id, 0])), variants: 0,
    };
  }
  return {
    strains,
    infection: Object.fromEntries(PLAYABLE.map((c) => [c.id, Object.fromEntries(NETWORKS.map((n) => [n, 0]))])),
    quarantine: Object.fromEntries(REGION_IDS.map((id) => [id, null])),
    progress: 0,
    feed: [],
  };
}

/** Give a network its parody strain from the roster (quirk included). */
export function assignStrain(world, network, kind) {
  const def = STRAIN[kind];
  if (!def) throw new Error('Unknown strain.');
  const s = world.outbreak.strains[network];
  s.kind = def.id;
  s.name = def.name;
  s.perk = def.perk || {};
  for (const [t, v] of Object.entries(s.perk.traits || {})) s.traits[t] = Math.max(s.traits[t], v);
}

/** At launch: each network gets its chosen strain, or a random one nobody else has. */
export function assignStrains(match, choices = {}) {
  const taken = new Set();
  for (const n of NETWORKS) {
    const want = choices[n];
    if (want && STRAIN[want] && !taken.has(want)) { assignStrain(match.world, n, want); taken.add(want); }
  }
  for (const n of NETWORKS) {
    if (match.world.outbreak.strains[n].kind) continue;
    const pick = match.rng.pick(STRAINS.filter((s) => !taken.has(s.id)));
    assignStrain(match.world, n, pick.id);
    taken.add(pick.id);
  }
}

// ------------------------------------------------------------------ statistics
export const regionInfection = (ob, regionId, strain) =>
  REGION[regionId].members.reduce((s, m) => s + ob.infection[m][strain] * POP[m], 0) / REGION_POP[regionId];

export const totalRegionInfection = (ob, regionId) =>
  Math.min(100, NETWORKS.reduce((s, n) => s + regionInfection(ob, regionId, n), 0));

export const countriesInfected = (ob, strain) =>
  PLAYABLE.filter((c) => ob.infection[c.id][strain] >= INFECTED).length;

export const strainShare = (ob, strain) =>
  PLAYABLE.reduce((s, c) => s + ob.infection[c.id][strain] * POP[c.id], 0) / WORLD_POP;

export const worldInfection = (ob) => Math.min(100, NETWORKS.reduce((s, n) => s + strainShare(ob, n), 0));

export const regionsWithStrain = (ob, strain, min = INFECTED) =>
  REGION_IDS.filter((id) => REGION[id].members.some((m) => ob.infection[m][strain] >= min));

/** Quarantine factor; `leak` (0..1) is how much of the blocked spread still gets through for this strain. */
const qf = (ob, regionId, leak = 0) => (ob.quarantine[regionId] ? 0.3 + 0.7 * leak : 1);

// ------------------------------------------------------------------ actions
function infect(match, country, strain, amount) {
  const ob = match.world.outbreak;
  const row = ob.infection[country];
  if (!row) return;
  const before = row[strain];
  row[strain] = Math.min(100, row[strain] + amount);
  if (before < INFECTED && row[strain] >= INFECTED) {
    ob.feed.push({ strain, country, round: match.round, at: match.now ? match.now() : Date.now() });
    if (ob.feed.length > 80) ob.feed.splice(0, ob.feed.length - 80);
    const region = COUNTRY[country].region;
    const regionNew = REGION[region].members.filter((m) => ob.infection[m][strain] >= INFECTED).length === 1;
    if (regionNew) {
      const s = ob.strains[strain];
      const text = `${s.name} has reached ${REGION[region].name} (first cases in ${COUNTRY[country].name}).`;
      addEvent(match, s.detectedRound ? text : `Undetected: ${text}`, s.detectedRound ? null : [strain], 'outbreak',
        s.detectedRound ? { headline: `${s.name.toUpperCase()} LANDS IN ${REGION[region].name.toUpperCase()}: first cases in ${COUNTRY[country].name}`, region, country } : { region, country });
    }
  }
}

export function seed(match, strain, country, amount = 3) {
  const s = match.world.outbreak.strains[strain];
  infect(match, country, strain, amount);
  if (!s.seeded) {
    s.seeded = true;
    s.origin = country;
    s.seededRound = match.round;
    report(match, strain, `${s.name} was released in ${COUNTRY[country].name}.`);
  }
}

export function detect(match, strain, by) {
  const s = match.world.outbreak.strains[strain];
  if (s.detectedRound || !s.seeded) return false;
  s.detectedRound = match.round;
  s.detectedBy = by;
  addEvent(match, `New strain detected${by ? ` by ${by}` : ''}: ${s.name}, present in ${countriesInfected(match.world.outbreak, strain)} countries. Cure research can begin.`, null, 'major',
    { headline: `NEW BUG ALERT: ${s.name.toUpperCase()} confirmed in ${countriesInfected(match.world.outbreak, strain)} countries`, breaking: true });
  return true;
}

export function evolve(match, player, trait) {
  if (!NETWORKS.includes(player?.org)) throw new Error('Only networks evolve strains.');
  if (match.phase === 'lobby' || match.phase === 'finished') throw new Error('The match is not running.');
  if (!TRAITS[trait]) throw new Error('Unknown trait.');
  const s = match.world.outbreak.strains[player.org];
  if (s.eradicated) throw new Error('Your strain has been eradicated.');
  const level = s.traits[trait];
  if (level >= TRAIT_MAX) throw new Error('That trait is at its maximum.');
  const cost = TRAIT_COST[level];
  if (s.ep < cost) throw new Error(`Not enough evolution points (${cost} needed).`);
  s.ep -= cost;
  s.traits[trait] = level + 1;
  report(match, player.org, `${player.name} evolved ${TRAITS[trait].label} to level ${level + 1}.`);
  if (s.detectedRound) addEvent(match, `${s.name} has mutated: ${TRAITS[trait].label.toLowerCase()} increased.`, null, 'outbreak',
    { headline: `${s.name.toUpperCase()} MUTATES: experts "mildly concerned" about ${TRAITS[trait].label.toLowerCase()}` });
  return s;
}

/** Cure research by an alliance against a detected strain. Returns progress gained. */
export function research(match, org, strain, mult = 1) {
  const s = match.world.outbreak.strains[strain];
  if (!s?.detectedRound || s.cured) return 0;
  // The wider a strain has spread, the harder the world works on its cure (up to three times as fast at 60+ countries).
  const alarm = 1 + Math.min(2, countriesInfected(match.world.outbreak, strain) / 30);
  // Research is uncertain: each push yields 70-130% of its expected value.
  const luck = 0.7 + 0.6 * match.rng.next();
  const gain = 2.0 * (1 - 0.1 * s.traits.resilience) * alarm * luck * mult;
  s.cure = Math.min(CURE_NEEDED, s.cure + gain);
  s.cureCredit[org] += gain;
  if (s.cure >= CURE_NEEDED) {
    s.cured = true;
    s.curedRound = match.round;
    const lead = ALLIANCES.slice().sort((a, b) => s.cureCredit[b] - s.cureCredit[a])[0];
    addEvent(match, `A cure for ${s.name} has been found (${lead} led the research). It now rolls out region by region: assistance and medical teams speed it up, network disinformation slows it.`, null, 'major',
      { headline: `CURE FOUND! ${s.name.toUpperCase()} on the ropes — ${lead} takes the credit`, breaking: true });
    personaReact(match, 'cured', strain);
    s.rollout ||= {};
    for (const id of REGION_IDS) s.rollout[id] = Math.max(s.rollout[id] ?? 0, match.world.regions[id].controller ? 30 : 10);
    for (const id of REGION_IDS) {
      if (regionInfection(match.world.outbreak, id, strain) >= 1) match.world.regions[id].pressure = clamp(match.world.regions[id].pressure - 10);
    }
  }
  return gain;
}

/** Push the cure rollout in a region (assistance, medical teams) or set it back (disinformation). */
export function rollout(match, regionId, amount) {
  for (const s of Object.values(match.world.outbreak.strains)) {
    if (!s.cured) continue;
    s.rollout ||= {};
    s.rollout[regionId] = Math.max(0, Math.min(100, (s.rollout[regionId] ?? 0) + amount));
  }
}

/** A cured strain comes back as a variant. Returns false when not possible. */
export function engineerVariant(match, n) {
  const w = match.world;
  const ob = w.outbreak;
  const s = ob.strains[n];
  if (!s.cured || (s.variants ?? 0) >= 2) return false;
  s.variants = (s.variants ?? 0) + 1;
  s.cured = false;
  s.curedRound = null;
  s.cure = CURE_NEEDED * 0.8;
  for (const id of Object.keys(s.rollout ?? {})) s.rollout[id] *= 0.6;
  const open = Object.keys(TRAITS).filter((k) => s.traits[k] < TRAIT_MAX);
  if (open.length) s.traits[match.rng.pick(open)] += 1;
  s.baseName ||= s.name;
  s.name = `${s.baseName} ${s.variants === 1 ? 'Variant' : 'Omega Variant'}`;
  if (s.eradicated || countriesInfected(ob, n) < 3) {
    s.eradicated = false;
    const agent = (w.teams ?? []).find((x) => x.org === n && x.kind === 'agent');
    const cells = Object.values(w.regions).sort((a, b) => b.cells[n] - a.cells[n])[0];
    const region = agent?.region ?? cells?.id ?? REGION_IDS[0];
    for (const c of REGION[region].members) ob.infection[c][n] = Math.max(ob.infection[c][n], c === LARGEST[region] ? 5 : 1.5);
  }
  s.ep += 4;
  addEvent(match, `${s.name} has emerged: the cure no longer holds (cure ${Math.round(s.cure)}%).`, null, 'major',
    { headline: `${s.name.toUpperCase()} EMERGES: the cure loses its grip`, breaking: true });
  return true;
}

/** Aid lowers infection in a region (less against resilient strains). */
export function treat(match, regionId, mult = 1) {
  const ob = match.world.outbreak;
  for (const n of NETWORKS) {
    const f = 1 - 0.2 * mult * (1 - 0.15 * ob.strains[n].traits.resilience);
    for (const m of REGION[regionId].members) ob.infection[m][n] *= f;
  }
}

// ------------------------------------------------------------------ continuous advance
/**
 * Advance the outbreak by `fraction` of a round (0 < fraction <= 1). Rates below are per round.
 */
export function advance(match, fraction) {
  const w = match.world;
  const ob = w.outbreak;
  const f = Math.max(0, Math.min(1, fraction));
  if (!f) return;
  ob.progress = Math.min(1, ob.progress + f);
  const snap = Object.fromEntries(PLAYABLE.map((c) => [c.id, { ...ob.infection[c.id] }]));

  for (const n of NETWORKS) {
    const s = ob.strains[n];
    if (!s.seeded || s.eradicated) continue;
    const t = s.traits;
    if (s.cured) {
      // The cure rolls out region by region. Coverage rises on its own (faster with infrastructure, slower where
      // network agents stand or the region has collapsed); alliances push it with assistance and medical teams,
      // networks fight it with disinformation. Covered countries heal fast; uncovered ones can flare up again.
      s.rollout ||= {};
      for (const id of REGION_IDS) {
        const r = w.regions[id];
        const agent = (w.teams ?? []).some((x) => NETWORKS.includes(x.org) && x.kind === 'agent' && x.region === id && !x.dest);
        const rate = (ROLLOUT.passive + (r.infra / 10) * ROLLOUT.infraPerTen) * (agent ? ROLLOUT.agentDrag : 1) * (r.collapsed ? 0.3 : 1);
        s.rollout[id] = Math.min(100, (s.rollout[id] ?? 0) + rate * f);
      }
      for (const c of PLAYABLE) {
        const v = ob.infection[c.id][n];
        if (v <= 0) continue;
        const cov = s.rollout[c.region] ?? 0;
        const decay = Math.max(1, 6 + (30 * cov) / 100 - 3 * t.resilience * (1 - cov / 100));
        const flare = cov < 25 ? 0.15 * v * (1 - cov / 25) * (1 - v / 100) : 0;
        ob.infection[c.id][n] = Math.min(100, Math.max(0, v + (flare - decay) * f));
      }
      if (PLAYABLE.every((c) => ob.infection[c.id][n] < INFECTED / 2)) {
        s.eradicated = true;
        for (const c of PLAYABLE) ob.infection[c.id][n] = 0;
        addEvent(match, `${s.name} has been eradicated.`, null, 'major', { headline: `${s.name.toUpperCase()} WIPED OFF THE MAP`, breaking: true });
      }
      continue;
    }
    const spread = 1 + 0.3 * t.spread;
    // Growth inside each country (logistic, shared capacity with the rival strain).
    const pk = s.perk || {};
    const L = pk.quarantineLeak || 0;
    const dmg = pk.damageMult || 1;
    const r = (0.6 + 0.15 * t.spread) * (pk.growthMult || 1);
    for (const c of PLAYABLE) {
      const v = snap[c.id][n];
      if (v <= 0) continue;
      const total = NETWORKS.reduce((x, k) => x + snap[c.id][k], 0);
      const infra = w.regions[c.region].infra;
      // A variant meets partial immunity wherever the old cure already reached.
      const immune = s.variants ? 1 - 0.6 * ((s.rollout?.[c.region] ?? 0) / 100) : 1;
      const g = r * v * Math.max(0, 1 - total / 100) * qf(ob, c.region, L) * (1 - infra / 400) * immune;
      ob.infection[c.id][n] = Math.min(100, ob.infection[c.id][n] + g * f);
    }
    // Land borders.
    for (const c of PLAYABLE) {
      const v = snap[c.id][n];
      if (v < 0.5) continue;
      for (const nb of COUNTRY[c.id].neighbors) {
        if (!PLAYABLE_SET.has(nb)) continue;
        infect(match, nb, n, 8 * (pk.borderMult || 1) * (v / 100) * spread * qf(ob, c.region, L) * qf(ob, COUNTRY[nb].region, L) * f);
      }
    }
    // Within a region (coasts and islands) and along trade routes.
    const avg = Object.fromEntries(REGION_IDS.map((id) => [id,
      REGION[id].members.reduce((x, m) => x + snap[m][n] * POP[m], 0) / REGION_POP[id]]));
    for (const id of REGION_IDS) {
      if (avg[id] <= 0) continue;
      for (const m of REGION[id].members) infect(match, m, n, 2 * (avg[id] / 100) * spread * qf(ob, id, L) * f);
    }
    for (const route of ROUTES) {
      for (const a of route.regions) {
        if (avg[a] < 3) continue;
        for (const b of route.regions) {
          if (a === b) continue;
          infect(match, LARGEST[b], n, 3 * (pk.routeMult || 1) * (avg[a] / 100) * spread * qf(ob, a, L) * qf(ob, b, L) * f);
        }
      }
    }
    // Air travel between hubs (random, scaled to the elapsed fraction).
    for (const h of HUBS) {
      const v = snap[h][n];
      if (v < 3) continue;
      const p = 0.6 * (pk.airMult || 1) * (v / 100) * spread * qf(ob, COUNTRY[h].region, L) * f;
      if (match.rng.chance(p)) {
        const target = match.rng.pick(HUBS.filter((x) => x !== h));
        infect(match, target, n, 0.8 * qf(ob, COUNTRY[target].region, L));
        match.world.outbreak.flights = (match.world.outbreak.flights || []).concat([{ strain: n, from: h, to: target, at: match.now ? match.now() : Date.now() }]).slice(-20);
      }
    }
    // Effects on regions.
    for (const id of REGION_IDS) {
      const i = regionInfection(ob, id, n);
      if (i <= 0) continue;
      const r2 = w.regions[id];
      r2.stability = clamp(r2.stability - i * (0.10 + 0.05 * t.disruption) * dmg * f);
      r2.pressure = clamp(r2.pressure + i * (0.12 + 0.05 * t.disruption) * dmg * f);
    }
    // Evolution points.
    const infected = countriesInfected(ob, n);
    const collapsedWith = REGION_IDS.filter((id) => w.regions[id].collapsed && regionInfection(ob, id, n) >= 1).length;
    s.ep += (2 + infected / 4 + 2 * collapsedWith) * (pk.epMult || 1) * f;
    s.peakCountries = Math.max(s.peakCountries, infected);
    s.peakShare = Math.max(s.peakShare, strainShare(ob, n));
    s.peakRegions = Math.max(s.peakRegions || 0, regionsWithStrain(ob, n).length);
    s.peakRouteRegions = Math.max(s.peakRouteRegions || 0, regionsWithStrain(ob, n).filter((id) => ROUTES.some((rt) => rt.regions.includes(id))).length);
    // Detection by spread.
    if (!s.detectedRound && infected >= (5 + 4 * t.stealth) * (pk.detectMult || 1)) detect(match, n, null);
  }
  // Keep each country's total within 100.
  for (const c of PLAYABLE) {
    const row = ob.infection[c.id];
    const total = NETWORKS.reduce((x, k) => x + row[k], 0);
    if (total > 100) for (const k of NETWORKS) row[k] *= 100 / total;
  }
  // Quarantine upkeep.
  for (const id of REGION_IDS) {
    if (ob.quarantine[id]) w.regions[id].confidence = clamp(w.regions[id].confidence - 2 * f);
  }
}

/** Seconds of play that make up one round (orders phase plus a summit when there is one). */
export const roundSeconds = (match, summit) => match.settings.orderSeconds + (summit ? SUMMIT_SECONDS : 0);

/** Fraction of a round represented by one tick. */
export const tickFraction = (match) => TICK_SECONDS / (match.roundSeconds || match.settings.orderSeconds);

export function autoSeed(match) {
  const w = match.world;
  for (const n of NETWORKS) {
    const s = w.outbreak.strains[n];
    if (s.seeded) continue;
    const region = Object.values(w.regions).filter((r) => r.cells[n] > 0).sort((a, b) => b.cells[n] - a.cells[n])[0];
    const id = region ? region.id : REGION_IDS[0];
    seed(match, n, LARGEST[id]);
    report(match, n, `Your handlers released ${s.name} in ${COUNTRY[LARGEST[id]].name} on their own initiative.`);
  }
}

export { POP, WORLD_POP };
