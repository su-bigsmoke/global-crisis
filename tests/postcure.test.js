// Life after a cure: rollout, disinformation, variants and puppet regimes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CURE_NEEDED, PUPPET } from '../shared/rules.js';
import { research, seed, countriesInfected } from '../server/engine/outbreak.js';
import { orgScores, globalOutcome } from '../server/engine/victory.js';
import { sixPlayerMatch, run } from './helpers.js';
import { COUNTRY, REGION } from '../server/data.js';

function curedMatch() {
  const ctx = sixPlayerMatch({ seed: 21 });
  const { m } = ctx;
  for (const p of m.players) p.isAI = false;
  const r = Object.values(m.world.regions).find((x) => x.cells.FTM > 0);
  const country = REGION[r.id].members.slice().sort((x, y) => COUNTRY[y].population - COUNTRY[x].population)[0];
  seed(m, 'FTM', country, 10);
  const s = m.world.outbreak.strains.FTM;
  s.detectedRound = 1;
  run(m, 60);
  s.cure = CURE_NEEDED - 0.01;
  research(m, 'WATO', 'FTM', 1);
  assert.ok(s.cured, 'cure found');
  return { ...ctx, s };
}

test('a cure rolls out region by region instead of instantly', () => {
  const { m, s } = curedMatch();
  const before = countriesInfected(m.world.outbreak, 'FTM');
  assert.ok(before > 0);
  assert.ok(Object.values(s.rollout).some((v) => v < 100), 'coverage starts partial');
  run(m, 150);
  const cov1 = Object.values(s.rollout).reduce((a, b) => a + b, 0);
  run(m, 150);
  const cov2 = Object.values(s.rollout).reduce((a, b) => a + b, 0);
  assert.ok(cov2 > cov1, 'coverage keeps rising');
});

test('assistance pushes the rollout and disinformation sets it back', () => {
  const { m, s, players } = curedMatch();
  const reg = Object.values(m.world.regions).find((r) => r.cells.FTM > 0);
  s.rollout[reg.id] = 40;
  players.WATO.cp = 6; m.world.orgs.WATO.funds = 30;
  const op = m.order(players.WATO, 'aid', reg.id);
  op.endAt = m.now(); m.completeOps();
  assert.ok(s.rollout[reg.id] >= 70, `aid pushed rollout to ${s.rollout[reg.id]}`);
  players.FTM.cp = 6; m.world.orgs.FTM.funds = 30;
  const d = m.order(players.FTM, 'disinfo', reg.id);
  d.endAt = m.now(); m.completeOps();
  assert.ok(s.rollout[reg.id] <= 50, `disinformation set it back to ${s.rollout[reg.id]}`);
});

test('a variant brings a cured strain back once', () => {
  const { m, s, players } = curedMatch();
  players.FTM.cp = 6; m.world.orgs.FTM.funds = 30;
  assert.throws(() => m.order(players.FTM, 'variant', null), /too fresh/);
  run(m, 160);
  players.FTM.cp = 6;
  const op = m.order(players.FTM, 'variant', null);
  op.endAt = m.now(); m.completeOps();
  assert.equal(s.cured, false);
  assert.equal(s.cure, CURE_NEEDED * 0.8);
  assert.match(s.name, /Variant/);
  assert.ok(countriesInfected(m.world.outbreak, 'FTM') >= 1);
  s.cured = true; s.curedRound = 0;
  players.FTM.cp = 6;
  assert.throws(() => m.order(players.FTM, 'variant', null), /already produced/);
});

test('a puppet regime blocks control, pays and scores until it is toppled', () => {
  const { m, players } = sixPlayerMatch({ seed: 22 });
  for (const p of m.players) p.isAI = false;
  const r = Object.values(m.world.regions).find((x) => x.cells.FTM >= 2);
  r.stability = PUPPET.stability - 10;
  players.FTM.cp = 6; m.world.orgs.FTM.funds = 30;
  const op = m.order(players.FTM, 'puppet', r.id);
  op.endAt = m.now(); m.completeOps();
  assert.equal(r.puppet, 'FTM');
  assert.equal(r.controller, null);
  const g = globalOutcome(m.world, false);
  assert.ok(orgScores(m, g).FTM.parts.puppets >= PUPPET.points);
  r.intel.WATO = 80;
  players.WATO.cp = 6; m.world.orgs.WATO.funds = 30;
  const ci = m.order(players.WATO, 'counterintel', r.id);
  ci.endAt = m.now(); m.completeOps();
  assert.equal(r.puppet, null, 'counterintelligence topples it');
});

test('puppets need cells and an unstable region', () => {
  const { m, players } = sixPlayerMatch({ seed: 23 });
  const r = Object.values(m.world.regions).find((x) => x.cells.FTM >= 2);
  r.stability = 90;
  players.FTM.cp = 6; m.world.orgs.FTM.funds = 30;
  assert.throws(() => m.order(players.FTM, 'puppet', r.id), /too stable/);
  const empty = Object.values(m.world.regions).find((x) => x.cells.FTM === 0);
  empty.stability = 10;
  assert.throws(() => m.order(players.FTM, 'puppet', empty.id), /cells/);
});
