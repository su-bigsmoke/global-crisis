// Lightweight AI for organisation seats without human players. Heuristic, not optimal.
import { ALLIANCES, NETWORKS } from '../../shared/rules.js';
import { REGION, REGION_COUNTRIES, isAdjacent } from '../data.js';
import { validateOrder, submitOrder, apUsed } from './orders.js';
import { acceptOrReject, activeTreaties, partnerOf } from './diplomacy.js';

function tryOrders(match, player, candidates) {
  for (const [action, target] of candidates) {
    if (apUsed(match, player.id) >= player.ap) return;
    if (target == null && !['research', 'recruit'].includes(action)) continue;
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
    if (atRisk[0] && (atRisk[0].pressure >= 45 || atRisk[0].stability <= 45)) cands.push(['stabilise', atRisk[0].id]);
    if (rng.chance(0.3)) cands.push(['research', null]);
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
  }
  player.ready = true;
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
