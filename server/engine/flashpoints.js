// Flashpoints: timed crises that pop up on the map. The first alliance to answer (with the right team
// arriving, or the matching operation completing in the region) earns influence and reputation. If nobody
// answers, the region takes the hit and any network agent on the spot profits.
import { ALLIANCES, FLASHPOINTS, FLASHPOINT_EVERY, FLASHPOINT_SECONDS, answersFlashpoint } from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_IDS } from '../data.js';
import { clamp } from './world.js';
import { personaReact } from './personas.js';
import { addEvent, report } from './events.js';

const nowOf = (match) => (match.now ? match.now() : Date.now());
const scaled = (match, secs) => secs * ((match.cycleSeconds || 150) / 150);

export function scheduleNext(match) {
  const [lo, hi] = FLASHPOINT_EVERY;
  match.nextFlashAt = nowOf(match) + scaled(match, match.rng.int(lo, hi)) * 1000;
}

export function flashpointTick(match) {
  const t = nowOf(match);
  let changed = false;
  match.flashpoints ||= [];
  for (const fp of match.flashpoints) {
    if (fp.status === 'open' && t >= fp.expiresAt) { expire(match, fp); changed = true; }
  }
  if (match.nextFlashAt && t >= match.nextFlashAt) {
    spawn(match);
    scheduleNext(match);
    changed = true;
  }
  return changed;
}

function spawn(match) {
  const w = match.world;
  const open = new Set(match.flashpoints.filter((f) => f.status === 'open').map((f) => f.region));
  const pool = REGION_IDS.filter((id) => !open.has(id));
  if (!pool.length) return;
  const weights = pool.map((id) => 10 + w.regions[id].pressure + (100 - w.regions[id].stability) / 2);
  let roll = match.rng.next() * weights.reduce((s, x) => s + x, 0);
  let region = pool[0];
  for (let i = 0; i < pool.length; i++) { roll -= weights[i]; if (roll <= 0) { region = pool[i]; break; } }
  spawnFlashpoint(match, region, match.rng.pick(FLASHPOINTS));
}

/** Open a flashpoint (also used by world events, with a bigger `bonus` reward and penalty). */
export function spawnFlashpoint(match, region, def, { country, bonus = 1, seconds = FLASHPOINT_SECONDS } = {}) {
  const w = match.world;
  if (match.flashpoints.some((f) => f.status === 'open' && f.region === region)) return null;
  country ||= REGION[region].members.slice().sort((a, b) => COUNTRY[b].population - COUNTRY[a].population)[0];
  const place = COUNTRY[country].name;
  const t = nowOf(match);
  const fp = {
    id: `f${t.toString(36)}${match.flashpoints.length}`, kind: def.kind, region, country,
    title: def.title.replace('{place}', place), text: def.text.replace('{place}', place),
    team: def.team, action: def.action, createdAt: t, expiresAt: t + scaled(match, seconds) * 1000,
    status: 'open', resolvedBy: null, bonus,
  };
  match.flashpoints.push(fp);
  if (match.flashpoints.length > 30) match.flashpoints.splice(0, match.flashpoints.length - 30);
  const HEAD = { riots: 'STREETS ON FIRE in {p}', cluster: 'HOSPITALS OVERWHELMED in {p}', leak: 'SECRETS SPILL in {p}', strike: 'DOCKS DEAD: {p} ports grind to a halt', attack: 'CHAOS IN {p} after attack', coup: 'POWER GRAB in {p}' };
  addEvent(match, `Flashpoint: ${fp.title}. First to respond gains influence.`, null, 'flashpoint',
    { headline: (HEAD[fp.kind] ?? fp.title).replace('{p}', COUNTRY[fp.country]?.name ?? REGION[fp.region].name), region: fp.region, country: fp.country, breaking: true });
  // A team of the right kind already standing there answers at once.
  const here = w.teams.find((x) => ALLIANCES.includes(x.org) && answersFlashpoint(x.kind, fp) && x.region === region && !x.dest);
  if (here) resolve(match, fp, here.org, `${here.label} already on site`);
  return fp;
}

/** An alliance answered: by a team arriving or an operation completing. */
export function answer(match, { org, region, teamKind, action }) {
  if (!ALLIANCES.includes(org) || !match.flashpoints) return;
  for (const fp of match.flashpoints) {
    if (fp.status !== 'open' || fp.region !== region) continue;
    if ((teamKind && answersFlashpoint(teamKind, fp)) || (action && action === fp.action)) {
      resolve(match, fp, org, teamKind ? 'team on site' : 'operation');
    }
  }
}

function resolve(match, fp, org, how) {
  const w = match.world;
  fp.status = 'resolved';
  fp.resolvedBy = org;
  w.orgs[org].flashWins = (w.orgs[org].flashWins ?? 0) + 1;
  fp.resolvedAt = nowOf(match);
  const r = w.regions[fp.region];
  const b = fp.bonus ?? 1;
  r.stability = clamp(r.stability + 8 * b);
  w.orgs[org].reputation = clamp(w.orgs[org].reputation + 4 * b);
  const top = REGION[fp.region].members.slice().sort((a, b2) => COUNTRY[b2].economicWeight - COUNTRY[a].economicWeight).slice(0, 2);
  for (const c of top) w.influence[c][org] = clamp(w.influence[c][org] + 6 * b);
  addEvent(match, `${org} answered "${fp.title}" (${how}): reputation +${4 * b}, influence +${6 * b} in ${top.map((c) => COUNTRY[c].name).join(' and ')}.`, null, 'flashpoint',
    { headline: `${org} TO THE RESCUE in ${COUNTRY[fp.country]?.name ?? REGION[fp.region].name}`, region: fp.region, country: fp.country });
  personaReact(match, 'flashWin', org, { region: REGION[fp.region].name });
}

function expire(match, fp) {
  const w = match.world;
  fp.status = 'expired';
  const r = w.regions[fp.region];
  const b = fp.bonus ?? 1;
  r.stability = clamp(r.stability - 10 * b);
  r.pressure = clamp(r.pressure + 8 * b);
  r.confidence = clamp(r.confidence - 6);
  const agents = w.teams.filter((x) => x.kind === 'agent' && x.region === fp.region && !x.dest);
  for (const a of agents) {
    w.orgs[a.org].funds += 4;
    w.outbreak.strains[a.org].ep += 3;
    report(match, a.org, `Your agent exploited "${fp.title}": +4 funds, +3 evolution points.`);
  }
  addEvent(match, `Nobody answered "${fp.title}". ${REGION[fp.region].name}: stability -${10 * b}, pressure +${8 * b}.`, null, 'flashpoint',
    { headline: `ABANDONED: nobody came for ${COUNTRY[fp.country]?.name ?? REGION[fp.region].name}`, region: fp.region, country: fp.country });
}
