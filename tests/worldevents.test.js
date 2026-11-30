// World events: every event runs cleanly, decisions go to the right people, votes carry by majority.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_EVENTS, startWorldEvent, DECISION_SECONDS } from '../server/engine/worldevents.js';
import { playerView } from '../server/engine/view.js';
import { sixPlayerMatch, run } from './helpers.js';

test('every world event starts and resolves without errors', () => {
  for (const def of WORLD_EVENTS) {
    const { m } = sixPlayerMatch({ seed: 11 });
    run(m, 10);
    const e = startWorldEvent(m, def.id);
    assert.equal(e.def, def.id);
    run(m, DECISION_SECONDS + 2);
    assert.equal(e.status, 'resolved', `${def.id} resolved`);
    assert.ok(e.choice, `${def.id} has a choice`);
    for (const r of Object.values(m.world.regions)) {
      for (const k of ['stability', 'pressure', 'confidence', 'infra']) assert.ok(r[k] >= 0 && r[k] <= 100, `${def.id}: ${k} in range`);
    }
    assert.ok(m.events.some((x) => x.kind === 'world' && x.headline), `${def.id} makes breaking news`);
  }
});

test('a summit vote carries by majority and only once per delegate', () => {
  const { m, players } = sixPlayerMatch({ seed: 3 });
  for (const p of m.players) p.isAI = false;
  const e = startWorldEvent(m, 'summit');
  assert.equal(e.status, 'open');
  m.decide(players.WATO, e.id, 'relief');
  assert.throws(() => m.decide(players.WATO, e.id, 'lockdown'), /already voted/);
  m.decide(players.EAC, e.id, 'relief');
  m.decide(players.SCC, e.id, 'relief');
  m.decide(players.CEC, e.id, 'lockdown');
  const funds = m.world.orgs.WATO.funds;
  m.decide(players.FTM, e.id, 'nothing');
  m.decide(players.PLF, e.id, 'nothing');
  assert.equal(e.status, 'resolved', 'closes once everyone has voted');
  assert.equal(e.choice, 'relief');
  assert.equal(m.world.orgs.WATO.funds, funds + 3);
});

test('only the controlling organisation decides a regional event', () => {
  const { m, players } = sixPlayerMatch({ seed: 4 });
  for (const p of m.players) p.isAI = false;
  let e = null;
  for (let i = 0; i < 20 && !(e && e.status === 'open'); i++) e = startWorldEvent(m, 'parade');
  assert.equal(e.status, 'open');
  const owner = m.players.find((p) => p.org === e.org);
  const other = m.players.find((p) => p.org && p.org !== e.org);
  assert.throws(() => m.decide(other, e.id, 'attend'), /not yours/);
  assert.ok(playerView(m, owner).worldEvents.find((x) => x.id === e.id).canDecide);
  assert.ok(!playerView(m, other).worldEvents.find((x) => x.id === e.id).canDecide);
  m.decide(owner, e.id, 'attend');
  assert.equal(e.choice, 'attend');
  void players;
});

test('an attack opens a double-reward flashpoint', () => {
  const { m } = sixPlayerMatch({ seed: 6 });
  const e = startWorldEvent(m, 'attack');
  const fp = m.flashpoints.find((f) => f.region === e.region && f.kind === 'attack');
  assert.ok(fp, 'flashpoint opened');
  assert.equal(fp.bonus, 2);
});

test('open decisions freeze during a pause', () => {
  const { m, players } = sixPlayerMatch({ seed: 8 });
  for (const p of m.players) p.isAI = false;
  const e = startWorldEvent(m, 'summit');
  const left = e.endsAt - m.now();
  m.togglePause(players.WATO);
  run(m, 120);
  m.togglePause(players.WATO);
  assert.equal(e.status, 'open');
  assert.equal(e.endsAt - m.now(), left);
});

test('world events arrive on their own from cycle 2', () => {
  const { m } = sixPlayerMatch({ seed: 2 });
  run(m, 150 * 3);
  assert.ok((m.worldEvents ?? []).length >= 1);
});
