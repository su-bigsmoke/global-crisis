// Lightweight AI for organisation seats without human players. Heuristic, not optimal.
import { ALLIANCES, NETWORKS } from '../../shared/rules.js';
import { REGION, REGION_COUNTRIES, isAdjacent } from '../data.js';
import { validateOrder, submitOrder, apUsed } from './orders.js';
import { acceptOrReject, activeTreaties, partnerOf } from './diplomacy.js';
import { evolve, totalRegionInfection, strainShare } from './outbreak.js';
import { TRAIT_COST, TRAIT_MAX } from '../../shared/rules.js';

function tryOrders(match, player, candidates) {
  for (const [action, target] of candidates) {
    if (apUsed(match, player.id) >= player.ap) return;
    if (target == null && !['recruit'].includes(action)) continue;
    if (!validateOrder(match, player, action, target)) submitOrder(match, player, action, target);
  }
}

export function aiOrders(match, player) {
  const w = match.world;
  const regions = Object.values(w.regions);
  const rng = match.rng;
  if (ALLIANCES.includes(player.org)) {
    const org = player.org;
    const mine = regions.filter((r) => r.controller === org || (r.controlShare?.[org] ?? 0) >= 25);
    const risk = (r) => r.pressure - r.stability / 2;
    const atRisk = mine.slice().sort((a, b) => risk(b) - risk(a));
    const collapsed = mine.find((r) => r.collapsed);
    const cands = [];
    if (collapsed) cands.push(['aid', collapsed.id], ['recover', collapsed.id]);
    const ob = w.outbreak;
    const sick = mine.filter((r) => r.controller === org && totalRegionInfection(ob, r.id) >= 15 && !ob.quarantine[r.id])
      .sort((a, b) => totalRegionInfection(ob, b.id) - totalRegionInfection(ob, a.id))[0];
    if (sick) cands.push(['quarantine', sick.id]);
    const healed = mine.find((r) => ob.quarantine[r.id] === org && totalRegionInfection(ob, r.id) < 3);
    if (healed) cands.push(['lift', healed.id]);
    const target = Object.values(ob.strains).filter((s) => s.detectedRound && !s.cured)
      .sort((a, b) => strainShare(ob, b.network) - strainShare(ob, a.network))[0];
    if (target && (strainShare(ob, target.network) >= 0.3 || rng.chance(0.7))) cands.unshift(['research', target.network]);
    if (atRisk[0] && (atRisk[0].pressure >= 45 || atRisk[0].stability <= 45)) cands.push(['stabilise', atRisk[0].id]);
    // Outreach in a swing country where the alliance is close to taking or holding a region.
    const swing = regions
      .filter((r) => !r.collapsed && (r.contested || r.controller === org || (r.controlShare?.[org] ?? 0) >= 18))
      .flatMap((r) => REGION_COUNTRIES[r.id])
      .filter((c) => w.alignment[c.id]?.alliance !== org)
      .sort((a, b) => b.economicWeight - a.economicWeight || w.influence[b.id][org] - w.influence[a.id][org]);
    if (swing.length) cands.push(['outreach', swing[rng.int(0, Math.min(3, swing.length - 1))].id]);
    const detected = mine.filter((r) => r.intel[org] >= 50 && NETWORKS.some((n) => r.cells[n] > 0))
      .sort((a, b) => b.pressure - a.pressure)[0];
    if (detected) cands.push(['counterintel', detected.id]);
    const hot = regions.filter((r) => r.intel[org] < 50).sort((a, b) => b.pressure - a.pressure)[0];
    if (hot) cands.push(['investigate', hot.id]);
    if (atRisk[1]) cands.push(['stabilise', atRisk[1].id]);
    if (mine[0]) cands.push(['develop', mine[rng.int(0, mine.length - 1)].id]);
    tryOrders(match, player, cands);
  } else if (NETWORKS.includes(player.org)) {
    const net = player.org;
    const org = w.orgs[net];
    const naps = new Set(activeTreaties(match, net, 'non-aggression').map((t) => partnerOf(t, net)));
    const held = regions.filter((r) => r.cells[net] > 0);
    const cands = [];
    const strain = w.outbreak.strains[net];
    if (!strain.seeded) {
      const home = held.slice().sort((a, b) => b.cells[net] - a.cells[net])[0];
      const country = home && REGION_COUNTRIES[home.id].slice().sort((a, b) => b.population - a.population)[0];
      if (country) cands.push(['seed', country.id]);
    }
    if (org.funds < 2) cands.push(['recruit', null]);
    const strongest = held.slice().sort((a, b) => b.cells[net] - a.cells[net])[0];
    if (org.exposure >= 60 && strongest) cands.push(['conceal', strongest.id]);
    const targets = held.filter((r) => !naps.has(r.controller)).sort((a, b) => b.cells[net] - a.cells[net] || b.value - a.value);
    if (targets[0]) cands.push(['agitate', targets[0].id]);
    const frontier = Object.keys(REGION)
      .filter((id) => w.regions[id].cells[net] === 0 && held.some((r) => isAdjacent(r.id, id)))
      .sort((a, b) => w.regions[b].value - w.regions[a].value);
    if (frontier.length) cands.push(['organise', frontier[rng.int(0, Math.min(2, frontier.length - 1))]]);
    const weak = held.filter((r) => r.cells[net] === 1)[0];
    if (weak) cands.push(['organise', weak.id]);
    if (targets[1]) cands.push(['agitate', targets[1].id]);
    cands.push(['recruit', null]);
    tryOrders(match, player, cands);
    aiEvolve(match, player);
  }
  player.ready = true;
}

/** Spend evolution points: transmission first, stealth while undetected, then disruption and resilience. */
export function aiEvolve(match, player) {
  const s = match.world.outbreak.strains[player.org];
  if (!s || s.eradicated) return;
  const order = s.detectedRound ? ['spread', 'disruption', 'resilience', 'spread'] : ['spread', 'stealth', 'spread', 'disruption'];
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
