import { Match } from '../server/match.js';
import { ORG_IDS } from '../shared/rules.js';

export function clock(start = 1_000_000) {
  const c = { t: start, now: () => c.t, advance: (ms) => { c.t += ms; } };
  return c;
}

/** A started match with one human per organisation (no AI). */
export function sixPlayerMatch({ seed = 11, extra = [] } = {}) {
  const c = clock();
  const m = new Match({ seed, aiFill: false, now: c.now });
  const players = {};
  for (const org of ORG_IDS) {
    const p = m.addPlayer(`${org} lead`);
    m.chooseOrg(p, org);
    players[org] = p;
  }
  for (const [name, org] of extra) {
    const p = m.addPlayer(name);
    m.chooseOrg(p, org);
    players[name] = p;
  }
  m.start(players.WATO);
  return { m, players, clock: c };
}

/** Resolve the current round (skipping a summit if one is open). */
export function resolve(m) {
  if (m.phase === 'summit') m.advancePhase();
  m.advancePhase();
  if (m.phase === 'summit') m.advancePhase();
}
