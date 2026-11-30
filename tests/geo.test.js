import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COUNTRIES, PLAYABLE, REGIONS, REGION, MEMBERSHIP, ROUTES } from '../server/data.js';

const world = JSON.parse(readFileSync(new URL('../public/geo/world.json', import.meta.url), 'utf8'));

test('country identifiers are unique and ISO-shaped', () => {
  const ids = COUNTRIES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of COUNTRIES) {
    assert.match(c.id, /^([A-Z]{2}|X-[A-Z]{3})$/, c.id);
    if (c.iso2) assert.match(c.iso2, /^[A-Z]{2}$/);
    if (c.iso3) assert.match(c.iso3, /^[A-Z]{3}$/);
    if (c.playable) {
      assert.equal(c.id, c.iso2, `${c.id} playable countries use ISO alpha-2`);
      assert.ok(c.iso3, `${c.id} has ISO alpha-3`);
    }
  }
});

test('all 193 UN member states are playable and in exactly one region', () => {
  assert.equal(PLAYABLE.length, 193);
  const seen = new Map();
  for (const r of REGIONS) for (const m of r.members) {
    assert.ok(!seen.has(m), `${m} appears in ${seen.get(m)} and ${r.id}`);
    seen.set(m, r.id);
  }
  for (const c of PLAYABLE) assert.equal(seen.get(c.id), c.region, c.id);
  assert.equal(seen.size, 193);
});

test('there are 22 strategic regions with stable identifiers', () => {
  assert.equal(REGIONS.length, 22);
  REGIONS.forEach((r, i) => assert.equal(r.id, `REGION_${String(i + 1).padStart(3, '0')}`));
  const legacy = ['Frostgate', 'Ember Isles', 'Highmere', 'Tamarind Bay'];
  for (const r of REGIONS) assert.ok(!legacy.includes(r.name));
});

test('region adjacency is symmetric and refers to real regions', () => {
  for (const r of REGIONS) {
    assert.ok(r.adjacent.length > 0, r.id);
    for (const a of r.adjacent) {
      assert.ok(REGION[a], `${r.id} -> ${a}`);
      assert.ok(REGION[a].adjacent.includes(r.id), `${a} does not list ${r.id}`);
    }
  }
});

test('non-sovereign entities are neutral and classified', () => {
  for (const c of COUNTRIES.filter((x) => !x.playable)) {
    assert.ok(['observer', 'partially_recognised', 'disputed', 'dependency', 'unassigned'].includes(c.status), c.id);
  }
  const byId = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));
  assert.equal(byId.TW.status, 'partially_recognised');
  assert.equal(byId.EH.status, 'disputed');
  assert.equal(byId.PS.status, 'observer');
  assert.equal(byId.GL.status, 'dependency');
});

test('every country has a valid projected polygon path', () => {
  for (const c of COUNTRIES) {
    const d = world.countries[c.id];
    assert.ok(typeof d === 'string' && d.startsWith('M') && d.length > 10, `${c.id} path`);
    assert.ok(!/NaN|Infinity/.test(d), `${c.id} path has invalid numbers`);
    const [x0, y0, x1, y1] = c.bbox;
    assert.ok(x0 >= 0 && y0 >= 0 && x1 <= world.width + 0.5 && y1 <= world.height + 0.5, `${c.id} bbox in map`);
  }
  for (const r of REGIONS) assert.ok(world.regionOutlines[r.id]?.startsWith('M'), `${r.id} outline`);
});

test('alliance membership is non-overlapping and uses playable countries', () => {
  const seen = new Map();
  const playable = new Set(PLAYABLE.map((c) => c.id));
  for (const [alliance, tiers] of Object.entries(MEMBERSHIP.members)) {
    for (const ids of Object.values(tiers)) for (const id of ids) {
      assert.ok(playable.has(id), `${id} not playable`);
      assert.ok(!seen.has(id), `${id} in ${seen.get(id)} and ${alliance}`);
      seen.set(id, alliance);
    }
  }
  for (const { country, alliances } of MEMBERSHIP.contested) {
    assert.ok(playable.has(country) && !seen.has(country), country);
    assert.equal(alliances.length, 2);
  }
  // Alliances are cross-continental, not one continent each.
  const continents = {};
  for (const [id, a] of seen) (continents[a] ||= new Set()).add(COUNTRIES.find((c) => c.id === id).continent);
  for (const set of Object.values(continents)) assert.ok(set.size >= 2);
});

test('trade routes connect real regions', () => {
  for (const r of ROUTES) for (const id of r.regions) assert.ok(REGION[id], `${r.id}: ${id}`);
});
