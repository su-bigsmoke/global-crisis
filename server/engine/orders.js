// Real-time operations: validation, costs, starting and cancelling. An operation pays command points and
// funds when it starts and lands its effect when its timer completes (see Match.tick).
import { ACTIONS, ALLIANCES, NETWORKS, MAX_CELLS, MAX_CONCURRENT_OPS, PUPPET, VARIANTS_MAX } from '../../shared/rules.js';
import { COUNTRY, REGION, isAdjacent } from '../data.js';

export const orgKind = (org) => (NETWORKS.includes(org) ? 'network' : 'alliance');

/** Funds cost after organisation bonuses and epoch/emergency modifiers. */
export function fundsCost(match, org, action) {
  const def = ACTIONS[action];
  let cost = def.funds;
  if (action === 'develop' && org === 'EAC') cost -= 1;
  if (action === 'organise' && match.epoch === 1) cost = 0;
  if (action === 'seed' && !match.world.outbreak.strains[org]?.seeded) cost = 0;
  if ((action === 'aid' || action === 'recover') && match.world.orgs[org].emergency) cost = 0;
  if (match.modifiers?.aidDiscount && action === 'aid') cost -= 1;
  return Math.max(0, cost);
}

/** Operations still running for a player. */
export const runningOps = (match, playerId) => match.ops.filter((o) => o.playerId === playerId && !o.done);

/** Command points a player has right now (fractional). */
export const cpOf = (player) => player.cp ?? 0;

/** Does this organisation have one of its own field teams standing (not travelling) in the region? */
export function teamIn(match, org, region, kind) {
  return (match.world?.teams ?? []).some((t) => t.org === org && t.region === region && !t.dest && (!kind || t.kind === kind));
}

/** Region a target refers to (region id directly, or the region of a country). */
export function targetRegion(action, target) {
  const kind = ACTIONS[action]?.target;
  if (kind === 'region') return REGION[target] ? target : null;
  if (kind === 'country') return COUNTRY[target]?.region ?? null;
  return null;
}

/** Validate an order. Returns an error message or null. */
export function validateOrder(match, player, action, target) {
  const def = ACTIONS[action];
  if (!def) return 'Unknown action.';
  if (match.phase === 'ceasefire') return 'Ceasefire: operations resume when it ends. Negotiate now.';
  if (match.phase !== 'live') return 'The match is not running.';
  if (!player?.org) return 'Join an organisation first.';
  const kind = orgKind(player.org);
  if (def.side !== kind) return `${def.label} is not available to ${kind === 'network' ? 'networks' : 'alliances'}.`;
  if (def.doubleAgentOnly && !player.secret?.doubleAgent) return 'This action is not available to you.';
  if (def.doubleAgentOnly && player.exposed) return 'You have been exposed; your covert channel is closed.';
  if (cpOf(player) + 1e-9 < def.ap) return `Not enough command points (${def.ap} needed).`;
  if (runningOps(match, player.id).length >= MAX_CONCURRENT_OPS) return `You already run ${MAX_CONCURRENT_OPS} operations; wait for one to finish.`;
  const org = match.world.orgs[player.org];
  const cost = fundsCost(match, player.org, action);
  if (cost > org.funds) return `Not enough funds (${cost} needed).`;

  const w = match.world;
  switch (def.target) {
    case 'region': {
      const r = w.regions[target];
      if (!r) return 'Choose a strategic region.';
      if (action === 'develop' && r.collapsed) return 'Infrastructure cannot be developed in a collapsed region.';
      if (action === 'recover' && !r.collapsed) return 'Recovery programmes only apply to collapsed regions.';
      if (action === 'organise') {
        if (r.cells[player.org] >= MAX_CELLS) return 'This region already holds the maximum number of cells.';
        const present = Object.values(w.regions).filter((x) => x.cells[player.org] > 0);
        const ok = r.cells[player.org] > 0 || present.length === 0 || present.some((x) => isAdjacent(x.id, target))
          || teamIn(match, player.org, target, 'agent');
        if (!ok) return 'Cells can only expand into regions bordering your existing presence, or where one of your agents stands.';
      }
      if (action === 'agitate' && r.cells[player.org] < 1) return 'You need at least one cell in the region.';
      if (action === 'disinfo') {
        if (r.cells[player.org] < 1) return 'You need at least one cell in the region.';
        if (!Object.values(w.outbreak.strains).some((s) => s.cured)) return 'There is no cure to fight yet.';
      }
      if (action === 'puppet') {
        if (r.puppet) return `${r.puppet} already runs a puppet government there.`;
        if (r.cells[player.org] < PUPPET.cells) return `You need ${PUPPET.cells} cells in the region.`;
        if (r.stability >= PUPPET.stability && !r.collapsed) return `The region is too stable (stability ${Math.round(r.stability)}, needs under ${PUPPET.stability} or a collapse).`;
      }
      if (action === 'quarantine') {
        if (w.outbreak.quarantine[target]) return 'That region is already under quarantine.';
        if (r.controller !== player.org && (r.controlShare?.[player.org] ?? 0) < 20) return 'You need control or at least 20% influence in the region to impose a quarantine.';
      }
      if (action === 'lift') {
        if (!w.outbreak.quarantine[target]) return 'That region is not under quarantine.';
        if (w.outbreak.quarantine[target] !== player.org && r.controller !== player.org) return 'Only the alliance that imposed it or the region\'s controller can lift it.';
      }
      break;
    }
    case 'country': {
      const c = COUNTRY[target];
      if (!c?.playable) return 'Choose a sovereign country. Disputed and dependent territories are neutral.';
      if (action === 'outreach' && w.regions[c.region].collapsed) return 'Outreach is impossible while the region is collapsed.';
      if (action === 'subvert' && w.regions[c.region].cells[player.org] < 2) return 'Subversion needs two cells in the country\'s region.';
      if (action === 'seed') {
        const s = w.outbreak.strains[player.org];
        if (s.cured || s.eradicated) return 'Your strain has been cured; it can no longer be seeded.';
        if (w.regions[c.region].cells[player.org] < 1) return 'You need a cell in the country\'s region to seed there.';
      }
      break;
    }
    case 'org':
      if (!ALLIANCES.includes(target)) return 'Choose an alliance.';
      break;
    case 'none':
      if (action === 'variant') {
        const s = w.outbreak.strains[player.org];
        if (!s.cured) return 'Variants can only be engineered once your strain has been cured.';
        if (s.curedRound >= match.round) return 'The cure is too fresh: wait until the next cycle to engineer a variant.';
        if ((s.variants ?? 0) >= VARIANTS_MAX) return `Your strain has already produced ${VARIANTS_MAX} variants.`;
        if (match.ops.some((o) => o.org === player.org && o.action === 'variant' && !o.done)) return 'A variant is already being engineered.';
      }
      break;
    case 'strain': {
      const s = w.outbreak.strains[target];
      if (!s) return 'Choose a strain.';
      if (!s.detectedRound) return 'That strain has not been detected yet.';
      if (s.cured) return 'That strain is already cured.';
      break;
    }
    case 'player': {
      const t = match.players.find((p) => p.id === target);
      if (!t || t.org !== player.org || t.id === player.id) return 'Choose another member of your own organisation.';
      if (t.exposed) return 'That member has already been exposed.';
      break;
    }
    default:
      break;
  }
  return null;
}

let seq = 0;
const nowOf = (match) => (match.now ? match.now() : Date.now());
/** Seconds scaled to match speed. */
const scaled = (match, secs) => secs * ((match.cycleSeconds || 150) / 150);

/** Start an operation now. Pays command points and funds immediately. */
export function startOp(match, player, action, target) {
  const err = validateOrder(match, player, action, target ?? null);
  if (err) throw new Error(err);
  const def = ACTIONS[action];
  const region = targetRegion(action, target ?? null);
  const funds = fundsCost(match, player.org, action);
  // One of your own teams on site makes the operation 40% faster and 25% stronger.
  const onSite = region && teamIn(match, player.org, region);
  const t = nowOf(match);
  const op = {
    id: `o${t.toString(36)}${(seq++).toString(36)}`,
    round: match.round,
    playerId: player.id,
    org: player.org,
    action,
    target: target ?? null,
    region,
    ap: def.ap,
    funds,
    startAt: t,
    endAt: t + scaled(match, def.secs) * 1000 * (onSite ? 0.6 : 1),
    teamBoost: onSite ? 1.25 : 1,
    done: false,
  };
  player.cp = cpOf(player) - def.ap;
  match.world.orgs[player.org].funds -= funds;
  match.ops.push(op);
  return op;
}

/** Cancel within the first five seconds for a full refund; later cancels refund nothing. */
export function cancelOp(match, player, id) {
  const op = match.ops.find((o) => o.id === id && o.playerId === player.id && !o.done);
  if (!op) throw new Error('Operation not found.');
  const t = nowOf(match);
  if (t - op.startAt <= 5000) {
    player.cp = Math.min(player.cpMax ?? 5, cpOf(player) + op.ap);
    match.world.orgs[op.org].funds += op.funds;
  }
  op.done = true;
  op.cancelled = true;
}

// Kept for older call sites and tests.
export const submitOrder = startOp;
export const cancelOrder = cancelOp;
export const apUsed = (match, playerId) => runningOps(match, playerId).length;
export const reservedFunds = () => 0;
