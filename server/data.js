// Static world data loaded once at startup.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SHARED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'shared');
const load = (p) => JSON.parse(readFileSync(path.join(SHARED, p), 'utf8'));

const geo = load('geo/countries.json');
const regionsFile = load('regions.json');
const orgsFile = load('organisations.json');
const membershipFile = load('membership.json');
const routesFile = load('routes.json');
const strainsFile = load('strains.json');

export const COUNTRIES = geo.countries;
export const COUNTRY = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));
export const PLAYABLE = COUNTRIES.filter((c) => c.playable);
export const REGIONS = regionsFile.regions;
export const REGION = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
export const REGION_IDS = REGIONS.map((r) => r.id);
export const ORGS = orgsFile.organisations;
export const ORG = Object.fromEntries(ORGS.map((o) => [o.id, o]));
export const ROUTES = routesFile.routes;
export const MEMBERSHIP = membershipFile;
export const STRAINS = strainsFile.strains;
export const STRAIN = Object.fromEntries(STRAINS.map((s) => [s.id, s]));

/** Regions touched by at least one trade route. */
export const ROUTE_REGIONS = new Set(ROUTES.flatMap((r) => r.regions));

/** Region -> playable member countries. */
export const REGION_COUNTRIES = Object.fromEntries(
  REGIONS.map((r) => [r.id, r.members.map((id) => COUNTRY[id])]),
);

/** Economic value 2..10 per region on a log scale of combined GDP. */
export const REGION_VALUE = (() => {
  const gdp = Object.fromEntries(REGIONS.map((r) => [r.id,
    Math.max(1, REGION_COUNTRIES[r.id].reduce((s, c) => s + (c.gdpMillionsUsd || 0), 0))]));
  const logs = Object.values(gdp).map(Math.log10);
  const lo = Math.min(...logs), hi = Math.max(...logs);
  return Object.fromEntries(Object.entries(gdp).map(([id, g]) =>
    [id, Math.round(2 + (8 * (Math.log10(g) - lo)) / (hi - lo))]));
})();

/** Total economic weight of each region (sum of member country weights). */
export const REGION_WEIGHT = Object.fromEntries(REGIONS.map((r) =>
  [r.id, REGION_COUNTRIES[r.id].reduce((s, c) => s + c.economicWeight, 0)]));

export const isAdjacent = (a, b) => REGION[a]?.adjacent.includes(b) ?? false;
