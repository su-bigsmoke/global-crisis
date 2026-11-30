// Move candidates with reasons. The AI plays the first valid ones; human players see the same list as
// "recommended moves". Candidate generation takes a chooser so suggestions are deterministic and never
// consume the match RNG.
import { ALLIANCES, NETWORKS, ACTIONS, INFECTED, TRAIT_COST, TRAIT_MAX } from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_COUNTRIES, isAdjacent } from '../data.js';
import { validateOrder, submitOrder, apUsed } from './orders.js';
import { acceptOrReject, activeTreaties, partnerOf } from './diplomacy.js';
import { evolve, totalRegionInfection, strainShare, countriesInfected, regionInfection } from './outbreak.js';

const rn = (id) => REGION[id]?.name ?? id;
const cn = (id) => COUNTRY[id]?.name ?? id;
const FIXED = { int: (lo) => lo, chance: () => true };

/** Ordered list of { action, target, why } for this player's organisation. */
export function candidates(match, player, choose = FIXED) {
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
    if (target && (strainShare(ob, target.network) >= 0.3 || choose.chance(0.7))) {
      out.unshift({ action: 'research', target: target.network,
        why: `${target.name} is in ${countriesInfected(ob, target.network)} countries (cure ${Math.round(target.cure)}%). Research earns cure credit.` });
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
    const detected = mine.filter((r) => r.intel[org] >= 50 && NETWORKS.some((n) => r.cells[n] > 0)).sort((a, b) => b.pressure - a.pressure)[0];
    if (detected) add('counterintel', detected.id, `Network cells are operating in ${rn(detected.id)}: dismantle them.`);
    const hot = regions.filter((r) => r.intel[org] < 50).sort((a, b) => b.pressure - a.pressure)[0];
    if (hot) add('investigate', hot.id, `${rn(hot.id)} has the most unexplained pressure (${Math.round(hot.pressure)}): look for cells and hidden strains.`);
    if (atRisk[1]) add('stabilise', atRisk[1].id, `Keep ${rn(atRisk[1].id)} steady (stability ${Math.round(atRisk[1].stability)}).`);
    if (mine.length) {
      const d = mine[choose.int(0, mine.length - 1)];
      add('develop', d.id, `Infrastructure in ${rn(d.id)} damps both crisis pressure and infection growth.`);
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
      if (front && org.funds >= 5) {
        const c = REGION_COUNTRIES[front.id].slice().sort((a, b) => b.population - a.population)[0];
        add('seed', c.id, `Open a second front: ${strain.name} has not reached ${rn(front.id)} yet.`);
      }
    }
    if (org.funds < 2) add('recruit', null, `Funds are low (${org.funds}): raise 3.`);
    if (org.exposure >= 60 && home) add('conceal', home.id, `Exposure is ${Math.round(org.exposure)}: hide your strongest cells in ${rn(home.id)}.`);
    const targets = held.filter((r) => !naps.has(r.controller)).sort((a, b) => b.cells[net] - a.cells[net] || b.value - a.value);
    if (targets[0]) add('agitate', targets[0].id, `${targets[0].cells[net]} cells in ${rn(targets[0].id)}: agitation raises pressure and drains stability.`);
    const frontier = Object.keys(REGION)
      .filter((id) => w.regions[id].cells[net] === 0 && held.some((r) => isAdjacent(r.id, id)))
      .sort((a, b) => w.regions[b].value - w.regions[a].value);
    if (frontier.length) {
      const f = frontier[choose.int(0, Math.min(2, frontier.length - 1))];
      add('organise', f, `Expand into ${rn(f)}: it borders your network and has economic value ${w.regions[f].value}.`);
    }
    const weak = held.find((r) => r.cells[net] === 1);
    if (weak) add('organise', weak.id, `Reinforce ${rn(weak.id)} to 2 cells: unlocks subversion and more income.`);
    if (targets[1]) add('agitate', targets[1].id, `Keep up the pressure in ${rn(targets[1].id)}.`);
    add('recruit', null, 'Raise 3 funds for later operations.');
  }
  return out;
}

/** Up to `n` valid, not-yet-queued recommendations for a player (no side effects). */
export function suggestions(match, player, n = 3) {
  if (match.phase !== 'orders' || !match.world || !player?.org || player.isAI) return [];
  const left = player.ap - apUsed(match, player.id);
  if (left <= 0) return [];
  const queued = new Set(match.orders.filter((o) => o.playerId === player.id && o.round === match.round).map((o) => `${o.action}|${o.target}`));
  const seen = new Set();
  const out = [];
  for (const c of candidates(match, player)) {
    const k = `${c.action}|${c.target}`;
    if (seen.has(k) || queued.has(k)) continue;
    seen.add(k);
    if (validateOrder(match, player, c.action, c.target)) continue;
    out.push({ ...c, label: ACTIONS[c.action].label, ap: ACTIONS[c.action].ap });
    if (out.length >= n) break;
  }
  return out;
}

export function aiOrders(match, player) {
  const rng = match.rng;
  for (const c of candidates(match, player, { int: (lo, hi) => rng.int(lo, hi), chance: (p) => rng.chance(p) })) {
    if (apUsed(match, player.id) >= player.ap) break;
    if (c.target == null && c.action !== 'recruit') continue;
    if (!validateOrder(match, player, c.action, c.target)) submitOrder(match, player, c.action, c.target);
  }
  if (NETWORKS.includes(player.org)) aiEvolve(match, player);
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
  else accept = match.rng.chance(0.65);
  acceptOrReject(match, t, accept);
}
