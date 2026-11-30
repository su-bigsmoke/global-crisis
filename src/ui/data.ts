// Static data bundled with the client (same files the server reads).
import geoMeta from '../../shared/geo/countries.json';
import regionsFile from '../../shared/regions.json';
import orgsFile from '../../shared/organisations.json';
import routesFile from '../../shared/routes.json';
import strainsFile from '../../shared/strains.json';
import type { OrgId } from './types';

export interface CountryMeta {
  id: string; iso2: string | null; iso3: string | null; name: string; formalName: string | null; sovereign: string;
  status: string; playable: boolean; region: string | null; continent: string; population: number;
  gdpMillionsUsd: number; economicWeight: number; label: [number, number]; bbox: [number, number, number, number]; mainBbox: [number, number, number, number]; tiny: boolean;
}
export interface RegionMeta {
  id: string; name: string; coverage: string; importance: number; economy: string; trade: string;
  members: string[]; associated: string[]; adjacent: string[];
}
export interface OrgMeta {
  id: OrgId; short: string; name: string; kind: 'alliance' | 'network'; color: string; tagline: string;
  doctrine: string; strengths: string[]; bonus: { action: string; effect: string }; factions: string[];
}

export const COUNTRIES = (geoMeta as { countries: CountryMeta[] }).countries;
export const COUNTRY: Record<string, CountryMeta> = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));
export const REGION_CENTROIDS = (geoMeta as { regionCentroids: Record<string, [number, number]> }).regionCentroids;
export const REGIONS = (regionsFile as { regions: RegionMeta[] }).regions;
export const REGION: Record<string, RegionMeta> = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
export const ORGS = (orgsFile as { organisations: OrgMeta[] }).organisations;
export const ORG: Record<string, OrgMeta> = Object.fromEntries(ORGS.map((o) => [o.id, o]));
export interface StrainMeta { id: string; name: string; parodyOf: string; era: string; blurb: string; quirk: string }
export const STRAINS = (strainsFile as { strains: StrainMeta[] }).strains;
export const ROUTES = (routesFile as { routes: { id: string; name: string; kind: string; regions: string[] }[] }).routes;

/** Bounding box of a region in map units. */
export const REGION_BBOX: Record<string, [number, number, number, number]> = Object.fromEntries(REGIONS.map((r) => {
  // Main landmass of each member, so overseas territories do not stretch the frame.
  const bs = r.members.map((m) => COUNTRY[m].mainBbox);
  return [r.id, [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])),
    Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))]];
}));

export const flag = (iso2: string | null) => (iso2 && /^[A-Z]{2}$/.test(iso2)
  ? String.fromCodePoint(...[...iso2].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '');

export const NEUTRAL = '#3a4655';
export const NONPLAYABLE = '#262f3a';
export const orgColor = (o: string | null | undefined) => (o ? ORG[o]?.color ?? NEUTRAL : NEUTRAL);

import type { OutbreakView } from './types';
/** Population-weighted infection of one strain column in a region (visible data only). */
export function regionInfection(ob: OutbreakView, regionId: string, col: number) {
  const r = REGION[regionId];
  let pop = 0;
  let sum = 0;
  for (const m of r.members) {
    const p = Math.max(1, COUNTRY[m].population);
    pop += p;
    sum += (ob.infection[m]?.[col] ?? 0) * p;
  }
  return pop ? sum / pop : 0;
}
