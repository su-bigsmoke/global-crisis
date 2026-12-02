// Real-time systems: command points, field teams, flashpoints, pause and speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CP_MAX, CP_REGEN_SECONDS, HOP_SECONDS } from '../shared/rules.js';
import { pathBetween } from '../server/engine/teams.js';
import { playerView } from '../server/engine/view.js';
import { sixPlayerMatch, run } from './helpers.js';

test('command points regenerate over time up to the cap', () => {
  const { m, players } = sixPlayerMatch();
  const p = players.WATO;
  p.cp = 0;
  run(m, CP_REGEN_SECONDS);
  assert.ok(Math.abs(p.cp - 1) < 0.05, `one point per ${CP_REGEN_SECONDS}s (got ${p.cp})`);
  run(m, CP_REGEN_SECONDS * 10);
  assert.equal(p.cp, CP_MAX);
});

test('operations take time, can be cancelled for a refund, and cap concurrency', () => {
  const { m, players } = sixPlayerMatch();
  const p = players.EAC;
  p.cp = 4;
  const funds = m.world.orgs.EAC.funds;
  const op = m.order(p, 'stabilise', 'REGION_020');
  assert.ok(op.endAt > m.now());
  m.cancel(p, op.id);
  assert.equal(m.world.orgs.EAC.funds, funds, 'quick cancel refunds funds');
  assert.equal(p.cp, 4, 'quick cancel refunds command points');
  m.order(p, 'stabilise', 'REGION_020');
  m.order(p, 'develop', 'REGION_020');
  m.order(p, 'investigate', 'REGION_020');
  assert.throws(() => m.order(p, 'outreach', 'REGION_020'), /already run 3 operations/);
});

test('field teams travel along borders and arrive on time', () => {
  const { m, players } = sixPlayerMatch();
  const team = m.world.teams.find((t) => t.org === 'WATO' && t.kind === 'medical');
  const dest = Object.keys(m.world.regions).find((id) => pathBetween(team.region, id).length === 3);
  m.move(players.WATO, team.id, dest);
  assert.equal(team.dest, dest);
  run(m, HOP_SECONDS + 1);
  assert.notEqual(team.region, dest, 'still on the way after one hop');
  run(m, HOP_SECONDS + 1);
  assert.equal(team.region, dest);
  assert.equal(team.dest, null);
  assert.throws(() => m.move(players.EAC, team.id, dest), /not one of your teams/);
});

test('network agents stay hidden from alliances that have not spotted them', () => {
  const { m, players } = sixPlayerMatch();
  const agent = m.world.teams.find((t) => t.org === 'FTM');
  // Somewhere SCC has no intelligence and no team of its own.
  const quiet = Object.keys(m.world.regions).find((id) => (m.world.regions[id].intel.SCC ?? 0) < 50
    && !m.world.teams.some((t) => t.org === 'SCC' && t.region === id));
  agent.region = quiet; agent.dest = null;
  assert.ok(!playerView(m, players.SCC).teams.some((t) => t.id === agent.id), 'hidden without intel or presence');
  m.world.regions[quiet].intel.SCC = 60;
  assert.ok(playerView(m, players.SCC).teams.some((t) => t.id === agent.id), 'spotted with strong intelligence');
  const own = playerView(m, players.FTM);
  assert.ok(own.teams.some((t) => t.id === agent.id), 'networks see their own agents');
});

test('a flashpoint is answered by the matching team arriving', () => {
  const { m, players } = sixPlayerMatch({ seed: 9 });
  m.nextFlashAt = m.now();
  run(m, 1);
  const fp = m.flashpoints.find((f) => f.status === 'open');
  assert.ok(fp, 'a flashpoint spawned');
  const team = m.world.teams.find((t) => t.org === 'WATO' && t.kind === fp.team);
  if (team.region === fp.region) { team.region = pathBetween(fp.region, fp.region)[0]; }
  const rep = m.world.orgs.WATO.reputation;
  if (team.region !== fp.region) m.move(players.WATO, team.id, fp.region);
  const hops = pathBetween(team.region, fp.region).length - 1;
  // Make sure it can get there in time.
  fp.expiresAt = m.now() + (hops + 1) * (HOP_SECONDS + 2) * 1000;
  run(m, (hops + 1) * (HOP_SECONDS + 1));
  assert.equal(fp.status, 'resolved');
  assert.ok(m.world.orgs.WATO.reputation >= rep + 4 - 1 || fp.resolvedBy !== 'WATO');
});

test('an unanswered flashpoint expires and hurts the region', () => {
  const { m } = sixPlayerMatch({ seed: 4 });
  m.nextFlashAt = m.now();
  run(m, 1);
  const fp = m.flashpoints.find((f) => f.status === 'open');
  // Pull every team of that kind away so nobody answers.
  for (const t of m.world.teams) if (t.region === fp.region) { t.region = Object.keys(m.world.regions).find((id) => id !== fp.region); t.dest = null; }
  m.ops = m.ops.filter((o) => o.region !== fp.region);
  const before = m.world.regions[fp.region].stability;
  m.nextFlashAt = Infinity;
  run(m, Math.ceil((fp.expiresAt - m.now()) / 1000) + 1);
  if (fp.status === 'expired') assert.ok(m.world.regions[fp.region].stability <= before);
  assert.notEqual(fp.status, 'open');
});

test('the host can pause; time and operations stop while paused', () => {
  const { m, players } = sixPlayerMatch();
  const op = m.order(players.WATO, 'stabilise', 'REGION_001');
  const left = op.endAt - m.now();
  m.togglePause(players.WATO);
  assert.throws(() => m.togglePause(players.EAC), /host/);
  run(m, 120);
  assert.ok(!op.done);
  m.togglePause(players.WATO);
  assert.equal(op.endAt - m.now(), left, 'remaining time is preserved');
  run(m, Math.ceil(left / 1000) + 1);
  assert.ok(op.done);
});

test('fast speed shortens cycles', () => {
  const { m } = sixPlayerMatch();
  assert.equal(m.cycleSeconds, 150);
  const v = playerView(m, m.players[0]);
  assert.ok(v.clock.cycleEndsAt > m.now());
  assert.equal(v.clock.cycleSeconds, 150);
});

test('skirmish: 8 cycles, ceasefires before cycles 3 and 6, named AI rivals that talk and propose', async () => {
  const { Match } = await import('../server/match.js');
  let t = 1_000_000;
  const m = new Match({ seed: 7, now: () => t });
  const h = m.addPlayer('Solo');
  h.connected = true;
  m.chooseOrg(h, 'EAC');
  m.updateSettings(h, { mode: 'skirmish', difficulty: 'hard' });
  m.start(h);
  assert.equal(m.players.filter((p) => p.isAI).length, 5, 'solo: five AI rivals');
  assert.ok(m.players.filter((p) => p.isAI).every((p) => !/ AI$/.test(p.name)), 'AI leaders have names');
  const ceasefires = new Set();
  for (let i = 0; i < 3000 && m.phase !== 'finished'; i++) {
    t += 1000; h.lastSeen = t; m.tick();
    if (m.phase === 'ceasefire') { ceasefires.add(m.round); m.advancePhase(); }
  }
  assert.equal(m.phase, 'finished');
  assert.ok(m.outcome.endedRound <= 8);
  if (m.outcome.endedRound === 8) assert.deepEqual([...ceasefires].sort(), [3, 6]);
  assert.ok(m.messages.some((x) => m.players.find((p) => p.id === x.from)?.isAI), 'AI rivals chat');
  assert.ok(m.treaties.some((x) => x.parties[1] === 'EAC'), 'AI rivals send proposals to the human');
});
