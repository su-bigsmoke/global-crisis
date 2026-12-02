// Real-time resolution. applyOps() lands the effect of an operation the moment its timer completes.
// endCycle() runs when the cycle clock runs out: world update, collapse and recovery, treaty upkeep,
// control, income and the move to the next cycle (and epoch).
import {
  ALLIANCES, NETWORKS, ORG_IDS, ROUNDS, ACTIONS, COLLAPSE, RECOVERY, INFECTED,
  MAX_CELLS, CEASEFIRE_CYCLES, epochOf, EPOCHS, GLOBAL, ROLLOUT, PUPPET,
} from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_IDS, ROUTE_REGIONS } from '../data.js';
import { clamp, recomputeControl, controlledBy } from './world.js';
import { targetRegion } from './orders.js';
import { addEvent, report, GLOBAL_EVENTS } from './events.js';
import { personaReact } from './personas.js';
import { activeTreaties, partnerOf, checkNonAggression, treatyUpkeep } from './diplomacy.js';
import { globalOutcome, finalOutcome, orgScores } from './victory.js';
import { dealMissions, scoreMissions } from './missions.js';
import { advance as advanceOutbreak, seed, detect, research as cureResearch, treat, autoSeed, regionInfection, rollout, engineerVariant } from './outbreak.js';

const ORG_ORDER = Object.fromEntries(ORG_IDS.map((o, i) => [o, i]));
const rname = (id) => REGION[id]?.name ?? id;
const cname = (id) => COUNTRY[id]?.name ?? id;

function clampRegion(r) {
  r.stability = clamp(Math.round(r.stability));
  r.infra = clamp(Math.round(r.infra));
  r.pressure = clamp(Math.round(r.pressure));
  r.confidence = clamp(Math.round(r.confidence));
  for (const a of ALLIANCES) r.intel[a] = clamp(Math.round(r.intel[a]));
}

const nowOf = (match) => (match.now ? match.now() : Date.now());
/** Seconds scaled to the match speed (normal = 1). */
export const scaled = (match, secs) => secs * ((match.cycleSeconds || 150) / 150);

function status(w) {
  return (w.status ||= { concealed: {}, countered: {}, recent: {} });
}
export function isHidden(match, reg, net) {
  return (status(match.world).concealed[reg]?.[net] ?? 0) > nowOf(match);
}
export function isCountered(match, reg) {
  return (status(match.world).countered[reg] ?? 0) > nowOf(match);
}

/** Apply completed operations (usually one). */
export function applyOps(match, ops) {
  const w = match.world;
  const round = match.round;
  const t = nowOf(match);
  const st = status(w);
  const window = scaled(match, 60) * 1000;
  const player = (id) => match.players.find((p) => p.id === id);
  const conceal = (reg, n) => { (st.concealed[reg] ||= {})[n] = t + window; };
  const counter = (reg) => { st.countered[reg] = t + window; };
  const isHiddenHere = (reg, n) => (st.concealed[reg]?.[n] ?? 0) > t;
  const isCounteredHere = (reg) => (st.countered[reg] ?? 0) > t;
  // Joint operations: +50% when a treaty partner acted in the same region within the last minute.
  const mult = (o, reg) => {
    if (!reg) return 1;
    for (const tr of activeTreaties(match, o.org, 'joint-operation')) {
      if ((st.recent[reg]?.[partnerOf(tr, o.org)] ?? 0) > t - window) return 1.5;
    }
    return 1;
  };
  const log = (o, ok, text) => {
    match.history.actions.push({ round, playerId: o.playerId, org: o.org, action: o.action, target: o.target, ok, at: t });
    report(match, o.org, `${player(o.playerId)?.name ?? o.org}: ${text}`);
  };

  for (const o of ops) {
    const reg = targetRegion(o.action, o.target);
    const r = reg ? w.regions[reg] : null;
    const org = w.orgs[o.org];
    const m = (o.teamBoost || 1) * mult(o, reg);
    if (reg) (st.recent[reg] ||= {})[o.org] = t;
    switch (o.action) {
      // ---------------------------------------------------------------- phase 1
      case 'conceal': {
        conceal(reg, o.org);
        if (o.org === 'FTM') {
          const adj = REGION[reg].adjacent.map((id) => w.regions[id]).filter((x) => x.cells.FTM > 0)
            .sort((a, b) => b.cells.FTM - a.cells.FTM)[0];
          if (adj) conceal(adj.id, 'FTM');
        }
        org.exposure = clamp(org.exposure - 5);
        log(o, true, `concealed activity in ${rname(reg)}.`);
        break;
      }
      case 'counterintel': {
        counter(reg);
        const removed = [];
        for (const n of NETWORKS) {
          const shielded = (w.teams ?? []).some((x) => x.org === n && x.kind === 'agent' && x.region === reg && !x.dest);
          // PLF's clandestine structure: half of its cells survive counterintelligence.
          const slips = n === 'PLF' && match.rng.chance(0.7);
          if (r.cells[n] > 0 && !isHiddenHere(reg, n) && !shielded && !slips) {
            r.cells[n] -= 1;
            w.orgs[n].exposure = clamp(w.orgs[n].exposure + 5);
            removed.push(n);
            report(match, n, `Counterintelligence in ${rname(reg)} dismantled one of your cells.`);
          }
        }
        if (r.puppet) {
          addEvent(match, `${o.org} toppled the ${r.puppet} puppet government in ${rname(reg)}.`, null, 'major',
            { headline: `PUPPET REGIME TOPPLED in ${rname(reg).toUpperCase()}`, region: reg, breaking: true });
          report(match, r.puppet, `Your puppet government in ${rname(reg)} was toppled by ${o.org}.`);
          r.puppet = null;
          org.reputation = clamp(org.reputation + 3);
        }
        log(o, true, `counterintelligence in ${rname(reg)}${removed.length ? `, dismantled cells of ${removed.join(', ')}` : ', no unconcealed cells found'}.`);
        checkNonAggression(match, o, reg, null);
        break;
      }
      // ---------------------------------------------------------------- phase 2
      case 'investigate': {
        const gain = (25 + (o.org === 'WATO' ? 10 : 0)) * m;
        r.intel[o.org] = clamp(r.intel[o.org] + gain);
        if (!org.investigated.includes(reg)) org.investigated.push(reg);
        let found = [];
        if (r.intel[o.org] >= 50) {
          found = NETWORKS.filter((n) => r.cells[n] > 0 && !isHiddenHere(reg, n));
          for (const n of found) w.orgs[n].exposure = clamp(w.orgs[n].exposure + 3);
          if (org.research >= 3) r.pressure -= 5;
          for (const n of NETWORKS) {
            if (!w.outbreak.strains[n].detectedRound && regionInfection(w.outbreak, reg, n) > 0
              && REGION[reg].members.some((mm) => w.outbreak.infection[mm][n] >= INFECTED)) detect(match, n, o.org);
          }
        }
        log(o, true, `investigated ${rname(reg)} (coverage ${Math.round(r.intel[o.org])})${found.length
          ? `; detected ${found.map((n) => `${n} (${r.cells[n]} cells)`).join(', ')}` : ''}.`);
        break;
      }
      case 'infiltrate': {
        const secrets = match.treaties.filter((t) => t.parties.includes(o.target) && t.visibility === 'secret'
          && ['active', 'proposed'].includes(t.status) && !t.parties.includes(o.org));
        for (const t of secrets) if (!org.knownSecrets.includes(t.id)) org.knownSecrets.push(t.id);
        org.exposure = clamp(org.exposure + 3);
        log(o, true, `infiltrated ${o.target}: ${secrets.length} secret treat${secrets.length === 1 ? 'y' : 'ies'} uncovered.`);
        break;
      }
      case 'leak': {
        const p = player(o.playerId);
        const net = p?.secret?.doubleAgent?.network;
        if (!net || p.exposed) { log(o, false, 'covert disclosure failed.'); break; }
        const secrets = match.treaties.filter((t) => t.parties.includes(o.org) && t.visibility === 'secret' && t.status === 'active');
        for (const t of secrets) if (!w.orgs[net].knownSecrets.includes(t.id)) w.orgs[net].knownSecrets.push(t.id);
        w.orgs[net].funds += 3;
        p.suspicion = (p.suspicion || 0) + 1;
        report(match, net, `An inside source in ${o.org} passed you 3 funds and ${secrets.length} secret treat${secrets.length === 1 ? 'y' : 'ies'}.`);
        match.history.actions.push({ round, playerId: o.playerId, org: o.org, action: 'leak', target: net, ok: true });
        if (match.rng.chance(0.5)) addEvent(match, `Irregular disclosures detected inside ${o.org}. Someone may be working for a network.`, [o.org]);
        break;
      }
      // ---------------------------------------------------------------- phase 3
      case 'stabilise': {
        const gain = (12 + (o.org === 'CEC' ? 4 : 0)) * m * (r.collapsed ? 0.5 : 1);
        r.stability += gain;
        r.confidence += 5;
        log(o, true, `stabilised ${rname(reg)} (+${Math.round(gain)} stability).`);
        break;
      }
      case 'develop':
        r.infra += 12 * m;
        log(o, true, `developed infrastructure in ${rname(reg)}.`);
        break;
      case 'outreach': {
        const c = o.target;
        checkNonAggression(match, o, reg, c);
        const repFactor = 0.6 + org.reputation / 125;
        const gain = Math.round((10 + (o.org === 'SCC' ? 2 : 0)) * repFactor * m);
        const inf = w.influence[c];
        inf[o.org] = clamp(inf[o.org] + gain);
        const accordWith = new Set(activeTreaties(match, o.org, 'accord').map((t) => partnerOf(t, o.org)));
        for (const a of ALLIANCES) if (a !== o.org && !accordWith.has(a)) inf[a] = clamp(inf[a] - 3);
        log(o, true, `outreach in ${cname(c)} (+${gain} influence).`);
        break;
      }
      case 'aid': {
        r.stability += 20 * m;
        r.pressure -= 10 * m;
        r.confidence += 10;
        if (r.collapsed) r.recovery += 1;
        treat(match, reg, m);
        rollout(match, reg, ROLLOUT.aid * m);
        org.reputation = clamp(org.reputation + 3 + (r.controller && r.controller !== o.org ? 2 : 0));
        addEvent(match, `${o.org} delivered international assistance to ${rname(reg)}.`);
        log(o, true, `delivered assistance to ${rname(reg)}.`);
        break;
      }
      case 'research': {
        const gain = cureResearch(match, o.org, o.target, m);
        org.research += 1;
        const st = w.outbreak.strains[o.target];
        log(o, gain > 0, gain > 0 ? `cure research on ${st.name} (+${Math.round(gain)}, cure ${Math.round(st.cure)}%).` : `research on ${st.name} had no effect.`);
        break;
      }
      case 'quarantine':
        w.outbreak.quarantine[reg] = o.org;
        addEvent(match, `${o.org} placed ${rname(reg)} under quarantine.`, null, 'outbreak', { headline: `${rname(reg).toUpperCase()} SEALED OFF by ${o.org}`, region: reg });
        log(o, true, `quarantined ${rname(reg)}.`);
        break;
      case 'lift':
        w.outbreak.quarantine[reg] = null;
        addEvent(match, `${o.org} lifted the quarantine on ${rname(reg)}.`, null, 'outbreak');
        log(o, true, `lifted the quarantine on ${rname(reg)}.`);
        break;
      case 'recover':
        r.recovery += 1;
        log(o, true, `recovery programme in ${rname(reg)} (progress ${r.recovery}/${RECOVERY.progress}).`);
        break;
      // ---------------------------------------------------------------- phase 4
      case 'organise': {
        const halved = isCounteredHere(reg);
        if (halved && match.rng.chance(0.5)) { log(o, false, `failed to organise in ${rname(reg)} under counterintelligence.`); break; }
        if (r.cells[o.org] >= MAX_CELLS) { log(o, false, `${rname(reg)} is saturated.`); break; }
        r.cells[o.org] += 1;
        checkNonAggression(match, o, reg, null);
        log(o, true, `organised a cell in ${rname(reg)} (${r.cells[o.org]} cells).`);
        break;
      }
      case 'agitate': {
        if (r.cells[o.org] < 1) { log(o, false, `agitation in ${rname(reg)} failed: no cells left.`); break; }
        checkNonAggression(match, o, reg, null);
        const f = (isCounteredHere(reg) ? 0.5 : 1) * m;
        const cells = r.cells[o.org];
        const routeBonus = o.org === 'PLF' && ROUTE_REGIONS.has(reg) ? 4 : 0;
        const p = (8 + 2 * cells + routeBonus) * f * (1 - r.infra / 250);
        r.pressure += p;
        r.stability -= (4 + cells) * f;
        r.confidence -= 5 * f;
        org.exposure = clamp(org.exposure + 2);
        log(o, true, `agitated in ${rname(reg)} (+${Math.round(p)} pressure).`);
        break;
      }
      case 'subvert': {
        if (r.cells[o.org] < 2) { log(o, false, `subversion in ${cname(o.target)} failed: too few cells.`); break; }
        checkNonAggression(match, o, reg, o.target);
        const inf = w.influence[o.target];
        const lead = ALLIANCES.slice().sort((a, b) => inf[b] - inf[a])[0];
        const loss = Math.round(12 * (isCounteredHere(reg) ? 0.5 : 1) * m);
        inf[lead] = clamp(inf[lead] - loss);
        org.exposure = clamp(org.exposure + 4);
        report(match, lead, `Institutions in ${cname(o.target)} were subverted: your influence -${loss}.`);
        log(o, true, `subverted institutions in ${cname(o.target)} (${lead} -${loss}).`);
        break;
      }
      case 'seed': {
        const c = o.target;
        if (w.regions[COUNTRY[c].region].cells[o.org] < 1) { log(o, false, `seeding in ${cname(c)} failed: no cell in the region.`); break; }
        seed(match, o.org, c, isCounteredHere(COUNTRY[c].region) ? 1 : 2);
        org.exposure = clamp(org.exposure + 4);
        log(o, true, `seeded ${w.outbreak.strains[o.org].name} in ${cname(c)}.`);
        break;
      }
      case 'disinfo': {
        if (r.cells[o.org] < 1) { log(o, false, `disinformation in ${rname(reg)} failed: no cells left.`); break; }
        const f = (isCounteredHere(reg) ? 0.5 : 1) * m;
        rollout(match, reg, -ROLLOUT.disinfo * f);
        r.confidence -= 8 * f;
        org.exposure = clamp(org.exposure + 2);
        log(o, true, `disinformation campaign in ${rname(reg)}: cure rollout set back.`);
        break;
      }
      case 'variant': {
        const ok = engineerVariant(match, o.org);
        org.exposure = clamp(org.exposure + 6);
        log(o, ok, ok ? `engineered ${w.outbreak.strains[o.org].name}.` : 'the variant failed to take hold.');
        break;
      }
      case 'puppet': {
        if (r.cells[o.org] < PUPPET.cells || (r.stability >= PUPPET.stability && !r.collapsed) || r.puppet) {
          log(o, false, `the coup in ${rname(reg)} failed.`); break;
        }
        const was = r.controller;
        r.puppet = o.org;
        r.puppetSince = match.round;
        r.controller = null;
        r.contested = false;
        org.exposure = clamp(org.exposure + 8);
        if (was) report(match, was, `A puppet government seized ${rname(reg)}: you lose control until it falls.`);
        addEvent(match, `A shadow regime has taken over ${rname(reg)}${was ? ` (${was} loses control)` : ''}. Counterintelligence or stability 70 will topple it.`, null, 'major',
          { headline: `SHADOW REGIME SEIZES ${rname(reg).toUpperCase()}`, region: reg, breaking: true });
        log(o, true, `installed a puppet government in ${rname(reg)}.`);
        break;
      }
      case 'recruit':
        org.funds += 3;
        log(o, true, 'raised 3 funds.');
        break;
      // ---------------------------------------------------------------- phase 5
      case 'accuse': {
        const target = player(o.target);
        const accuser = player(o.playerId);
        if (target?.secret?.doubleAgent && !target.exposed) {
          target.exposed = true;
          target.cp = Math.max(0, (target.cp || 0) - 2);
          org.reputation = clamp(org.reputation + 5);
          match.history.accusations.push({ round, by: o.playerId, target: o.target, correct: true });
          addEvent(match, `An internal investigation exposed ${target.name} as an agent of ${target.secret.doubleAgent.network}.`, [o.org, target.secret.doubleAgent.network]);
          addEvent(match, `A double agent inside ${o.org} has been exposed.`, null, 'major', { headline: `MOLE UNMASKED inside ${o.org}`, breaking: true });
          log(o, true, `accusation against ${target?.name} confirmed.`);
        } else {
          org.reputation = clamp(org.reputation - 5);
          match.history.accusations.push({ round, by: o.playerId, target: o.target, correct: false });
          addEvent(match, `${accuser?.name}'s accusation against ${target?.name} found no evidence. Reputation -5.`, [o.org]);
          log(o, false, `accusation against ${target?.name} found no evidence.`);
        }
        break;
      }
      default:
        break;
    }
    if (r) clampRegion(r);
  }
}

/** The cycle clock ran out: everything that happens once per cycle. */
export function endCycle(match) {
  const w = match.world;
  const round = match.round;
  // Make sure the outbreak covered exactly one cycle's worth of progress.
  advanceOutbreak(match, 1 - w.outbreak.progress);
  if (round === 1) autoSeed(match);
  w.outbreak.progress = 0;
  worldUpdate(match);
  collapseAndRecovery(match);
  treatyUpkeep(match);
  puppetUpkeep(match);
  const before = Object.fromEntries(Object.entries(w.regions).map(([id, r]) => [id, r.controller]));
  recomputeControl(w);
  for (const [id, was] of Object.entries(before)) {
    if (was && w.regions[id].controller !== was) personaReact(match, 'lostRegion', was, { region: rname(id) });
  }
  updateOrgStatus(match);
  income(match);
  scoreMissions(match);
  const g = globalOutcome(w, false);
  match.history.crisis.push({ round, ...g });
  // Score snapshot per cycle, so each organisation can see what moved its score.
  const sc = orgScores(match, g);
  (match.history.scores ||= []).push({ round, scores: Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, v])) });
  advance(match);
  if (match.phase !== 'finished') dealMissions(match);
}

function worldUpdate(match) {
  const w = match.world;
  const e = match.epoch;
  const before = Object.fromEntries(REGION_IDS.map((id) => [id, w.regions[id].pressure]));
  for (const id of REGION_IDS) {
    const r = w.regions[id];
    const cells = NETWORKS.reduce((s, n) => s + r.cells[n], 0);
    if (e >= 2) r.pressure += cells * (e >= 3 ? 2.5 : 1.5) * (1 - r.infra / 250);
    if (e >= 3 && cells > 0) r.pressure += 1;
    // Pressure slowly eases back towards a baseline of 20 when nothing feeds it.
    r.pressure -= Math.max(0, (r.pressure - 20) * 0.1);
    if (r.pressure < 30) r.stability += 2;
    if (r.pressure > 50) r.stability -= Math.round((r.pressure - 50) / 10);
    if (r.pressure > 60) r.confidence -= 3;
    if (r.stability > 70) r.confidence += 1;
    if (r.confidence < 30) r.stability -= 3;
    for (const a of ALLIANCES) r.intel[a] -= e === 1 ? 5 : 10;
  }
  if (e >= 2) {
    const threshold = e === 2 ? 70 : 60;
    const amount = e === 2 ? 3 : e === 3 ? 4 : 5;
    for (const id of REGION_IDS) {
      if (before[id] < threshold) continue;
      for (const nb of REGION[id].adjacent) {
        if (before[nb] < before[id]) w.regions[nb].pressure += amount * (1 - w.regions[nb].infra / 250);
      }
    }
  }
  for (const id of REGION_IDS) clampRegion(w.regions[id]);
}

function collapseAndRecovery(match) {
  const w = match.world;
  const limit = match.epoch >= 3 ? COLLAPSE.crisisStability : COLLAPSE.stability;
  for (const id of REGION_IDS) {
    const r = w.regions[id];
    if (!r.collapsed && (r.stability <= limit || r.pressure >= COLLAPSE.pressure)) {
      const was = r.controller;
      r.collapsed = true;
      r.collapsedRound = match.round;
      r.recovery = 0;
      r.stability = Math.min(r.stability, limit);
      r.confidence = clamp(r.confidence - 10);
      if (was) for (const cid of REGION[id].members) w.influence[cid][was] = clamp(w.influence[cid][was] - 10);
      for (const n of NETWORKS) if (r.cells[n] > 0) w.orgs[n].funds += 2;
      match.history.collapses.push({ round: match.round, region: id, controller: was });
      addEvent(match, `${rname(id)} has collapsed into emergency administration${was ? ` (${was} loses influence)` : ''}.`, null, 'major',
        { headline: `${rname(id).toUpperCase()} COLLAPSES — emergency rule declared`, region: id, breaking: true });
    } else if (r.collapsed && r.collapsedRound < match.round) {
      if (r.recovery >= RECOVERY.progress && r.stability >= RECOVERY.stability && r.pressure <= RECOVERY.pressure) {
        r.collapsed = false;
        r.recovery = 0;
        r.stability = Math.max(r.stability, 40);
        match.history.recoveries.push({ round: match.round, region: id });
        addEvent(match, `${rname(id)} has recovered from collapse.`, null, 'major', { headline: `${rname(id).toUpperCase()} RISES FROM THE ASHES`, region: id });
      }
    }
  }
}

function updateOrgStatus(match) {
  const w = match.world;
  for (const a of ALLIANCES) {
    const held = controlledBy(w, a).filter((r) => !r.collapsed).length;
    const emergency = held === 0;
    if (emergency !== w.orgs[a].emergency) {
      w.orgs[a].emergency = emergency;
      addEvent(match, emergency
        ? `${a} has lost control of every stable region and enters emergency administration.`
        : `${a} has restored regular administration.`, null, 'major');
    }
  }
  for (const n of NETWORKS) {
    const o = w.orgs[n];
    o.exposure = clamp(o.exposure - 2);
    if (o.exposure >= 80) {
      const strongest = Object.values(w.regions).filter((r) => r.cells[n] > 0).sort((a, b) => b.cells[n] - a.cells[n])[0];
      if (strongest) strongest.cells[n] -= 1;
      o.exposure = clamp(o.exposure - 20);
      addEvent(match, `${n} is badly exposed and loses a cell${strongest ? ` in ${rname(strongest.id)}` : ''}.`);
    }
  }
}

/** Puppet regimes fall once the region is stable again. */
function puppetUpkeep(match) {
  for (const [id, r] of Object.entries(match.world.regions)) {
    if (r.puppet && r.stability >= PUPPET.freeAt && !r.collapsed) {
      addEvent(match, `The ${r.puppet} puppet government in ${rname(id)} collapsed under a stable population.`, null, 'major',
        { headline: `${rname(id).toUpperCase()} THROWS OFF ITS PUPPET REGIME`, region: id });
      report(match, r.puppet, `Your puppet government in ${rname(id)} fell: stability reached ${PUPPET.freeAt}.`);
      r.puppet = null;
    }
  }
}

function income(match) {
  const w = match.world;
  for (const a of ALLIANCES) {
    const own = controlledBy(w, a).filter((r) => !r.collapsed);
    const inc = (w.orgs[a].emergency ? 3 : 3 + own.reduce((s, r) => s + Math.round((r.value / 2) * (w.outbreak.quarantine[r.id] ? 0.5 : 1)), 0)) + (a === 'WATO' || a === 'CEC' ? 2 : 0);
    w.orgs[a].funds += Math.min(20, inc);
    report(match, a, `Income: +${Math.min(20, inc)} funds from ${own.length} controlled region${own.length === 1 ? '' : 's'}.`);
  }
  for (const n of NETWORKS) {
    const strong = Object.values(w.regions).filter((r) => r.cells[n] >= 2).length;
    const puppets = Object.values(w.regions).filter((r) => r.puppet === n).length;
    // PLF's smuggling routes pay a steady +2.
    const inc = 3 + Math.min(8, strong) + PUPPET.income * puppets + (n === 'PLF' ? 2 : 0);
    w.orgs[n].funds += inc;
    report(match, n, `Income: +${inc} funds.`);
  }
}

/** Move to the next round or finish the match. */
function advance(match) {
  const w = match.world;
  const g = globalOutcome(w, false);
  if (g.side === 'crisis') {
    finish(match, `Special endgame: ${g.reason}.`);
    return;
  }
  const total = match.totalCycles ?? ROUNDS;
  if (match.round >= total) {
    finish(match, `Cycle ${total} complete.`);
    return;
  }
  match.round += 1;
  // Epochs stretch over the match length (four epochs in 12 cycles, or in 8 for a skirmish).
  const newEpoch = epochOf(Math.ceil((match.round * ROUNDS) / total));
  if (newEpoch !== match.epoch) {
    match.epoch = newEpoch;
    const e = EPOCHS[newEpoch - 1];
    addEvent(match, `Epoch ${['I', 'II', 'III', 'IV'][newEpoch - 1]} — ${e.name}. ${e.summary}`, null, 'epoch', { headline: `A NEW ERA: ${e.name.toUpperCase()}` });
  }
  match.nextModifiers = {};
  match.modifiers = match.nextModifiers;
  match.nextModifiers = {};
  match.phase = (match.ceasefireCycles ?? CEASEFIRE_CYCLES).includes(match.round) ? 'ceasefire' : 'live';
}

function drawGlobalEvent(match) {
  const ev = match.rng.pick(GLOBAL_EVENTS);
  const region = match.world.regions[match.rng.pick(REGION_IDS)];
  ev.apply(match, region);
  clampRegion(region);
  addEvent(match, `Global event: ${ev.text.replace('{region}', rname(region.id))}`, null, 'global');
  match.world.globalEvents.push({ round: match.round, id: ev.id, region: region.id });
}

export function finish(match, reason) {
  recomputeControl(match.world);
  match.phase = 'finished';
  match.outcome = finalOutcome(match);
  match.outcome.reason = reason;
  const o = match.outcome;
  const g = o.global.side === 'coalition' ? 'The alliances contained the crisis'
    : o.global.side === 'crisis' ? 'The crisis prevailed' : 'The crisis ended in a fragile stalemate';
  addEvent(match, `${reason} ${g}. Organisation victory: ${o.winner}${o.coWinner ? ` with ${o.coWinner} (negotiated)` : ''}.`, null, 'major');
}

export { ACTIONS };
