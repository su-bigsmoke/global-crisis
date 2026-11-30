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
  m.__clock = c;
  return { m, players, clock: c };
}

/** Play the clock forward to the end of the current cycle (through a ceasefire if one opens). */
export function resolve(m, clk) {
  const c = clk ?? m.__clock;
  const start = m.round;
  if (m.phase === 'ceasefire') m.advancePhase();
  let guard = 0;
  while (m.phase !== 'finished' && m.round === start && guard++ < 400) {
    c.advance(5000);
    m.tick();
  }
  if (m.phase === 'ceasefire') m.advancePhase();
}

/** Advance the clock by `secs` seconds in 1-second ticks. */
export function run(m, secs) {
  for (let i = 0; i < secs; i++) { m.__clock.advance(1000); m.tick(); }
}
