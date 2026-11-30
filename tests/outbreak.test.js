import test from 'node:test';
import assert from 'node:assert/strict';
import { playerView } from '../server/engine/view.js';
import { seed, countriesInfected, advance, detect } from '../server/engine/outbreak.js';
import { TICK_SECONDS, TRAIT_COST } from '../shared/rules.js';
import { sixPlayerMatch, resolve, run } from './helpers.js';

test('the first seeding is free and the strain grows and crosses land borders', () => {
  const { m, players } = sixPlayerMatch();
  m.world.regions.REGION_015.cells.FTM = 2;
  m.order(players.FTM, 'seed', 'NG');
  assert.equal(m.ops.at(-1).funds, 0, 'first seeding costs nothing');
  resolve(m);
  const ob = m.world.outbreak;
  assert.ok(ob.strains.FTM.seeded);
  assert.equal(ob.strains.FTM.origin, 'NG');
  const start = ob.infection.NG.FTM;
  for (let i = 0; i < 3; i++) resolve(m);
  assert.ok(ob.infection.NG.FTM > start * 2, 'grows inside the origin country');
  assert.ok(['BJ', 'NE', 'CM', 'TD'].some((c) => ob.infection[c].FTM > 0), 'reaches a land neighbour');
});

test('unseeded strains are released automatically after round 1', () => {
  const { m } = sixPlayerMatch();
  resolve(m);
  for (const s of Object.values(m.world.outbreak.strains)) assert.ok(s.seeded);
});

test('quarantine slows spread out of a region', () => {
  const run = (quarantine) => {
    const { m, players } = sixPlayerMatch({ seed: 5 });
    seed(m, 'PLF', 'BR', 10);
    if (quarantine) {
      m.world.regions.REGION_004.controller = 'SCC';
      m.order(players.SCC, 'quarantine', 'REGION_004');
    }
    for (let i = 0; i < 4; i++) resolve(m);
    return ['AR', 'PY', 'BO', 'PE', 'CO', 'VE', 'UY'].reduce((s, c) => s + m.world.outbreak.infection[c].PLF, 0);
  };
  const open = run(false);
  const closed = run(true);
  assert.ok(closed < open * 0.6, `quarantined ${closed.toFixed(2)} vs open ${open.toFixed(2)}`);
});

test('quarantine needs control or influence and costs income', () => {
  const { m, players } = sixPlayerMatch();
  assert.throws(() => m.order(players.EAC, 'quarantine', 'REGION_001'), /control or at least 20%/);
  m.order(players.WATO, 'quarantine', 'REGION_001');
  resolve(m);
  assert.equal(m.world.outbreak.quarantine.REGION_001, 'WATO');
  assert.ok(m.reports.WATO.some((r) => r.text.includes('quarantined')));
});

test('cure research needs detection, then completes and credits the researchers', () => {
  const { m, players } = sixPlayerMatch();
  seed(m, 'FTM', 'MX', 5);
  assert.throws(() => m.order(players.WATO, 'research', 'FTM'), /not been detected/);
  detect(m, 'FTM', 'WATO');
  const s = m.world.outbreak.strains.FTM;
  s.cure = 90;
  let guard = 0;
  while (!s.cured && guard++ < 20) {
    for (const p of [players.WATO, players.EAC]) {
      m.world.orgs[p.org].funds += 10;
      p.cp = 4;
      try { m.order(p, 'research', 'FTM'); } catch { /* already running */ }
    }
    run(m, 32);
  }
  assert.ok(s.cured, 'cured');
  assert.ok(s.cureCredit.WATO > 0 && s.cureCredit.EAC > 0 && s.cureCredit.SCC === 0);
  for (let i = 0; i < 6 && !s.eradicated; i++) resolve(m);
  assert.ok(countriesInfected(m.world.outbreak, 'FTM') === 0, 'cured strain recedes');
});

test('investigation detects a hidden strain', () => {
  const { m, players } = sixPlayerMatch();
  m.world.outbreak.strains.PLF.traits.stealth = 4; // keep it from being detected by spread first
  m.world.outbreak.strains.PLF.perk = {};
  seed(m, 'PLF', 'IN', 5);
  m.world.regions.REGION_019.intel.EAC = 40;
  m.order(players.EAC, 'investigate', 'REGION_019');
  resolve(m);
  assert.equal(m.world.outbreak.strains.PLF.detectedBy, 'EAC');
});

test('evolution spends points, respects limits and is network-only', () => {
  const { m, players } = sixPlayerMatch();
  const s = m.world.outbreak.strains.PLF;
  s.ep = TRAIT_COST[0] + TRAIT_COST[1];
  m.evolve(players.PLF, 'spread');
  m.evolve(players.PLF, 'spread');
  assert.equal(s.traits.spread, 2);
  assert.equal(s.ep, 0);
  assert.throws(() => m.evolve(players.PLF, 'spread'), /evolution points/);
  assert.throws(() => m.evolve(players.WATO, 'spread'), /Only networks/);
  assert.ok(m.world.outbreak.strains.FTM.kind && m.world.outbreak.strains.PLF.kind, 'both networks have a roster strain');
  assert.notEqual(m.world.outbreak.strains.FTM.kind, m.world.outbreak.strains.PLF.kind);
});

test('undetected strains are invisible to everyone but their network', () => {
  const { m, players } = sixPlayerMatch();
  seed(m, 'FTM', 'KZ', 5);
  const own = playerView(m, players.FTM).world.outbreak;
  const ally = playerView(m, players.WATO).world.outbreak;
  const rival = playerView(m, players.PLF).world.outbreak;
  assert.ok(own.infection.KZ[0] > 0);
  assert.equal(own.strains.FTM.name, m.world.outbreak.strains.FTM.name);
  assert.ok(own.strains.FTM.parodyOf);
  assert.equal(ally.strains.FTM.hidden, true);
  assert.ok(!ally.infection.KZ, 'no infection data leaks');
  assert.equal(rival.strains.FTM.hidden, true);
  assert.equal(ally.strains.FTM.ep, undefined);
  detect(m, 'FTM', null);
  const after = playerView(m, players.WATO).world.outbreak;
  assert.ok(after.infection.KZ[0] > 0);
  assert.equal(after.strains.FTM.ep, null, 'evolution points stay private');
});

test('the outbreak advances between turns and a round totals one full step', () => {
  const { m, clock } = sixPlayerMatch({ seed: 9 });
  seed(m, 'PLF', 'BR', 5);
  const before = m.world.outbreak.infection.BR.PLF;
  clock.advance(TICK_SECONDS * 1000 + 10);
  m.tick();
  const mid = m.world.outbreak.infection.BR.PLF;
  assert.ok(mid > before, 'a tick moved the outbreak');
  assert.ok(m.world.outbreak.progress > 0 && m.world.outbreak.progress < 1);
  resolve(m);
  assert.equal(m.world.outbreak.progress, 0, 'progress resets each round');
});

test('a fully infected world ends the match immediately as a crisis', () => {
  const { m } = sixPlayerMatch();
  for (const row of Object.values(m.world.outbreak.infection)) { row.FTM = 40; row.PLF = 30; }
  m.world.outbreak.strains.FTM.seeded = true;
  advance(m, 0.01);
  resolve(m);
  assert.equal(m.phase, 'finished');
  assert.equal(m.outcome.global.side, 'crisis');
});

test('networks choose parody strains in the lobby; quirks apply at launch', async () => {
  const { Match } = await import('../server/match.js');
  const m = new Match({ seed: 1, now: () => 0 });
  const a = m.addPlayer('a');
  const b = m.addPlayer('b');
  const c = m.addPlayer('c');
  assert.throws(() => m.chooseStrain(a, 'smallfox'), /Pick FTM or PLF/);
  m.chooseOrg(a, 'FTM');
  m.chooseOrg(b, 'PLF');
  m.chooseStrain(a, 'great-sweat');
  assert.throws(() => m.chooseStrain(b, 'great-sweat'), /already chosen/);
  m.chooseStrain(b, 'disco-fever');
  m.chooseOrg(c, 'WATO');
  m.start(a);
  const s = m.world.outbreak.strains;
  assert.equal(s.FTM.name, 'The Great British Sweat');
  assert.equal(s.FTM.traits.stealth, 1);
  assert.equal(s.PLF.name, 'Strasbourg Disco Fever');
  assert.equal(s.PLF.traits.disruption, 1);
  assert.throws(() => m.chooseStrain(a, 'smallfox'), /fixed/);
});

test('modern parody quirks: CORVID-19 leaks through quarantine, HIVeto hides longer', async () => {
  const { assignStrain } = await import('../server/engine/outbreak.js');
  const leak = (kind) => {
    const { m } = sixPlayerMatch({ seed: 4 });
    assignStrain(m.world, 'PLF', kind);
    m.world.outbreak.strains.PLF.traits.stealth = 4;
    seed(m, 'PLF', 'BR', 10);
    m.world.outbreak.quarantine.REGION_004 = 'SCC';
    for (let i = 0; i < 3; i++) resolve(m);
    return m.world.outbreak.infection.BR.PLF;
  };
  assert.ok(leak('corvid-19') > leak('smallfox') * 0.9, 'quarantine holds CORVID-19 back less');
  const { m } = sixPlayerMatch({ seed: 6 });
  assignStrain(m.world, 'FTM', 'hiveto');
  m.world.outbreak.strains.FTM.traits.stealth = 0;
  for (const c of ['NG', 'GH', 'BJ', 'TG', 'CI', 'SN']) seed(m, 'FTM', c, 2);
  advance(m, 0.01);
  assert.equal(m.world.outbreak.strains.FTM.detectedRound, null, 'six countries are not enough for HIVeto');
});
