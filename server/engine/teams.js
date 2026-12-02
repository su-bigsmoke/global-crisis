// Field teams. Alliances field intelligence, medical and stabilisation teams (official, visible to all);
// networks field agents (hidden unless spotted). Teams travel region to region along borders and apply
// their effects continuously where they stand.
import { ALLIANCES, NETWORKS, TEAMS, HOP_SECONDS, INFECTED, ROLLOUT, teamSpeed } from '../../shared/rules.js';
import { rollout } from './outbreak.js';
import { REGION, REGION_IDS } from '../data.js';
import { clamp, controlledBy } from './world.js';
import { addEvent, report } from './events.js';
import { detect, regionInfection } from './outbreak.js';

const nowOf = (match) => (match.now ? match.now() : Date.now());
const scaled = (match, secs) => secs * ((match.cycleSeconds || 150) / 150);

/** Shortest list of regions from a to b (inclusive) across borders. */
export function pathBetween(a, b) {
  if (a === b) return [a];
  const prev = { [a]: null };
  const queue = [a];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of REGION[cur].adjacent) {
      if (n in prev) continue;
      prev[n] = cur;
      if (n === b) {
        const path = [b];
        let p = cur;
        while (p) { path.unshift(p); p = prev[p]; }
        return path;
      }
      queue.push(n);
    }
  }
  return [a, b];
}

export function createTeams(world) {
  const teams = [];
  for (const a of ALLIANCES) {
    const home = controlledBy(world, a).sort((x, y) => y.value - x.value)[0]?.id ?? REGION_IDS[0];
    TEAMS.alliance.forEach((def, i) => teams.push({
      id: `${a}-${def.kind}`, org: a, kind: def.kind, label: def.label, icon: def.icon, index: i,
      region: home, dest: null, path: null, departAt: null, arriveAt: null, movedAt: 0,
    }));
  }
  for (const n of NETWORKS) {
    const held = Object.values(world.regions).filter((r) => r.cells[n] > 0).sort((x, y) => y.cells[n] - x.cells[n] || y.value - x.value);
    TEAMS.network.forEach((def, i) => teams.push({
      id: `${n}-agent-${i + 1}`, org: n, kind: def.kind, label: def.label, icon: def.icon, index: i,
      region: (held[i] ?? held[0])?.id ?? REGION_IDS[0], dest: null, path: null, departAt: null, arriveAt: null, movedAt: 0,
    }));
  }
  world.teams = teams;
}

export function travelSeconds(match, from, to, kind) {
  return (pathBetween(from, to).length - 1) * scaled(match, HOP_SECONDS) * teamSpeed(kind);
}

export function moveTeam(match, player, teamId, dest) {
  if (match.phase === 'ceasefire') throw new Error('Ceasefire: teams hold position until it ends.');
  if (match.phase !== 'live') throw new Error('The match is not running.');
  const team = match.world.teams.find((t) => t.id === teamId);
  if (!team || team.org !== player?.org) throw new Error('That is not one of your teams.');
  if (!REGION[dest]) throw new Error('Choose a region.');
  if (!team.dest && team.region === dest) throw new Error('The team is already there.');
  const t = nowOf(match);
  // Re-routing mid-journey: continue from the nearest region along the current path.
  if (team.dest && team.path?.length > 1) {
    const hops = team.path.length - 1;
    const u = Math.max(0, Math.min(0.9999, (t - team.departAt) / Math.max(1, team.arriveAt - team.departAt))) * hops;
    team.region = team.path[Math.round(u)];
  }
  team.path = pathBetween(team.region, dest);
  team.dest = dest;
  team.departAt = t;
  team.arriveAt = t + (team.path.length - 1) * scaled(match, HOP_SECONDS) * teamSpeed(team.kind) * 1000;
  team.movedAt = t;
  return team;
}

/** Arrivals and continuous effects for dt seconds. Returns the teams that arrived. */
export function teamsTick(match, dt) {
  const w = match.world;
  const t = nowOf(match);
  const f = dt / (match.cycleSeconds || 150);
  const arrived = [];
  for (const team of w.teams) {
    if (team.dest && t >= team.arriveAt) {
      team.region = team.dest;
      team.dest = null;
      team.path = null;
      arrived.push(team);
      onArrive(match, team);
    }
    if (team.dest) continue;
    const r = w.regions[team.region];
    switch (team.kind) {
      case 'intel':
        r.intel[team.org] = clamp(r.intel[team.org] + 35 * f);
        break;
      case 'medical':
        for (const m of REGION[team.region].members) {
          for (const n of NETWORKS) {
            const res = w.outbreak.strains[n].traits.resilience;
            w.outbreak.infection[m][n] *= 1 - 0.25 * (1 - 0.15 * res) * f;
          }
        }
        rollout(match, team.region, ROLLOUT.medical * f);
        break;
      case 'stabilisation':
        r.stability = clamp(r.stability + 10 * f);
        r.pressure = clamp(r.pressure - 6 * f);
        break;
      case 'agent':
        r.pressure = clamp(r.pressure + 3 * f);
        w.orgs[team.org].exposure = clamp(w.orgs[team.org].exposure + 1.5 * f);
        break;
      default:
        break;
    }
  }
  return arrived;
}

function onArrive(match, team) {
  const w = match.world;
  const name = REGION[team.region].name;
  report(match, team.org, `${team.label} arrived in ${name}.`);
  if (team.kind === 'intel') {
    for (const n of NETWORKS) {
      if (!w.outbreak.strains[n].detectedRound && regionInfection(w.outbreak, team.region, n) > 0
        && REGION[team.region].members.some((m) => w.outbreak.infection[m][n] >= INFECTED)) {
        detect(match, n, team.org);
      }
    }
    const spotted = w.teams.filter((x) => x.kind === 'agent' && x.region === team.region && !x.dest);
    if (spotted.length) {
      report(match, team.org, `Your intelligence team spotted ${spotted.length} network agent${spotted.length > 1 ? 's' : ''} in ${name}.`);
      for (const s of spotted) w.orgs[s.org].exposure = clamp(w.orgs[s.org].exposure + 6);
    }
  }
}

/** Can `org` see this team right now? */
export function canSeeTeam(match, team, org) {
  if (team.org === org || ALLIANCES.includes(team.org)) return true;
  if (!org) return false;
  const where = team.dest ? null : team.region;
  if (!where) return false;
  if (ALLIANCES.includes(org) && (match.world.regions[where].intel[org] ?? 0) >= 50) return true;
  return match.world.teams.some((x) => x.org === org && x.region === where && !x.dest);
}

export { addEvent };
