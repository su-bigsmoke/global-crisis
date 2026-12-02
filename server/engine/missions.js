// Missions: every organisation gets two concrete goals at the start of each cycle ("Control Southern Europe at
// the end of this cycle: +4"). They give players a short-term plan, and completed missions add to the score
// (up to MISSION_CAP). AI organisations get missions too, so the scoring stays symmetric.
import { ALLIANCES, NETWORKS, ORG_IDS } from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_COUNTRIES, isAdjacent } from '../data.js';
import { regionInfection } from './outbreak.js';
import { report } from './events.js';

export const MISSION_CAP = 15;
const rn = (id) => REGION[id]?.name ?? id;

/** Candidate missions for an organisation right now. Each: { type, target, text, points, base? }. */
function candidates(match, org) {
  const w = match.world;
  const regions = Object.values(w.regions);
  const out = [];
  if (ALLIANCES.includes(org)) {
    const near = regions.filter((r) => !r.collapsed && !r.puppet && r.controller !== org && (r.controlShare?.[org] ?? 0) >= 15)
      .sort((a, b) => (b.controlShare?.[org] ?? 0) - (a.controlShare?.[org] ?? 0) || b.value - a.value);
    if (near[0]) out.push({ type: 'hold', target: near[0].id, points: 4, text: `Take control of ${rn(near[0].id)} by the end of this cycle` });
    const keep = regions.filter((r) => r.controller === org).sort((a, b) => (a.stability - a.pressure) - (b.stability - b.pressure))[0];
    if (keep && keep.stability < 60) out.push({ type: 'stable', target: keep.id, points: 3, text: `Raise ${rn(keep.id)} to stability 60` });
    else if (keep) out.push({ type: 'hold', target: keep.id, points: 2, text: `Keep control of ${rn(keep.id)} through this cycle` });
    out.push({ type: 'flash', target: null, points: 3, base: w.orgs[org].flashWins ?? 0, text: 'Be first to answer a flashpoint' });
    const live = Object.values(w.outbreak.strains).filter((s) => s.detectedRound && !s.cured);
    if (live[0]) out.push({ type: 'research', target: live[0].network, points: 3, base: live[0].cureCredit[org], text: `Contribute 8 cure research against ${live[0].name}` });
    const swing = regions.filter((r) => (r.controlShare?.[org] ?? 0) >= 10 && !r.collapsed).flatMap((r) => REGION_COUNTRIES[r.id])
      .filter((c) => w.alignment[c.id]?.alliance !== org).sort((a, b) => b.economicWeight - a.economicWeight)[0];
    if (swing) out.push({ type: 'align', target: swing.id, points: 3, text: `Win ${swing.name} to your side` });
    const puppet = regions.find((r) => r.puppet && (r.controlShare?.[org] ?? 0) >= 10);
    if (puppet) out.unshift({ type: 'topple', target: puppet.id, points: 4, text: `Topple the puppet regime in ${rn(puppet.id)}` });
  } else {
    const s = w.outbreak.strains[org];
    const held = regions.filter((r) => r.cells[org] > 0);
    const frontier = Object.keys(REGION).filter((id) => w.regions[id].cells[org] === 0 && held.some((r) => isAdjacent(r.id, id)))
      .sort((a, b) => w.regions[b].value - w.regions[a].value);
    if (frontier[0]) out.push({ type: 'cells', target: frontier[0], points: 4, text: `Open a cell in ${rn(frontier[0])}` });
    const hot = held.filter((r) => r.pressure < 55).sort((a, b) => b.pressure - a.pressure)[0];
    if (hot) out.push({ type: 'pressure', target: hot.id, points: 4, text: `Push ${rn(hot.id)} to pressure 55` });
    if (s.seeded && !s.cured) {
      const clean = Object.keys(REGION).filter((id) => regionInfection(w.outbreak, id, org) < 1)
        .sort((a, b) => w.regions[b].value - w.regions[a].value);
      if (clean[0]) out.push({ type: 'spread', target: clean[0], points: 3, text: `Spread ${s.name} into ${rn(clean[0])}` });
    }
    const coup = held.find((r) => !r.puppet && r.cells[org] >= 2 && r.stability < 60);
    if (coup) out.unshift({ type: 'puppet', target: null, points: 4, text: 'Install a puppet government anywhere' });
    const cured = Object.values(w.outbreak.strains).filter((x) => x.cured && !x.eradicated);
    const fight = cured.length ? held.find((r) => cured.some((x) => (x.rollout?.[r.id] ?? 0) < 50)) : null;
    if (fight) out.push({ type: 'rollout', target: fight.id, points: 3, text: `Keep the cure rollout in ${rn(fight.id)} under 50%` });
  }
  return out;
}

/** Deal two missions per organisation for the cycle that is starting. */
export function dealMissions(match) {
  match.missions = {};
  for (const org of ORG_IDS) {
    const pool = candidates(match, org);
    const picked = [];
    // Keep the first (most relevant) one, then pick a different type at random.
    if (pool[0]) picked.push(pool[0]);
    const rest = pool.filter((m) => m.type !== pool[0]?.type);
    if (rest.length) picked.push(rest[match.rng.int(0, rest.length - 1)]);
    match.missions[org] = picked.map((m, i) => ({ ...m, id: `${match.round}-${org}-${i}`, round: match.round, status: 'open' }));
  }
}

/** Is the mission met right now? */
export function missionMet(match, org, m) {
  const w = match.world;
  const r = m.target && w.regions[m.target];
  switch (m.type) {
    case 'hold': return r?.controller === org;
    case 'stable': return (r?.stability ?? 0) >= 60;
    case 'flash': return (w.orgs[org].flashWins ?? 0) > m.base;
    case 'research': return w.outbreak.strains[m.target].cureCredit[org] - m.base >= 8 || (w.outbreak.strains[m.target].cured && w.outbreak.strains[m.target].cureCredit[org] > m.base);
    case 'align': return w.alignment[m.target]?.alliance === org;
    case 'topple': return r && !r.puppet;
    case 'cells': return (r?.cells[org] ?? 0) >= 1;
    case 'pressure': return (r?.pressure ?? 0) >= 55;
    case 'spread': return regionInfection(w.outbreak, m.target, org) >= 1;
    case 'puppet': return Object.values(w.regions).some((x) => x.puppet === org && (x.puppetSince ?? 0) >= m.round);
    case 'rollout': return Object.values(w.outbreak.strains).filter((x) => x.cured && !x.eradicated).some((x) => (x.rollout?.[m.target] ?? 0) < 50);
    default: return false;
  }
}

/** Score the missions of the cycle that just ended. Instant missions (flash, puppet) can also be met mid-cycle. */
export function scoreMissions(match) {
  for (const org of ORG_IDS) {
    for (const m of match.missions?.[org] ?? []) {
      if (m.status !== 'open') continue;
      if (missionMet(match, org, m)) complete(match, org, m);
      else m.status = 'failed';
    }
  }
}

function complete(match, org, m) {
  m.status = 'done';
  const o = match.world.orgs[org];
  o.missionPoints = (o.missionPoints ?? 0) + m.points;
  report(match, org, `Mission complete: ${m.text} (+${m.points} points).`);
  (match.missionLog ||= []).push({ org, round: m.round, text: m.text, points: m.points, at: match.now ? match.now() : Date.now() });
}

/** Missions that pay out the moment they happen (answering a flashpoint, installing a puppet). */
export function missionsTick(match) {
  let changed = false;
  for (const org of ORG_IDS) {
    for (const m of match.missions?.[org] ?? []) {
      if (m.status === 'open' && (m.type === 'flash' || m.type === 'puppet' || m.type === 'topple' || m.type === 'research') && missionMet(match, org, m)) {
        complete(match, org, m);
        changed = true;
      }
    }
  }
  return changed;
}

export function missionsView(match, org) {
  return (match.missions?.[org] ?? []).map((m) => ({
    id: m.id, type: m.type, target: m.target, text: m.text, points: m.points, status: m.status,
    met: m.status === 'open' ? missionMet(match, org, m) : m.status === 'done',
    region: m.target && REGION[m.target] ? m.target : m.target && COUNTRY[m.target] ? COUNTRY[m.target].region : null,
  }));
}

export const missionPoints = (w, org) => Math.min(MISSION_CAP, w.orgs[org].missionPoints ?? 0);
export { NETWORKS };
