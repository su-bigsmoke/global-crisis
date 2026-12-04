// Move candidates with reasons. The AI plays the first valid ones; human players see the same list as
// "recommended moves". Candidate generation takes a chooser so suggestions are deterministic and never
// consume the match RNG.
import { ALLIANCES, NETWORKS, ACTIONS, INFECTED, TRAIT_COST, TRAIT_MAX, MAX_CONCURRENT_OPS, answersFlashpoint, PUPPET, VARIANTS_MAX } from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_COUNTRIES, isAdjacent } from '../data.js';
import { validateOrder, startOp, runningOps, cpOf } from './orders.js';
import { moveTeam, travelSeconds, canSeeTeam } from './teams.js';
import { acceptOrReject, activeTreaties, partnerOf } from './diplomacy.js';
import { personaAccepts, leaderOrg, LEADERS } from './personas.js';
import { evolve, totalRegionInfection, strainShare, countriesInfected, regionInfection } from './outbreak.js';

const rn = (id) => REGION[id]?.name ?? id;
const cn = (id) => COUNTRY[id]?.name ?? id;
const FIXED = { int: (lo) => lo, chance: () => true };

/** Ordered list of { action, target, why } for this player's organisation. */
export function candidates(match, player, choose = FIXED, stance = 'neutral') {
  const w = match.world;
  const regions = Object.values(w.regions);
  const out = [];
  const add = (action, target, why) => out.push({ action, target, why });
  const ob = w.outbreak;
  if (ALLIANCES.includes(player.org)) {
    const org = player.org;
    const mine = regions.filter((r) => r.controller === org || (r.controlShare?.[org] ?? 0) >= 25);
    const risk = (r) => r.pressure - r.stability / 2;
    const atRisk = mine.slice().sort((a, b) => risk(b) - risk(a));
    const collapsed = mine.find((r) => r.collapsed);
    if (collapsed) {
      add('aid', collapsed.id, `${rn(collapsed.id)} has collapsed: assistance restores stability and counts towards recovery.`);
      add('recover', collapsed.id, `Recovery ${collapsed.recovery}/2 in ${rn(collapsed.id)}: two programmes reopen it once stable.`);
    }
    // Alliances split the cure work: with two live strains, WATO and SCC take the larger, EAC and CEC the other.
    const live = Object.values(ob.strains).filter((s) => s.detectedRound && !s.cured)
      .sort((a, b) => strainShare(ob, b.network) - strainShare(ob, a.network));
    const target = live.length ? live[ALLIANCES.indexOf(org) % 2 % live.length] : null;
    // Flashpoints: answering with an operation is often the fastest response.
    for (const fp of (match.flashpoints ?? []).filter((f) => f.status === 'open')) {
      const left = Math.round((fp.expiresAt - (match.now ? match.now() : Date.now())) / 1000);
      add(fp.action, fp.region, `Flashpoint: "${fp.title}" (${left}s left). ${ACTIONS[fp.action].label} there answers it for influence and reputation.`);
    }
    if (target && (strainShare(ob, target.network) >= 0.3 || choose.chance(0.7))) {
      out.unshift({ action: 'research', target: target.network,
        why: `${target.name} is in ${countriesInfected(ob, target.network)} countries (cure ${Math.round(target.cure)}%). Research earns cure credit.` });
    }
    // Puppet regimes: topple them where you have a stake.
    const puppet = regions.filter((r) => r.puppet && ((r.controlShare?.[org] ?? 0) >= 15 || r.intel[org] >= 40))
      .sort((a, b) => b.value - a.value)[0];
    if (puppet) out.push({ action: 'counterintel', target: puppet.id, why: `${puppet.puppet} runs a puppet regime in ${rn(puppet.id)}: counterintelligence topples it and lets you take control again.` });
    // Cure rollout: push it where a cured strain is still burning.
    const curedS = Object.values(ob.strains).filter((s) => s.cured && !s.eradicated);
    if (curedS.length) {
      const slow = mine.map((r) => ({ r, gap: Math.max(...curedS.map((s) => (regionInfection(ob, r.id, s.network) >= 1 ? 100 - (s.rollout?.[r.id] ?? 0) : 0))) }))
        .filter((x) => x.gap >= 40).sort((a, b) => b.gap - a.gap)[0];
      if (slow) add('aid', slow.r.id, `The cure has only reached ${100 - Math.round(slow.gap)}% of ${rn(slow.r.id)}: assistance pushes the rollout +30 and stops a flare-up.`);
    }
    const sick = mine.filter((r) => r.controller === org && totalRegionInfection(ob, r.id) >= 15 && !ob.quarantine[r.id])
      .sort((a, b) => totalRegionInfection(ob, b.id) - totalRegionInfection(ob, a.id))[0];
    if (sick) add('quarantine', sick.id, `Infection in ${rn(sick.id)} is ${Math.round(totalRegionInfection(ob, sick.id))}%: quarantine cuts spread by 70%.`);
    const healed = mine.find((r) => ob.quarantine[r.id] === org && totalRegionInfection(ob, r.id) < 3);
    if (healed) add('lift', healed.id, `${rn(healed.id)} is nearly clear: lifting the quarantine restores full income.`);
    if (atRisk[0] && (atRisk[0].pressure >= 45 || atRisk[0].stability <= 45)) {
      add('stabilise', atRisk[0].id, `${rn(atRisk[0].id)} is fragile (stability ${Math.round(atRisk[0].stability)}, pressure ${Math.round(atRisk[0].pressure)}).`);
    }
    const swing = regions
      .filter((r) => !r.collapsed && (r.contested || r.controller === org || (r.controlShare?.[org] ?? 0) >= 18))
      .flatMap((r) => REGION_COUNTRIES[r.id])
      .filter((c) => w.alignment[c.id]?.alliance !== org)
      .sort((a, b) => b.economicWeight - a.economicWeight || w.influence[b.id][org] - w.influence[a.id][org]);
    if (swing.length) {
      const c = swing[choose.int(0, Math.min(3, swing.length - 1))];
      add('outreach', c.id, `${c.name} is not aligned with you yet (your influence ${Math.round(w.influence[c.id][org])}); winning it strengthens your hold on ${rn(c.region)}.`);
    }
    // Rivalry: AI leaders go after a human who is pulling ahead, contesting the countries they hold.
    const lead = match.players.some((p) => !p.isAI) ? leaderOrg(match) : null;
    if (player.isAI && lead && lead !== org && ALLIANCES.includes(lead) && match.players.some((p) => !p.isAI && p.org === lead)
      && choose.chance((LEADERS[org]?.aggression ?? 0.5) * 0.6)) {
      const steal = regions.filter((r) => (r.controlShare?.[org] ?? 0) >= 12 && (r.controller === lead || r.contested))
        .flatMap((r) => REGION_COUNTRIES[r.id]).filter((c) => w.alignment[c.id]?.alliance === lead)
        .sort((a, b) => b.economicWeight - a.economicWeight)[0];
      if (steal) out.unshift({ action: 'outreach', target: steal.id, why: `${lead} is leading: contest ${steal.name}.` });
    }
    const detected = mine.filter((r) => r.intel[org] >= 50 && NETWORKS.some((n) => r.cells[n] > 0)).sort((a, b) => b.pressure - a.pressure)[0];
    if (detected) add('counterintel', detected.id, `Network cells are operating in ${rn(detected.id)}: dismantle them.`);
    const hot = regions.filter((r) => r.intel[org] < 50).sort((a, b) => b.pressure - a.pressure)[0];
    if (hot) add('investigate', hot.id, `${rn(hot.id)} has the most unexplained pressure (${Math.round(hot.pressure)}): look for cells and hidden strains.`);
    if (atRisk[1]) add('stabilise', atRisk[1].id, `Keep ${rn(atRisk[1].id)} steady (stability ${Math.round(atRisk[1].stability)}).`);
    if (mine.length) {
      const d = mine[choose.int(0, mine.length - 1)];
      add('develop', d.id, `Infrastructure in ${rn(d.id)} damps both crisis pressure and infection growth.`);
    }
    if (stance === 'aggressive') {
      const rival = regions
        .filter((r) => !r.collapsed && r.controller !== org)
        .sort((a, b) => b.value - a.value)
        .flatMap((r) => REGION_COUNTRIES[r.id])
        .filter((c) => w.alignment[c.id]?.alliance !== org)
        .sort((a, b) => b.economicWeight - a.economicWeight || w.influence[b.id][org] - w.influence[a.id][org])[0];
      if (rival) out.unshift({ action: 'outreach', target: rival.id, why: `Aggressive push: contest ${rival.name} in ${rn(rival.region)} to expand your reach.` });
      const anyCell = regions.filter((r) => r.intel[org] >= 50 && NETWORKS.some((n) => r.cells[n] > 0)).sort((a, b) => b.pressure - a.pressure)[0];
      if (anyCell) add('counterintel', anyCell.id, `Strike spotted network cells in ${rn(anyCell.id)}.`);
    } else if (stance === 'defensive') {
      if (atRisk[0]) out.unshift({ action: 'stabilise', target: atRisk[0].id, why: `Defensive priority: shore up ${rn(atRisk[0].id)} (stability ${Math.round(atRisk[0].stability)}, pressure ${Math.round(atRisk[0].pressure)}).` });
      const lowInfra = mine.filter((r) => !r.collapsed).sort((a, b) => a.infra - b.infra)[0];
      if (lowInfra) add('develop', lowInfra.id, `Defensive investment: raise infrastructure in ${rn(lowInfra.id)} (${Math.round(lowInfra.infra)}) to damp pressure growth.`);
      const darkHome = mine.filter((r) => r.intel[org] < 50).sort((a, b) => a.intel[org] - b.intel[org])[0];
      if (darkHome) add('investigate', darkHome.id, `Secure your territory: raise intelligence coverage in ${rn(darkHome.id)} (${Math.round(darkHome.intel[org])}).`);
    }
  } else if (NETWORKS.includes(player.org)) {
    const net = player.org;
    const org = w.orgs[net];
    const naps = new Set(activeTreaties(match, net, 'non-aggression').map((t) => partnerOf(t, net)));
    const held = regions.filter((r) => r.cells[net] > 0);
    const strain = ob.strains[net];
    const home = held.slice().sort((a, b) => b.cells[net] - a.cells[net] || b.value - a.value)[0];
    if (!strain.seeded && home) {
      const c = REGION_COUNTRIES[home.id].slice().sort((a, b) => b.population - a.population)[0];
      add('seed', c.id, `Release ${strain.name} in ${c.name}, the most populous country where you hold cells. Free the first time.`);
    } else if (strain.seeded && !strain.cured) {
      const front = held.filter((r) => regionInfection(ob, r.id, net) < INFECTED).sort((a, b) => b.value - a.value)[0];
      if (front && org.funds >= 5 && countriesInfected(ob, net) < 25) {
        const c = REGION_COUNTRIES[front.id].slice().sort((a, b) => b.population - a.population)[0];
        add('seed', c.id, `Open a second front: ${strain.name} has not reached ${rn(front.id)} yet.`);
      }
    }
    // After a cure: fight back.
    if (strain.cured && (strain.variants ?? 0) < VARIANTS_MAX && org.funds >= 8 && strain.curedRound < match.round) {
      out.unshift({ action: 'variant', target: null, why: `${strain.name} was cured. A variant undoes half the cure and cuts the rollout: you are back in the game.` });
    }
    // Shadow government: seize unstable regions where you are strong.
    const coup = held.filter((r) => !r.puppet && r.cells[net] >= PUPPET.cells && (r.stability < PUPPET.stability || r.collapsed))
      .sort((a, b) => b.value - a.value)[0];
    if (coup && org.funds >= 6) out.unshift({ action: 'puppet', target: coup.id, why: `${rn(coup.id)} is unstable (${Math.round(coup.stability)}) and you hold ${coup.cells[net]} cells: install a puppet government. It is worth points, funds and denies the alliances control.` });
    const build = held.filter((r) => !r.puppet && r.cells[net] === PUPPET.cells - 1 && r.stability < 60).sort((a, b) => a.stability - b.stability)[0];
    if (build) add('organise', build.id, `A third cell in ${rn(build.id)} (stability ${Math.round(build.stability)}) sets up a puppet government.`);
    if (org.funds < 2) add('recruit', null, `Funds are low (${org.funds}): raise 3.`);
    const frontier = Object.keys(REGION)
      .filter((id) => w.regions[id].cells[net] === 0 && held.some((r) => isAdjacent(r.id, id)))
      .sort((a, b) => w.regions[b].value - w.regions[a].value);
    if (frontier.length) {
      const f = frontier[choose.int(0, Math.min(2, frontier.length - 1))];
      add('organise', f, `Expand into ${rn(f)}: it borders your network and has economic value ${w.regions[f].value}.`);
    }
    const targets = held.filter((r) => !naps.has(r.controller)).sort((a, b) => b.cells[net] - a.cells[net] || b.value - a.value);
    if (targets[0]) add('agitate', targets[0].id, `${targets[0].cells[net]} cells in ${rn(targets[0].id)}: agitation raises pressure and drains stability.`);
    const curedAny = Object.values(ob.strains).filter((s) => s.cured && !s.eradicated);
    if (curedAny.length) {
      const fight = held.map((r) => ({ r, cov: Math.max(...curedAny.map((s) => (regionInfection(ob, r.id, s.network) >= 1 ? s.rollout?.[r.id] ?? 0 : -1))) }))
        .filter((x) => x.cov >= 15).sort((a, b) => b.cov - a.cov)[0];
      if (fight) add('disinfo', fight.r.id, `The cure has reached ${Math.round(fight.cov)}% of ${rn(fight.r.id)}: a disinformation campaign sets it back 25 and keeps the infection alive.`);
    }
    if (org.exposure >= 60 && home) add('conceal', home.id, `Exposure is ${Math.round(org.exposure)}: hide your strongest cells in ${rn(home.id)}.`);
    const weak = held.find((r) => r.cells[net] === 1);
    if (weak) add('organise', weak.id, `Reinforce ${rn(weak.id)} to 2 cells: unlocks subversion and more income.`);
    if (targets[1]) add('agitate', targets[1].id, `Keep up the pressure in ${rn(targets[1].id)}.`);
    add('recruit', null, 'Raise 3 funds for later operations.');
    if (stance === 'aggressive') {
      const subvertTarget = held
        .filter((r) => r.cells[net] >= 2 && !naps.has(r.controller))
        .flatMap((r) => REGION_COUNTRIES[r.id])
        .filter((c) => w.alignment[c.id]?.alliance)
        .sort((a, b) => b.economicWeight - a.economicWeight)[0];
      if (subvertTarget) add('subvert', subvertTarget.id, `Subvert ${subvertTarget.name}: strip 12 influence from its leading alliance.`);
      const hotTarget = targets.slice().sort((a, b) => b.pressure - a.pressure || a.stability - b.stability)[0];
      if (hotTarget) out.unshift({ action: 'agitate', target: hotTarget.id, why: `Push ${rn(hotTarget.id)} toward collapse (pressure ${Math.round(hotTarget.pressure)}, stability ${Math.round(hotTarget.stability)}).` });
    } else if (stance === 'defensive') {
      if (org.exposure >= 25 && home) out.unshift({ action: 'conceal', target: home.id, why: `Keep a low profile: conceal cells in ${rn(home.id)} and drop exposure.` });
      if (org.funds < 5) add('recruit', null, `Build a reserve (${org.funds} funds) for concealment or emergencies.`);
      const targetAlliance = ALLIANCES.slice().sort((a, b) => (w.orgs[b].controlled - w.orgs[a].controlled))[0];
      if (targetAlliance) add('infiltrate', targetAlliance, `Infiltrate ${targetAlliance} to uncover any secret alliances against you.`);
    }
  }
  if (stance === 'neutral') return out;
  const side = ALLIANCES.includes(player.org) ? 'alliance' : 'network';
  const order = STANCE_ORDER[side]?.[stance];
  if (!order) return out;
  const rank = (a) => { const i = order.indexOf(a); return i === -1 ? order.length : i; };
  return out.slice().sort((a, b) => rank(a.action) - rank(b.action));
}

const STANCE_ORDER = {
  alliance: {
    aggressive: ['outreach', 'counterintel', 'research', 'investigate', 'aid', 'recover', 'quarantine', 'stabilise', 'develop', 'lift'],
    defensive: ['aid', 'recover', 'stabilise', 'develop', 'quarantine', 'lift', 'investigate', 'research', 'counterintel', 'outreach'],
  },
  network: {
    aggressive: ['puppet', 'variant', 'seed', 'subvert', 'agitate', 'disinfo', 'organise', 'conceal', 'infiltrate', 'recruit'],
    defensive: ['conceal', 'organise', 'recruit', 'infiltrate', 'seed', 'disinfo', 'puppet', 'variant', 'agitate', 'subvert'],
  },
};

/** Team moves worth making: { team, dest, why }. Deterministic. */
export function teamMoves(match, org, stance = 'neutral') {
  const w = match.world;
  if (!w?.teams) return [];
  const t = match.now ? match.now() : Date.now();
  const out = [];
  const mine = w.teams.filter((x) => x.org === org && !x.dest);
  const claimed = new Set();
  const take = (team, dest, why) => {
    if (!team || claimed.has(team.id) || team.region === dest) return;
    claimed.add(team.id);
    out.push({ team: team.id, label: team.label, dest, why, eta: Math.round(travelSeconds(match, team.region, dest, team.kind)) });
  };
  const addFlashpoints = () => {
    for (const fp of (match.flashpoints ?? []).filter((f) => f.status === 'open')) {
      const left = (fp.expiresAt - t) / 1000;
      if (ALLIANCES.includes(org)) {
        const team = mine.filter((x) => answersFlashpoint(x.kind, fp) && travelSeconds(match, x.region, fp.region, x.kind) < left - 2)
          .sort((a, b) => travelSeconds(match, a.region, fp.region, a.kind) - travelSeconds(match, b.region, fp.region, b.kind))[0];
        if (team) take(team, fp.region, `Answer "${fp.title}": arrives in ${Math.round(travelSeconds(match, team.region, fp.region, team.kind))}s, ${Math.round(left)}s left.`);
      } else {
        const agent = mine.find((x) => travelSeconds(match, x.region, fp.region) < left - 2);
        if (agent && left < 45) take(agent, fp.region, `If nobody answers "${fp.title}", an agent there profits (+4 funds, +3 EP).`);
      }
    }
  };
  if (stance !== 'defensive') addFlashpoints();
  const regions = Object.values(w.regions);
  if (ALLIANCES.includes(org)) {
    const interest = regions.filter((r) => r.controller === org || (r.controlShare?.[org] ?? 0) >= 20);
    const inf = (r) => totalRegionInfection(w.outbreak, r.id, org);
    const sick = interest.filter((r) => inf(r) >= 3).sort((a, b) => inf(b) - inf(a))[0];
    if (sick) take(mine.find((x) => x.kind === 'medical'), sick.id, `Infection in ${rn(sick.id)} is ${Math.round(inf(sick))}%: a medical team slows it and treats cases.`);
    const shaky = interest.slice().sort((a, b) => (b.pressure - b.stability / 2) - (a.pressure - a.stability / 2))[0];
    if (shaky && (shaky.pressure >= 30 || shaky.stability <= 55)) take(mine.find((x) => x.kind === 'stabilisation'), shaky.id, `${rn(shaky.id)} is your most fragile region (stability ${Math.round(shaky.stability)}).`);
    const dark = regions.filter((r) => r.intel[org] < 50).sort((a, b) => b.pressure - a.pressure)[0];
    if (dark) take(mine.find((x) => x.kind === 'intel'), dark.id, `${rn(dark.id)} is tense and unobserved: an intelligence team builds coverage and spots agents.`);
  } else if (stance === 'defensive') {
    const unshielded = regions
      .filter((r) => r.cells[org] >= 1 && !mine.some((x) => x.region === r.id))
      .sort((a, b) => b.cells[org] - a.cells[org] || b.value - a.value);
    for (const agent of mine) {
      const hasCellsHere = (w.regions[agent.region]?.cells[org] ?? 0) >= 2;
      if (hasCellsHere) continue;
      const dest = unshielded.find((r) => !out.some((o) => o.dest === r.id));
      if (dest) take(agent, dest.id, `Shield your cells in ${rn(dest.id)} (${dest.cells[org]} cells) against counterintelligence.`);
    }
  } else {
    const held = new Set(regions.filter((r) => r.cells[org] > 0).map((r) => r.id));
    const targets = regions.filter((r) => !held.has(r.id)).sort((a, b) => b.value - a.value);
    const cooldown = stance === 'aggressive' ? 20_000 : 60_000;
    for (const agent of mine) {
      const dest = targets.find((r) => !out.some((o) => o.dest === r.id));
      if (dest && t - (agent.movedAt || 0) > cooldown) take(agent, dest.id, `Send an agent to ${rn(dest.id)} (value ${dest.value}): it can organise a cell there without a bordering region.`);
    }
  }
  if (stance === 'defensive') addFlashpoints();
  return out;
}

/** Up to `n` valid recommendations for a player (no side effects). Includes team moves. */
export function suggestions(match, player, n = 3, stance = 'neutral') {
  if (match.phase !== 'live' || !match.world || !player?.org || player.isAI) return [];
  const out = [];
  const seen = new Set();
  const running = new Set(runningOps(match, player.id).map((o) => `${o.action}|${o.target}`));
  for (const mv of teamMoves(match, player.org, stance).slice(0, 1)) {
    out.push({ action: 'move', target: mv.dest, team: mv.team, why: mv.why, label: `Move ${mv.label}`, ap: 0, eta: mv.eta });
  }
  for (const c of candidates(match, player, FIXED, stance)) {
    const k = `${c.action}|${c.target}`;
    if (seen.has(k) || running.has(k)) continue;
    seen.add(k);
    if (validateOrder(match, player, c.action, c.target)) continue;
    out.push({ ...c, label: ACTIONS[c.action].label, ap: ACTIONS[c.action].ap, secs: ACTIONS[c.action].secs });
    if (out.length >= n) break;
  }
  return out;
}

/** One real-time decision for an AI delegate: start an operation if affordable; move teams; evolve. */
export function aiAct(match, player) {
  const rng = match.rng;
  let acted = false;
  if (match.phase !== 'live') return false;
  const firstOfOrg = match.players.find((p) => p.isAI && p.org === player.org) === player;
  if (firstOfOrg) {
    for (const mv of teamMoves(match, player.org)) {
      const team = match.world.teams.find((x) => x.id === mv.team);
      if (team && !team.dest && (match.now() - (team.movedAt || 0) > 30_000 || mv.why.includes('"'))) {
        try { moveTeam(match, player, mv.team, mv.dest); acted = true; } catch { /* ignore */ }
      }
    }
  }
  if (cpOf(player) >= 1 && runningOps(match, player.id).length < MAX_CONCURRENT_OPS) {
    for (const c of candidates(match, player, { int: (lo, hi) => rng.int(lo, hi), chance: (p) => rng.chance(p) })) {
      if (c.target == null && c.action !== 'recruit' && c.action !== 'variant') continue;
      const err = validateOrder(match, player, c.action, c.target);
      if (!err) { startOp(match, player, c.action, c.target); acted = true; break; }
      // Save up for the big moves rather than frittering command points away.
      if ((c.action === 'variant' || c.action === 'puppet') && /command points/.test(err)) break;
    }
  }
  if (NETWORKS.includes(player.org)) aiEvolve(match, player);
  return acted;
}

/** Legacy batch helper (tests, tools): start as many operations as command points allow. */
export function aiOrders(match, player) {
  for (let i = 0; i < 4; i++) if (!aiAct(match, player)) break;
  player.ready = true;
}

/** Spend evolution points: transmission first, stealth while undetected, then disruption and resilience. */
export function aiEvolve(match, player) {
  const s = match.world.outbreak.strains[player.org];
  if (!s || s.eradicated) return;
  const order = s.detectedRound ? ['spread', 'resilience', 'disruption', 'spread'] : ['spread', 'stealth', 'spread', 'disruption'];
  for (let guard = 0; guard < 6; guard++) {
    const trait = order.find((t) => s.traits[t] < TRAIT_MAX && s.ep >= TRAIT_COST[s.traits[t]]);
    if (!trait) return;
    evolve(match, player, trait);
  }
}

/** AI answers proposals addressed to organisations with no human players. */
export function aiConsiderTreaty(match, t) {
  const receiver = t.parties[1];
  if (match.players.some((p) => p.org === receiver && !p.isAI)) return;
  const hostile = Object.keys(match.hostilities).includes([...t.parties].sort().join('|'));
  let accept;
  if (hostile) accept = false;
  else if (t.kind === 'resource-exchange') accept = (t.transfer[t.parties[0]] || 0) >= (t.transfer[receiver] || 0);
  else accept = personaAccepts(match, t, receiver);
  acceptOrReject(match, t, accept);
}
