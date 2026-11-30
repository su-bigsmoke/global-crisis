import { REGION } from '../data.js';

// Event log with visibility. to = null means public; otherwise an array of organisation ids.
// extra: { headline, region, country } — a tabloid headline turns the event into breaking news on the ticker,
// and region/country let the client jump the map there.
export function addEvent(match, text, to = null, kind = 'info', extra = null) {
  match.events.push({ round: match.round, text, to, kind, at: match.now ? match.now() : Date.now(), ...(extra ?? {}) });
  if (match.events.length > 400) match.events.splice(0, match.events.length - 400);
}

/** Private resolution report for one organisation. */
export function report(match, org, text) {
  (match.reports[org] ||= []).push({ round: match.round, text });
  if (match.reports[org].length > 200) match.reports[org].splice(0, match.reports[org].length - 200);
}

export const visibleEvents = (match, org) => match.events.filter((e) => !e.to || (org && e.to.includes(org)));

/** Global event deck by epoch. Effects are abstract and fictional. */
export const GLOBAL_EVENTS = [
  { id: 'commodity-shock', text: 'A commodity price shock hits {region}: stability -8.', apply: (m, r) => { r.stability -= 8; } },
  { id: 'relief-conference', text: 'An international relief conference convenes: assistance costs 1 less fund this round.', apply: (m) => { m.nextModifiers.aidDiscount = true; } },
  { id: 'data-breach', text: 'A large data breach shakes diplomatic channels: secret treaties are more likely to leak this round.', apply: (m) => { m.nextModifiers.leakBoost = 0.15; } },
  { id: 'election-uncertainty', text: 'Contested elections across {region}: public confidence -10.', apply: (m, r) => { r.confidence -= 10; } },
  { id: 'infrastructure-summit', text: 'An infrastructure investment summit in {region}: infrastructure +8.', apply: (m, r) => { r.infra += 8; } },
  { id: 'crisis-alert', text: 'The abstract crisis indicator spikes in {region}: pressure +8.', apply: (m, r) => { r.pressure += 8; } },
  { id: 'research-breakthrough', text: 'A research consortium shares data: every detected strain\'s cure advances by 5.', apply: (m) => {
    for (const s of Object.values(m.world.outbreak.strains)) if (s.detectedRound && !s.cured) s.cure = Math.min(99, s.cure + 5);
  } },
  { id: 'mass-gathering', text: 'A mass international gathering in {region}: infection there rises by a third.', apply: (m, r) => {
    for (const id of REGION[r.id].members) {
      const row = m.world.outbreak.infection[id];
      for (const k of Object.keys(row)) row[k] = Math.min(100, row[k] * 1.33);
    }
  } },
  { id: 'trade-disruption', text: 'Shipping delays on routes through {region}: stability -5, pressure +4.', apply: (m, r) => { r.stability -= 5; r.pressure += 4; } },
  { id: 'public-solidarity', text: 'A wave of public solidarity in {region}: confidence +10, pressure -5.', apply: (m, r) => { r.confidence += 10; r.pressure -= 5; } },
];
