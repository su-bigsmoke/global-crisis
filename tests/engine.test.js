import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, HOST_HANDOVER_MS } from '../server/match.js';
import { playerView } from '../server/engine/view.js';
import { finalOutcome } from '../server/engine/victory.js';
import { recomputeControl } from '../server/engine/world.js';
import { ALLIANCES, ORG_IDS, AP_PER_PLAYER } from '../shared/rules.js';
import { sixPlayerMatch, resolve, clock, run } from './helpers.js';
import { CP_START, MAX_CONCURRENT_OPS } from '../shared/rules.js';

test('lobby allocation fills empty organisations first and caps at two', () => {
  const c = clock();
  const m = new Match({ seed: 1, now: c.now });
  const ps = Array.from({ length: 10 }, (_, i) => m.addPlayer(`p${i}`));
  m.chooseOrg(ps[0], 'FTM');
  m.start(ps[0]);
  const count = (o) => m.players.filter((p) => p.org === o && !p.isAI).length;
  for (const o of ORG_IDS) assert.ok(count(o) >= 1 && count(o) <= 2, `${o}: ${count(o)}`);
  assert.equal(m.players.filter((p) => p.isAI).length, 0);
  assert.equal(ALLIANCES.reduce((s, a) => s + count(a), 0), 8, 'extra seats go to alliances');
});

test('AI delegates fill empty organisations and act on their own', () => {
  const c = clock();
  const m = new Match({ seed: 2, now: c.now });
  const host = m.addPlayer('solo');
  m.start(host);
  assert.equal(m.players.filter((p) => p.isAI).length, 5);
  for (let i = 0; i < 20; i++) { c.advance(1000); m.tick(); }
  assert.ok(m.ops.some((o) => m.byId(o.playerId)?.isAI), 'AI started operations');
});

test('six humans are required when AI fill is off', () => {
  const m = new Match({ seed: 3, aiFill: false, now: clock().now });
  const host = m.addPlayer('host');
  assert.throws(() => m.start(host), /At least 6/);
});

test('command points and funds are paid up front, refill over time, and operations land on completion', () => {
  const { m, players } = sixPlayerMatch();
  const p = players.WATO;
  const funds = m.world.orgs.WATO.funds;
  assert.equal(p.cp, CP_START);
  const stab = m.world.regions.REGION_001.stability;
  const op = m.order(p, 'stabilise', 'REGION_001');
  assert.equal(p.cp, CP_START - 1);
  assert.equal(m.world.orgs.WATO.funds, funds - 2);
  m.order(p, 'investigate', 'REGION_006');
  assert.throws(() => m.order(p, 'investigate', 'REGION_007'), new RegExp(`command points|${MAX_CONCURRENT_OPS} operations`));
  assert.throws(() => m.order(players.FTM, 'stabilise', 'REGION_001'), /not available/);
  assert.equal(m.world.regions.REGION_001.stability, stab, 'nothing happens before the timer ends');
  run(m, Math.ceil((op.endAt - m.now()) / 1000) + 1);
  assert.ok(op.done);
  assert.ok(m.world.regions.REGION_001.stability > stab, 'effect lands on completion');
  const cp = p.cp;
  run(m, 60);
  assert.ok(p.cp > cp, 'command points refill');
});

test('the same seed and the same actions produce the same world', () => {
  const play = () => {
    const { m, players } = sixPlayerMatch({ seed: 99 });
    m.order(players.FTM, 'agitate', 'REGION_015');
    m.order(players.WATO, 'stabilise', 'REGION_015');
    m.order(players.SCC, 'aid', 'REGION_015');
    m.order(players.PLF, 'organise', 'REGION_004');
    resolve(m);
    return JSON.stringify(m.world.regions);
  };
  assert.equal(play(), play());
});

test('outreach shifts country influence and can change alignment', () => {
  const { m, players } = sixPlayerMatch();
  const before = m.world.influence.MX.EAC;
  for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 2; k++) {
      if (players.EAC.cp < 1) run(m, 61);
      m.order(players.EAC, 'outreach', 'MX');
      run(m, 22);
    }
  }
  assert.ok(m.world.influence.MX.EAC > before + 20);
  assert.equal(m.world.alignment.MX.alliance, 'EAC');
});

test('treaties are created, accepted and expire after their duration', () => {
  const { m, players } = sixPlayerMatch();
  const t = m.propose(players.WATO, { to: 'EAC', kind: 'intel-sharing', duration: 2, visibility: 'public' });
  assert.equal(t.status, 'proposed');
  assert.throws(() => m.respond(players.SCC, t.id, true), /receiving/);
  m.respond(players.EAC, t.id, true);
  assert.equal(t.status, 'active');
  resolve(m);
  assert.equal(t.status, 'active');
  resolve(m);
  assert.equal(t.status, 'expired');
});

test('secret treaties are hidden from third parties', () => {
  const { m, players } = sixPlayerMatch();
  const t = m.propose(players.CEC, { to: 'PLF', kind: 'non-aggression', duration: 4, visibility: 'secret' });
  m.respond(players.PLF, t.id, true);
  const seen = (org) => playerView(m, players[org]).treaties.some((x) => x.id === t.id);
  assert.equal(seen('CEC'), true);
  assert.equal(seen('PLF'), true);
  assert.equal(seen('WATO'), false);
  assert.equal(seen('FTM'), false);
  const wato = JSON.stringify(playerView(m, players.WATO));
  assert.ok(!wato.includes(t.id), 'no trace of the secret treaty in the WATO view');
});

test('infiltration reveals secret treaties to a network', () => {
  const { m, players } = sixPlayerMatch();
  const t = m.propose(players.WATO, { to: 'EAC', kind: 'accord', duration: 5, visibility: 'secret' });
  m.respond(players.EAC, t.id, true);
  m.order(players.FTM, 'infiltrate', 'WATO');
  resolve(m);
  if (t.visibility === 'secret') {
    const v = playerView(m, players.FTM);
    assert.ok(v.treaties.some((x) => x.id === t.id && x.known));
  }
});

test('breaking a non-aggression pact costs reputation and funds', () => {
  const { m, players } = sixPlayerMatch();
  const region = Object.values(m.world.regions).find((r) => r.controller === 'WATO' && r.cells.FTM > 0)
    ?? m.world.regions.REGION_001;
  region.cells.FTM = Math.max(1, region.cells.FTM);
  region.controller = 'WATO';
  const t = m.propose(players.WATO, { to: 'FTM', kind: 'non-aggression', duration: 4, visibility: 'public' });
  m.respond(players.FTM, t.id, true);
  const rep = m.world.orgs.FTM.reputation;
  m.order(players.FTM, 'agitate', region.id);
  resolve(m);
  assert.equal(t.status, 'breached');
  assert.equal(t.breachedBy, 'FTM');
  assert.equal(m.world.orgs.FTM.reputation, rep - 15);
  assert.equal(m.history.breaches.length, 1);
});

test('private messages never reach other organisations', () => {
  const { m, players } = sixPlayerMatch();
  m.chat(players.WATO, 'org:WATO', 'internal only');
  m.chat(players.WATO, 'pair:EAC|WATO', 'just us two');
  m.chat(players.WATO, 'global', 'hello all');
  assert.throws(() => m.chat(players.SCC, 'org:WATO', 'x'), /cannot post/);
  const texts = (org) => playerView(m, players[org]).messages.map((x) => x.text);
  assert.deepEqual(texts('WATO'), ['internal only', 'just us two', 'hello all']);
  assert.deepEqual(texts('EAC'), ['just us two', 'hello all']);
  assert.deepEqual(texts('SCC'), ['hello all']);
});

test('views hide other organisations\' funds and undetected network cells', () => {
  const { m, players } = sixPlayerMatch();
  const v = playerView(m, players.WATO);
  assert.equal(typeof v.world.orgs.WATO.funds, 'number');
  assert.equal(v.world.orgs.EAC.funds, null);
  assert.equal(v.world.orgs.FTM.exposure, null);
  for (const r of Object.values(v.world.regions)) if (r.intel < 50) assert.equal(r.cells, null);
  assert.ok(!('token' in v.players[0]));
  assert.ok(!JSON.stringify(v).includes(players.EAC.token));
});

test('regions collapse and can recover', () => {
  const { m, players } = sixPlayerMatch();
  const r = m.world.regions.REGION_016;
  r.stability = 10;
  resolve(m);
  assert.equal(r.collapsed, true);
  assert.equal(m.history.collapses.length, 1);
  assert.throws(() => m.order(players.EAC, 'develop', 'REGION_016'), /collapsed/);
  m.order(players.SCC, 'aid', 'REGION_016');
  m.order(players.EAC, 'aid', 'REGION_016');
  r.pressure = 20;
  resolve(m);
  m.order(players.SCC, 'stabilise', 'REGION_016');
  resolve(m);
  assert.equal(r.collapsed, false, `recovery ${r.recovery}, stability ${r.stability}, pressure ${r.pressure}`);
  assert.equal(m.history.recoveries.length, 1);
});

test('double agents can be exposed by an internal investigation', () => {
  const { m, players } = sixPlayerMatch({ extra: [['WATO second', 'WATO']] });
  const a = players['WATO second'];
  a.secret.doubleAgent = { network: 'PLF' };
  m.order(a, 'leak', null);
  m.order(players.WATO, 'accuse', a.id);
  resolve(m);
  assert.equal(a.exposed, true);
  assert.throws(() => m.order(a, 'leak', null), /exposed/);
});

test('wrong accusations cost reputation', () => {
  const { m, players } = sixPlayerMatch({ extra: [['WATO second', 'WATO']] });
  players['WATO second'].secret.doubleAgent = null;
  const rep = m.world.orgs.WATO.reputation;
  m.order(players.WATO, 'accuse', players['WATO second'].id);
  resolve(m);
  assert.equal(m.world.orgs.WATO.reputation, rep - 5);
});

test('the match ends after 12 rounds with exactly one organisation winner', () => {
  const { m } = sixPlayerMatch();
  let guard = 0;
  while (m.phase !== 'finished' && guard++ < 40) m.advancePhase();
  assert.equal(m.phase, 'finished');
  assert.equal(m.round, 12);
  assert.equal(m.epoch, 4);
  assert.ok(ORG_IDS.includes(m.outcome.winner));
  assert.equal(m.outcome.ranking.length, 6);
  assert.ok(['coalition', 'crisis', 'stalemate'].includes(m.outcome.global.side));
  const again = finalOutcome(m);
  assert.equal(again.winner, m.outcome.winner, 'winner selection is deterministic');
});

test('eight collapsed regions end the match immediately', () => {
  const { m } = sixPlayerMatch();
  Object.values(m.world.regions).slice(0, 8).forEach((r) => { r.stability = 0; r.pressure = 99; });
  resolve(m);
  assert.equal(m.phase, 'finished');
  assert.equal(m.outcome.global.side, 'crisis');
});

test('reconnection by token keeps the seat; host hands over after a timeout', () => {
  const { m, players, clock: c } = sixPlayerMatch();
  const host = players.WATO;
  assert.equal(m.byToken(host.token), host);
  assert.equal(m.byToken('nope'), undefined);
  m.setConnected(host, false);
  c.advance(HOST_HANDOVER_MS + 1000);
  m.tick();
  assert.notEqual(m.hostId, host.id);
  m.setConnected(host, true);
  assert.equal(host.connected, true);
  assert.equal(host.org, 'WATO');
});

test('timers advance phases and pause when everyone is away', () => {
  const { m, clock: c } = sixPlayerMatch();
  assert.equal(m.round, 1);
  c.advance(m.settings.orderSeconds * 1000 + 10);
  m.tick();
  assert.equal(m.round, 2);
  for (const p of m.players) m.setConnected(p, false);
  m.tick();
  assert.equal(m.paused, true);
  c.advance(10 * 60 * 1000);
  m.tick();
  assert.equal(m.round, 2, 'no progress while paused');
});

test('ceasefires freeze operations, then resume them where they were', () => {
  const { m: m2, players: p2 } = sixPlayerMatch({ seed: 5 });
  while (m2.round < 3) resolve(m2);
  run(m2, Math.ceil((m2.cycleEndsAt - m2.now()) / 1000) - 10);
  const op = m2.order(p2.WATO, 'develop', 'REGION_001');
  run(m2, 15);
  assert.equal(m2.phase, 'ceasefire');
  assert.throws(() => m2.order(p2.EAC, 'stabilise', 'REGION_020'), /Ceasefire/);
  const left = op.endAt - m2.now();
  run(m2, 30);
  assert.ok(!op.done, 'operations are frozen during the ceasefire');
  run(m2, 40);
  assert.equal(m2.phase, 'live');
  assert.ok(op.endAt - m2.now() <= left, 'the operation keeps its remaining time');
});

test('control recomputation is stable', () => {
  const { m } = sixPlayerMatch();
  const before = JSON.stringify(Object.values(m.world.regions).map((r) => r.controller));
  recomputeControl(m.world);
  assert.equal(JSON.stringify(Object.values(m.world.regions).map((r) => r.controller)), before);
});

test('recommended moves are valid, queueable and do not consume the match RNG', () => {
  const { m, players } = sixPlayerMatch({ seed: 21 });
  for (const org of ORG_IDS) {
    const p = players[org];
    const before = m.rng.state;
    const v = playerView(m, p);
    assert.equal(m.rng.state, before, `${org}: computing suggestions must not roll dice`);
    assert.ok(v.suggestions.length >= 1, `${org} gets at least one suggestion`);
    for (const stance of ['aggressive', 'neutral', 'defensive']) {
      assert.ok(v.suggestionsByStance[stance].length >= 1, `${org} gets ${stance} suggestions`);
      for (const s of v.suggestionsByStance[stance]) assert.ok(s.why && s.label);
    }
    assert.equal(m.rng.state, before, `${org}: stance suggestions must not roll dice`);
    for (const s of v.suggestions) assert.ok(s.why && s.label);
    const s = v.suggestions.find((x) => x.action !== 'move') ?? v.suggestions[0];
    if (s.action === 'move') { m.move(p, s.team, s.target); continue; }
    m.order(p, s.action, s.target);
    assert.ok(!playerView(m, p).suggestions.some((x) => x.action === s.action && x.target === s.target), 'running operation drops off the list');
  }
});

test('standing shows only your own score and rank', () => {
  const { m, players } = sixPlayerMatch();
  const v = playerView(m, players.WATO);
  assert.equal(typeof v.standing.score, 'number');
  assert.ok(v.standing.rank >= 1 && v.standing.rank <= 6);
  assert.ok(!('scores' in v.standing));
});
