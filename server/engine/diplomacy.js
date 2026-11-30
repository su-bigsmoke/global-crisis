// Treaties: proposals, acceptance, denunciation, breach, upkeep, leaks and visibility.
import { ORG_IDS, ALLIANCES, NETWORKS, TREATY_KINDS, TREATY_MAX_DURATION } from '../../shared/rules.js';
import { clamp, controlledBy } from './world.js';
import { addEvent } from './events.js';

let seq = 0;
const pairKey = (a, b) => [a, b].sort().join('|');

export function proposeTreaty(match, player, { to, kind, terms, duration, visibility, give, receive }) {
  if (match.phase === 'lobby' || match.phase === 'finished') throw new Error('Diplomacy opens when the match starts.');
  if (!player?.org) throw new Error('Join an organisation first.');
  if (!ORG_IDS.includes(to) || to === player.org) throw new Error('Choose another organisation.');
  if (!TREATY_KINDS[kind]) throw new Error('Unknown treaty type.');
  const pending = match.treaties.filter((t) => t.status === 'proposed' && pairKey(...t.parties) === pairKey(player.org, to));
  if (pending.length >= 3) throw new Error('Too many pending proposals between these organisations.');
  const d = Math.max(1, Math.min(TREATY_MAX_DURATION, Math.round(Number(duration) || 3)));
  const vis = visibility === 'secret' ? 'secret' : 'public';
  const transfer = { [player.org]: 0, [to]: 0 };
  if (kind === 'resource-exchange') {
    transfer[player.org] = Math.max(0, Math.min(5, Math.round(Number(give) || 0)));
    transfer[to] = Math.max(0, Math.min(5, Math.round(Number(receive) || 0)));
    if (transfer[player.org] + transfer[to] === 0) throw new Error('A resource exchange needs at least one transfer.');
  }
  const t = {
    id: `t${Date.now().toString(36)}${(seq++).toString(36)}`,
    kind,
    parties: [player.org, to],
    proposer: player.org,
    proposerName: player.name,
    terms: String(terms || '').slice(0, 240),
    duration: d,
    visibility: vis,
    transfer,
    status: 'proposed',
    proposedRound: match.round,
    startRound: null,
    endRound: null,
    summit: match.phase === 'ceasefire',
    leaked: false,
    breachedBy: null,
  };
  match.treaties.push(t);
  addEvent(match, `${player.org} proposed a ${vis} ${TREATY_KINDS[kind].label.toLowerCase()} to ${to}.`, t.parties);
  return t;
}

export function respondTreaty(match, player, id, accept) {
  const t = match.treaties.find((x) => x.id === id);
  if (!t || t.status !== 'proposed') throw new Error('That proposal is no longer open.');
  if (!player?.org || t.parties[1] !== player.org) throw new Error('Only the receiving organisation can answer.');
  acceptOrReject(match, t, accept);
  return t;
}

export function acceptOrReject(match, t, accept) {
  if (!accept) {
    t.status = 'rejected';
    addEvent(match, `${t.parties[1]} rejected a ${TREATY_KINDS[t.kind].label.toLowerCase()} from ${t.parties[0]}.`, t.parties);
    return;
  }
  t.status = 'active';
  t.startRound = match.round;
  t.endRound = match.round + t.duration - 1;
  if (t.summit || match.phase === 'ceasefire') {
    t.summit = true;
    for (const o of t.parties) match.world.orgs[o].reputation = clamp(match.world.orgs[o].reputation + 2);
  }
  const text = `${t.parties[0]} and ${t.parties[1]} signed a ${TREATY_KINDS[t.kind].label.toLowerCase()} (${t.duration} rounds).`;
  addEvent(match, t.visibility === 'public' ? text : `Secret: ${text}`, t.visibility === 'public' ? null : t.parties);
}

export function denounceTreaty(match, player, id) {
  const t = match.treaties.find((x) => x.id === id);
  if (!t || t.status !== 'active' || !t.parties.includes(player?.org)) throw new Error('You cannot denounce that treaty.');
  t.status = 'denounced';
  t.breachedBy = player.org;
  const org = match.world.orgs[player.org];
  org.reputation = clamp(org.reputation - 8);
  const other = t.parties.find((p) => p !== player.org);
  if (t.visibility === 'public') markHostile(match, player.org, other);
  addEvent(match, `${player.org} denounced its ${TREATY_KINDS[t.kind].label.toLowerCase()} with ${other}.`,
    t.visibility === 'public' ? null : t.parties, 'info',
    t.visibility === 'public' ? { headline: `BETRAYAL! ${player.org} tears up its ${TREATY_KINDS[t.kind].label.toLowerCase()} with ${other}`, breaking: true } : null);
}

export const activeTreaties = (match, org, kind) =>
  match.treaties.filter((t) => t.status === 'active' && (!org || t.parties.includes(org)) && (!kind || t.kind === kind));

export const partnerOf = (t, org) => t.parties.find((p) => p !== org);

export function markHostile(match, a, b) {
  match.hostilities[pairKey(a, b)] = match.round;
}

/** Breach: reputation -15, up to 3 funds to the victim, treaty ends. */
export function breachTreaty(match, t, offender, reason) {
  if (t.status !== 'active') return;
  t.status = 'breached';
  t.breachedBy = offender;
  const victim = partnerOf(t, offender);
  const o = match.world.orgs[offender];
  const v = match.world.orgs[victim];
  o.reputation = clamp(o.reputation - 15);
  o.breaches += 1;
  const paid = Math.min(3, o.funds);
  o.funds -= paid;
  v.funds += paid;
  match.history.breaches.push({ round: match.round, treaty: t.id, offender, victim });
  const text = `${offender} breached its ${TREATY_KINDS[t.kind].label.toLowerCase()} with ${victim}: ${reason}. Penalty paid: ${paid} funds.`;
  if (t.visibility === 'public') {
    markHostile(match, offender, victim);
    addEvent(match, text, null, 'info', { headline: `PACT BROKEN: ${offender} double-crosses ${victim}` });
  } else {
    addEvent(match, `Secret ${text}`, t.parties);
  }
}

/**
 * Check whether an order violates a non-aggression pact. Called by the resolver after the order is applied.
 * Returns nothing; breaches are recorded.
 */
export function checkNonAggression(match, order, regionId, countryId) {
  const w = match.world;
  for (const t of activeTreaties(match, order.org, 'non-aggression')) {
    const partner = partnerOf(t, order.org);
    const pIsNet = NETWORKS.includes(partner);
    const meNet = NETWORKS.includes(order.org);
    let reason = null;
    if (!meNet && !pIsNet && order.action === 'outreach' && w.alignment[countryId]?.alliance === partner) {
      reason = `outreach in ${countryId}, aligned with ${partner}`;
    } else if (meNet && !pIsNet && ['agitate', 'subvert'].includes(order.action) && w.regions[regionId]?.controller === partner) {
      reason = `${order.action} in a region controlled by ${partner}`;
    } else if (!meNet && pIsNet && order.action === 'counterintel' && w.regions[regionId]?.cells[partner] > 0) {
      reason = `counterintelligence against ${partner} cells`;
    } else if (meNet && pIsNet && ['organise', 'agitate'].includes(order.action) && w.regions[regionId]?.cells[partner] >= 2) {
      reason = `${order.action} inside ${partner} territory`;
    }
    if (reason) breachTreaty(match, t, order.org, reason);
  }
}

/** Per-round treaty upkeep: transfers, expiry and leaks of secret treaties. */
export function treatyUpkeep(match) {
  const w = match.world;
  for (const t of match.treaties) {
    if (t.status !== 'active') continue;
    if (t.kind === 'resource-exchange') {
      for (const payer of t.parties) {
        const amount = t.transfer[payer] || 0;
        if (!amount) continue;
        if (w.orgs[payer].funds < amount) {
          breachTreaty(match, t, payer, 'failed to deliver the agreed transfer');
          break;
        }
        w.orgs[payer].funds -= amount;
        w.orgs[partnerOf(t, payer)].funds += amount;
      }
      if (t.status !== 'active') continue;
    }
    if (t.visibility === 'secret' && !t.leaked) {
      const age = match.round - t.startRound;
      const p = 0.05 + 0.03 * age + (match.modifiers?.leakBoost || 0);
      if (match.rng.chance(p)) leakTreaty(match, t, 'an intelligence leak');
    }
    if (match.round >= t.endRound) {
      t.status = 'expired';
      addEvent(match, `The ${TREATY_KINDS[t.kind].label.toLowerCase()} between ${t.parties[0]} and ${t.parties[1]} expired.`,
        t.visibility === 'public' ? null : t.parties);
    }
  }
}

export function leakTreaty(match, t, cause) {
  if (t.visibility === 'public') return;
  t.visibility = 'public';
  t.leaked = true;
  const w = match.world;
  addEvent(match, `Exposed by ${cause}: a secret ${TREATY_KINDS[t.kind].label.toLowerCase()} between ${t.parties[0]} and ${t.parties[1]}.`, null, 'major',
    { headline: `SECRET DEAL EXPOSED: ${t.parties[0]} and ${t.parties[1]} caught red-handed`, breaking: true });
  const alliance = t.parties.find((p) => ALLIANCES.includes(p));
  const network = t.parties.find((p) => NETWORKS.includes(p));
  if (alliance && network) {
    w.orgs[alliance].reputation = clamp(w.orgs[alliance].reputation - 10);
    for (const r of controlledBy(w, alliance)) r.confidence = clamp(r.confidence - 5);
    addEvent(match, `Collusion with ${network} damages ${alliance}'s standing: reputation -10.`, null);
  }
}

export function canSeeTreaty(match, t, org) {
  if (t.parties.includes(org)) return true;
  if (t.status === 'proposed') return false;
  if (t.visibility === 'public') return true;
  return !!org && match.world.orgs[org]?.knownSecrets.includes(t.id);
}

/** Public relationship map between organisations (what everyone can see). */
export function publicRelations(match) {
  const out = [];
  for (const t of match.treaties) {
    if (t.visibility !== 'public' || !['active'].includes(t.status)) continue;
    out.push({ a: t.parties[0], b: t.parties[1], kind: t.kind, treaty: t.id });
  }
  for (const [key, round] of Object.entries(match.hostilities)) {
    const [a, b] = key.split('|');
    out.push({ a, b, kind: 'hostile', round });
  }
  return out;
}
