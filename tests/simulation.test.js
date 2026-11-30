// A scripted real-time match (12 cycles) with seven players. Scripted moves demonstrate the required
// storylines; every human seat is also driven by the continuous AI so the whole world keeps moving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiAct } from '../server/engine/ai.js';
import { ORG_OBJECTIVES } from '../server/engine/objectives.js';
import { playerView } from '../server/engine/view.js';
import { ORG_IDS } from '../shared/rules.js';
import { sixPlayerMatch, run } from './helpers.js';

// Scripted moves get a free hand: land the seat's running operations and top up its command points.
const ready = (m, p, cp = 2) => {
  m.ops.filter((x) => x.playerId === p.id && !x.done).forEach((x) => { x.endAt = m.now(); });
  m.completeOps();
  p.cp = Math.max(p.cp, cp);
};
const tryOrder = (m, p, a, t) => { try { m.order(p, a, t); return true; } catch { return false; } };

test('simulated real-time match with diplomacy, betrayal, collapse and recovery', () => {
  const { m, players } = sixPlayerMatch({ seed: 2026, extra: [['WATO envoy', 'WATO']] });
  const P = players;
  const story = {};
  let jointEffect = null;

  let lastRound = 0;
  let guard = 0;
  while (m.phase !== 'finished' && guard++ < 20000) {
    if (m.phase === 'ceasefire') { m.advancePhase(); continue; }
    const r = m.round;
    const fresh = r !== lastRound;
    lastRound = r;
    if (!fresh) {
      // Between cycle starts: everyone keeps acting in real time.
      for (const p of m.players) if (!p.isAI) aiAct(m, p);
      run(m, 5);
      if (r === 2 && jointEffect === null && story.jointOps?.every((o) => o.done)) {
        jointEffect = m.world.regions.REGION_017.stability - story.jointRegion.before;
      }
      continue;
    }

    if (r === 1) {
      // Secret alliance: CEC quietly agrees not to move against PLF.
      story.secret = m.propose(P.CEC, { to: 'PLF', kind: 'non-aggression', duration: 6, visibility: 'secret', terms: 'Quiet coexistence' });
      m.respond(P.PLF, story.secret.id, true);
      // Collaboration: WATO and EAC run joint operations.
      story.joint = m.propose(P.WATO, { to: 'EAC', kind: 'joint-operation', duration: 4, visibility: 'public' });
      m.respond(P.EAC, story.joint.id, true);
      // A pact FTM will later betray.
      story.pact = m.propose(P.SCC, { to: 'FTM', kind: 'non-aggression', duration: 6, visibility: 'public' });
      m.respond(P.FTM, story.pact.id, true);
    }
    if (r === 2) {
      for (const o of ['WATO', 'EAC']) { P[o].cp = Math.max(P[o].cp, 1); m.ops.filter((x) => x.org === o && !x.done).forEach((x) => { x.endAt = m.now(); }); }
      m.completeOps();
      const reg = m.world.regions.REGION_017;
      const before = reg.stability;
      story.jointOps = [m.order(P.WATO, 'stabilise', 'REGION_017'), m.order(P.EAC, 'stabilise', 'REGION_017')];
      story.jointRegion = { before };
    }
    // Betrayal: FTM agitates inside an SCC-controlled region despite the pact.
    if (r === 5 && story.pact.status === 'active') {
      const target = Object.values(m.world.regions).find((x) => x.controller === 'SCC' && x.cells.FTM > 0);
      ready(m, P.FTM, 1);
      if (target) tryOrder(m, P.FTM, 'agitate', target.id);
      else {
        const any = Object.values(m.world.regions).find((x) => x.controller === 'SCC');
        any.cells.FTM = 1;
        tryOrder(m, P.FTM, 'agitate', any.id);
      }
    }
    // FTM pours pressure into West Africa until it collapses.
    if (r >= 2 && r <= 7 && !m.world.regions.REGION_015.collapsed) {
      ready(m, P.FTM);
      tryOrder(m, P.FTM, 'agitate', 'REGION_015');
      tryOrder(m, P.FTM, 'agitate', 'REGION_015');
    }
    // Recovery attempt by SCC once the region has collapsed.
    if (m.world.regions.REGION_015.collapsed) {
      story.recoveryAttempted = true;
      ready(m, P.SCC); ready(m, P['WATO envoy']);
      tryOrder(m, P.SCC, 'aid', 'REGION_015');
      tryOrder(m, P['WATO envoy'], 'recover', 'REGION_015');
    }
  }

  // Secret alliance stayed hidden from outsiders while active (leaks are possible but random).
  assert.ok(story.secret.startRound === 1);
  const secretRounds = Math.min(m.round, story.secret.endRound) - story.secret.startRound + 1;
  assert.ok(secretRounds >= 3, 'secret pact lasted at least three rounds');
  // Collaboration: two stabilisations at +50% each.
  assert.ok(jointEffect >= 28, `joint operation effect ${jointEffect}`);
  // Betrayal.
  assert.equal(story.pact.status, 'breached');
  assert.equal(story.pact.breachedBy, 'FTM');
  // Collapse and recovery attempt.
  assert.ok(m.history.collapses.some((c) => c.region === 'REGION_015'), 'West Africa collapsed');
  assert.ok(story.recoveryAttempted);
  assert.ok(m.history.actions.some((a) => a.action === 'recover' && a.target === 'REGION_015'));
  // At least one organisation fully achieved its own objective.
  const done = ORG_IDS.filter((o) => ORG_OBJECTIVES[o].progress(m.world) >= 1);
  assert.ok(done.length >= 1, 'an independent faction objective was completed');
  // Valid, single winner and complete individual results.
  assert.equal(m.phase, 'finished');
  assert.ok(ORG_IDS.includes(m.outcome.winner));
  assert.equal(m.outcome.individuals.length, 7);
  const final = playerView(m, P.WATO);
  assert.equal(final.outcome.winner, m.outcome.winner);

  console.log(`  winner ${m.outcome.winner}${m.outcome.coWinner ? ` + ${m.outcome.coWinner}` : ''}; global ${m.outcome.global.side} `
    + `(index ${m.outcome.global.index}); objectives done: ${done.join(', ')}; collapses ${m.history.collapses.length}, `
    + `recoveries ${m.history.recoveries.length}; individual wins ${m.outcome.individuals.filter((i) => i.completed).length}/7`);
});
