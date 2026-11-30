// World events: fictional set pieces that interrupt the match with a full-screen card, a map effect and,
// for most of them, a decision. Who decides depends on the event: the organisation controlling the region,
// the leading alliance, or every delegate by vote. AI organisations decide on their own.
// Parody leaders are archetypes (the Strongman, the Tech Messiah, the Oil Prince, the Senile Superpower),
// never real people. All effects are abstract.
import { ALLIANCES, NETWORKS } from '../../shared/rules.js';
import { COUNTRY, REGION, REGION_IDS } from '../data.js';
import { clamp, controlledBy } from './world.js';
import { addEvent, report } from './events.js';
import { scaled } from './resolve.js';
import { spawnFlashpoint } from './flashpoints.js';

const nowOf = (m) => (m.now ? m.now() : Date.now());
export const WORLD_EVENT_EVERY = [100, 140]; // seconds between events (normal speed)
export const DECISION_SECONDS = 35;
export const CARD_SECONDS = 12;

const rn = (id) => REGION[id].name;
const bigCountry = (region) => REGION[region].members.slice().sort((a, b) => COUNTRY[b].population - COUNTRY[a].population)[0];
const fixRegion = (r) => { for (const k of ['stability', 'pressure', 'confidence', 'infra']) r[k] = clamp(Math.round(r[k])); for (const a of ALLIANCES) r.intel[a] = clamp(Math.round(r.intel[a])); };
const scaleInfection = (m, region, f) => {
  for (const c of REGION[region].members) {
    const row = m.world.outbreak.infection[c];
    for (const k of Object.keys(row)) row[k] = Math.min(100, row[k] * f);
  }
};
const strainsIn = (m, region) => NETWORKS.filter((n) => REGION[region].members.some((c) => (m.world.outbreak.infection[c][n] ?? 0) >= 1));
const leader = (m) => ALLIANCES.slice().sort((a, b) => controlledBy(m.world, b).length - controlledBy(m.world, a).length
  || m.world.orgs[b].reputation - m.world.orgs[a].reputation)[0];
/** Weighted pick of a region; deterministic through the match RNG. */
function pickRegion(m, weight) {
  const ws = REGION_IDS.map((id) => Math.max(0.1, weight(m.world.regions[id], id)));
  let roll = m.rng.next() * ws.reduce((s, x) => s + x, 0);
  for (let i = 0; i < ws.length; i++) { roll -= ws[i]; if (roll <= 0) return REGION_IDS[i]; }
  return REGION_IDS[0];
}

export const WORLD_EVENTS = [
  {
    id: 'festival', art: 'festival', decider: 'controller',
    title: 'Mega festival in {place}',
    headline: 'BASS DROP OF DOOM: 400,000 ravers descend on {place}',
    text: 'The world\'s loudest music festival opens in {place}. Cancel it and anger the public, or let it play and hope nothing is going around.',
    where: (m) => pickRegion(m, (r, id) => 5 + strainsIn(m, id).length * 20 + r.confidence / 5),
    options: [
      { id: 'cancel', label: 'Cancel it', hint: '−4 funds to the decider, stability −4, confidence −8.',
        apply: (m, e) => { const r = m.world.regions[e.region]; if (e.org) m.world.orgs[e.org].funds = Math.max(0, m.world.orgs[e.org].funds - 4); r.stability -= 4; r.confidence -= 8; } },
      { id: 'play', label: 'Let it play', hint: 'Ticket money (+3 funds), but infection there ×1.6 and every strain present gains 2 evolution points.',
        apply: (m, e) => {
          if (e.org) m.world.orgs[e.org].funds += 3;
          scaleInfection(m, e.region, 1.6);
          for (const n of strainsIn(m, e.region)) m.world.outbreak.strains[n].ep += 2;
          m.world.regions[e.region].pressure += 4;
        } },
    ],
    ai: (m, e) => (strainsIn(m, e.region).length ? 'cancel' : 'play'),
    default: 'play',
  },
  {
    id: 'attack', art: 'blast', decider: 'none',
    title: 'Attack in {place}',
    headline: 'BLAST ROCKS {place}: shadowy "Black Lotus" group claims responsibility',
    text: 'A fictional extremist cell strikes the capital of {place}. Stability crashes and a high-stakes flashpoint opens: the first alliance to respond earns double the usual reward.',
    where: (m) => pickRegion(m, (r) => 5 + r.pressure + (100 - r.stability) / 2),
    options: [{ id: 'auto', label: 'Respond', apply: (m, e) => {
      const r = m.world.regions[e.region];
      r.stability -= 15; r.pressure += 12; r.confidence -= 10;
      spawnFlashpoint(m, e.region, { kind: 'attack', team: 'stabilisation', action: 'aid', title: 'Attack aftermath in {place}', text: 'Rescue crews are overwhelmed in {place}. Send a stabilisation team or deliver assistance.' }, { country: e.country, bonus: 2 });
    } }],
  },
  {
    id: 'summit', art: 'summit', decider: 'vote',
    title: 'Emergency World Summit',
    headline: 'WORLD LEADERS ROUSED FROM BED for emergency summit',
    text: 'Every delegation is summoned to an emergency session. Vote on one resolution; the majority carries.',
    where: () => null,
    options: [
      { id: 'sanctions', label: 'Sanction the most exposed network', hint: 'That network: exposure +15, funds −4.',
        apply: (m) => { const n = NETWORKS.slice().sort((a, b) => m.world.orgs[b].exposure - m.world.orgs[a].exposure)[0]; m.world.orgs[n].exposure = clamp(m.world.orgs[n].exposure + 15); m.world.orgs[n].funds = Math.max(0, m.world.orgs[n].funds - 4); addEvent(m, `Sanctions hit ${n}.`, null, 'global'); } },
      { id: 'relief', label: 'Global relief fund', hint: 'Every alliance +3 funds; every region stability +3.',
        apply: (m) => { for (const a of ALLIANCES) m.world.orgs[a].funds += 3; for (const r of Object.values(m.world.regions)) r.stability += 3; } },
      { id: 'lockdown', label: 'Joint lockdown of the hottest region', hint: 'The most infected region is quarantined (spread −70%, half income).',
        apply: (m) => {
          const ob = m.world.outbreak;
          const hot = REGION_IDS.slice().sort((a, b) => REGION[b].members.reduce((s, c) => s + Object.values(ob.infection[c]).reduce((x, y) => x + y, 0), 0)
            - REGION[a].members.reduce((s, c) => s + Object.values(ob.infection[c]).reduce((x, y) => x + y, 0), 0))[0];
          ob.quarantine[hot] = ob.quarantine[hot] || 'SUMMIT';
          addEvent(m, `The summit seals off ${rn(hot)}.`, null, 'outbreak', { headline: `${rn(hot).toUpperCase()} LOCKED DOWN by world summit`, region: hot });
        } },
      { id: 'nothing', label: 'Issue a strongly worded statement', hint: 'Nothing happens. Networks love it.',
        apply: (m) => { for (const n of NETWORKS) m.world.orgs[n].funds += 2; } },
    ],
    ai: (m, e, org) => (NETWORKS.includes(org) ? 'nothing' : m.world.outbreak && Object.values(m.world.outbreak.strains).some((s) => s.detectedRound && !s.cured) ? 'lockdown' : 'relief'),
    default: 'nothing',
  },
  {
    id: 'coup', art: 'coup', decider: 'none',
    title: 'Power grab in {place}',
    headline: 'COUP AT THE SUMMIT: the "Velvet Hand" seizes {place}',
    text: 'A secretive faction storms a regional summit in {place} and declares itself in charge. Every alliance loses influence there; the first to send an intelligence team or investigate retakes the initiative for triple reward.',
    where: (m) => pickRegion(m, (r) => 5 + (100 - r.stability) + r.pressure / 2),
    options: [{ id: 'auto', label: 'Respond', apply: (m, e) => {
      for (const c of REGION[e.region].members) for (const a of ALLIANCES) m.world.influence[c][a] = clamp(m.world.influence[c][a] - 15);
      m.world.regions[e.region].stability -= 10;
      spawnFlashpoint(m, e.region, { kind: 'coup', team: 'intel', action: 'investigate', title: 'Retake {place}', text: 'The Velvet Hand holds {place}. Send an intelligence team or investigate the region.' }, { country: e.country, bonus: 3, seconds: 75 });
    } }],
  },
  {
    id: 'flare', art: 'flare', decider: 'none',
    title: 'Solar flare',
    headline: 'SATELLITES DOWN: solar flare blinds the world',
    text: 'A massive solar storm knocks out satellites. Every alliance loses half its intelligence coverage everywhere.',
    where: () => null,
    options: [{ id: 'auto', label: 'Brace', apply: (m) => { for (const r of Object.values(m.world.regions)) for (const a of ALLIANCES) r.intel[a] *= 0.5; } }],
  },
  {
    id: 'crash', art: 'crash', decider: 'none',
    title: 'Market crash',
    headline: 'BLACK MONDAY: markets in free fall',
    text: 'Global markets crash overnight. Every alliance loses a quarter of its funds; the networks profit from the chaos (+3 funds).',
    where: () => null,
    options: [{ id: 'auto', label: 'Brace', apply: (m) => {
      for (const a of ALLIANCES) m.world.orgs[a].funds = Math.max(0, Math.round(m.world.orgs[a].funds * 0.75));
      for (const n of NETWORKS) m.world.orgs[n].funds += 3;
    } }],
  },
  {
    id: 'guru', art: 'rumour', decider: 'none',
    title: 'Wellness guru goes viral',
    headline: 'CRYSTALS CURE EVERYTHING, says celebrity wellness guru in {place}',
    text: 'A celebrity guru tells millions to skip treatment. Cure research slows (every detected strain −6 cure progress) and public confidence in {place} falls.',
    where: (m) => pickRegion(m, (r) => 5 + r.confidence / 4),
    options: [{ id: 'auto', label: 'Sigh', apply: (m, e) => {
      for (const s of Object.values(m.world.outbreak.strains)) if (s.detectedRound && !s.cured) s.cure = Math.max(0, s.cure - 6);
      m.world.regions[e.region].confidence -= 12;
    } }],
  },
  {
    id: 'vaccine', art: 'rumour', decider: 'leader',
    title: 'Miracle cure rumour',
    headline: 'MIRACLE JAB? Tech Messiah promises cure "in two weeks"',
    text: 'The Tech Messiah announces a miracle cure on social media. The leading alliance must decide whether to endorse it. It might be real.',
    where: () => null,
    options: [
      { id: 'endorse', label: 'Endorse it', hint: 'Coin flip: every detected strain +10 cure and reputation +4, or reputation −8.',
        apply: (m, e) => {
          const real = m.rng.chance(0.5);
          e.outcome = real ? 'It worked: cure research leaps forward.' : 'It was snake oil. The endorsement backfires.';
          if (real) { for (const s of Object.values(m.world.outbreak.strains)) if (s.detectedRound && !s.cured) s.cure = Math.min(99, s.cure + 10); m.world.orgs[e.org].reputation = clamp(m.world.orgs[e.org].reputation + 4); }
          else m.world.orgs[e.org].reputation = clamp(m.world.orgs[e.org].reputation - 8);
        } },
      { id: 'ignore', label: 'Stay silent', hint: 'Nothing happens.', apply: () => {} },
    ],
    ai: (m, e) => (m.world.orgs[e.org].reputation > 60 ? 'ignore' : 'endorse'),
    default: 'ignore',
  },
  {
    id: 'parade', art: 'parade', decider: 'controller',
    title: 'The Strongman\'s parade',
    headline: 'TANKS ON THE BOULEVARD: the Strongman of {place} demands an audience',
    text: 'The Strongman of {place} stages a vast military parade and invites the region\'s patron. Attending buys calm at a cost to your reputation; boycotting does the opposite.',
    where: (m) => pickRegion(m, (r) => (r.controller ? 10 : 1) + r.pressure / 3),
    options: [
      { id: 'attend', label: 'Attend', hint: 'Stability +10, pressure −6; reputation −4.',
        apply: (m, e) => { const r = m.world.regions[e.region]; r.stability += 10; r.pressure -= 6; if (e.org) m.world.orgs[e.org].reputation = clamp(m.world.orgs[e.org].reputation - 4); } },
      { id: 'boycott', label: 'Boycott', hint: 'Reputation +4; stability −6, pressure +5.',
        apply: (m, e) => { const r = m.world.regions[e.region]; r.stability -= 6; r.pressure += 5; if (e.org) m.world.orgs[e.org].reputation = clamp(m.world.orgs[e.org].reputation + 4); } },
    ],
    ai: (m, e) => (m.world.regions[e.region].stability < 50 ? 'attend' : 'boycott'),
    default: 'boycott',
  },
  {
    id: 'megacity', art: 'oil', decider: 'controller',
    title: 'The Oil Prince\'s mega-city',
    headline: 'GOLD-PLATED METROPOLIS: Oil Prince offers to build in {place}',
    text: 'The Oil Prince offers to build a gleaming mega-city in {place}, paid in full, with "a few conditions".',
    where: (m) => pickRegion(m, (r) => (r.controller ? 10 : 1) + (100 - r.infra) / 4),
    options: [
      { id: 'accept', label: 'Accept the money', hint: 'Infrastructure +15, +5 funds; your influence there −8.',
        apply: (m, e) => { m.world.regions[e.region].infra += 15; if (e.org) { m.world.orgs[e.org].funds += 5; for (const c of REGION[e.region].members) m.world.influence[c][e.org] = clamp(m.world.influence[c][e.org] - 8); } } },
      { id: 'decline', label: 'Decline politely', hint: 'Confidence +6.', apply: (m, e) => { m.world.regions[e.region].confidence += 6; } },
    ],
    ai: (m, e) => (m.world.orgs[e.org]?.funds < 8 ? 'accept' : 'decline'),
    default: 'decline',
  },
  {
    id: 'nap', art: 'sleep', decider: 'none',
    title: 'Senile Superpower naps',
    headline: 'ZZZ: the Senile Superpower falls asleep mid-treaty',
    text: 'The Senile Superpower nods off during a signing ceremony. The oldest public treaty quietly lapses; if there is none, global confidence dips.',
    where: () => null,
    options: [{ id: 'auto', label: 'Wake him', apply: (m, e) => {
      const t = m.treaties.filter((x) => x.status === 'active' && x.visibility === 'public').sort((a, b) => a.round - b.round)[0];
      if (t) { t.status = 'expired'; e.outcome = `The ${t.parties.join('–')} treaty lapsed.`; }
      else for (const r of Object.values(m.world.regions)) r.confidence -= 4;
    } }],
  },
  {
    id: 'exodus', art: 'migration', decider: 'none',
    title: 'Mass exodus from {place}',
    headline: 'EXODUS: millions flee {place}',
    text: 'People flee the most troubled region. Its neighbours take the strain: pressure rises there and some infection travels with them.',
    where: (m) => REGION_IDS.slice().sort((a, b) => (m.world.regions[b].pressure + (m.world.regions[b].collapsed ? 50 : 0)) - (m.world.regions[a].pressure + (m.world.regions[a].collapsed ? 50 : 0)))[0],
    options: [{ id: 'auto', label: 'Brace', apply: (m, e) => {
      const ob = m.world.outbreak;
      m.world.regions[e.region].pressure -= 8;
      for (const nb of REGION[e.region].adjacent) {
        m.world.regions[nb].pressure += 6;
        for (const n of strainsIn(m, e.region)) {
          const c = bigCountry(nb);
          ob.infection[c][n] = Math.min(100, (ob.infection[c][n] ?? 0) + 1.5);
        }
      }
    } }],
  },
];
const DEF = Object.fromEntries(WORLD_EVENTS.map((d) => [d.id, d]));

export function scheduleWorldEvent(match) {
  const [a, b] = WORLD_EVENT_EVERY;
  match.nextWorldEventAt = nowOf(match) + scaled(match, a + match.rng.next() * (b - a)) * 1000;
}

/** Players who may decide the open event. */
export function deciders(match, e) {
  if (e.decider === 'vote') return match.players.filter((p) => p.org);
  if (e.decider === 'controller' || e.decider === 'leader') return match.players.filter((p) => p.org === e.org);
  return [];
}

export function startWorldEvent(match, id) {
  const pool = WORLD_EVENTS.filter((d) => !(match.worldEventLog ?? []).slice(-4).includes(d.id));
  const def = id ? DEF[id] : match.rng.pick(pool.length ? pool : WORLD_EVENTS);
  const region = def.where(match);
  const country = region ? bigCountry(region) : null;
  const place = country ? `${COUNTRY[country].name}` : 'the world';
  const t = nowOf(match);
  let org = null;
  if (def.decider === 'controller') org = match.world.regions[region].controller ?? null;
  if (def.decider === 'leader') org = leader(match);
  const decider = (def.decider === 'controller' && !org) ? 'none' : def.decider;
  const e = {
    id: `w${t.toString(36)}`, def: def.id, art: def.art, decider, org, region, country,
    title: def.title.replace('{place}', place), headline: def.headline.replace('{place}', place.toUpperCase()), text: def.text.replaceAll('{place}', place),
    options: decider === 'none' ? [] : def.options.map((o) => ({ id: o.id, label: o.label, hint: o.hint })),
    votes: {}, createdAt: t, endsAt: decider === 'none' ? t : t + scaled(match, DECISION_SECONDS) * 1000,
    status: decider === 'none' ? 'resolved' : 'open', choice: null, outcome: null, round: match.round,
  };
  (match.worldEventLog ||= []).push(def.id);
  match.worldEvents = [...(match.worldEvents ?? []).slice(-5), e];
  addEvent(match, `World event: ${e.title}. ${e.text}`, null, 'world', { headline: e.headline, region, country, breaking: true });
  if (decider === 'none') apply(match, e, def.options[0]);
  else {
    // AI deciders choose straight away; humans have the countdown.
    for (const p of deciders(match, e)) if (p.isAI) e.votes[p.id] = def.ai(match, e, p.org);
    maybeClose(match, e);
  }
  return e;
}

function apply(match, e, opt) {
  e.choice = opt.id;
  e.status = 'resolved';
  e.resolvedAt = nowOf(match);
  opt.apply(match, e);
  for (const r of Object.values(match.world.regions)) fixRegion(r);
  if (e.decider !== 'none') {
    const who = e.decider === 'vote' ? 'The summit' : e.org;
    addEvent(match, `${e.title}: ${who} chose "${opt.label}". ${e.outcome ?? ''}`.trim(), null, 'world', { region: e.region, country: e.country });
  } else if (e.outcome) addEvent(match, e.outcome, null, 'world');
  if (e.org && e.decider !== 'vote') report(match, e.org, `${e.title}: you chose "${opt.label}".`);
}

function tally(e) {
  const counts = {};
  for (const v of Object.values(e.votes)) counts[v] = (counts[v] ?? 0) + 1;
  return counts;
}

function maybeClose(match, e, force = false) {
  if (e.status !== 'open') return;
  const def = DEF[e.def];
  const who = deciders(match, e);
  const all = who.length > 0 && who.every((p) => e.votes[p.id]);
  if (e.decider !== 'vote' && Object.keys(e.votes).length > 0) {
    // One decision from the deciding organisation is enough.
    const first = Object.values(e.votes)[0];
    return apply(match, e, def.options.find((o) => o.id === first));
  }
  if (!all && !force) return;
  const counts = tally(e);
  let best = def.default;
  let top = -1;
  for (const o of def.options) {
    const c = counts[o.id] ?? 0;
    if (c > top || (c === top && o.id === def.default)) { best = o.id; top = c; }
  }
  apply(match, e, def.options.find((o) => o.id === best));
}

/** A delegate decides or votes. */
export function decide(match, player, eventId, option) {
  const e = (match.worldEvents ?? []).find((x) => x.id === eventId);
  if (!e || e.status !== 'open') throw new Error('That decision is closed.');
  if (!deciders(match, e).includes(player)) throw new Error('This decision is not yours to make.');
  if (!e.options.some((o) => o.id === option)) throw new Error('Unknown option.');
  if (e.decider === 'vote' && e.votes[player.id]) throw new Error('You have already voted.');
  e.votes[player.id] = option;
  maybeClose(match, e);
  return e;
}

export function worldEventsTick(match) {
  const t = nowOf(match);
  let changed = false;
  for (const e of match.worldEvents ?? []) {
    if (e.status === 'open' && t >= e.endsAt) { maybeClose(match, e, true); changed = true; }
  }
  if (match.round >= 2 && match.nextWorldEventAt && t >= match.nextWorldEventAt) {
    startWorldEvent(match);
    scheduleWorldEvent(match);
    changed = true;
  }
  return changed;
}

/** What a player sees: the current or recently finished events, with their own vote and the public tally. */
export function worldEventsView(match, player) {
  const t = nowOf(match);
  return (match.worldEvents ?? []).filter((e) => e.status === 'open' || t - (e.resolvedAt ?? e.createdAt) < CARD_SECONDS * 1000).map((e) => ({
    id: e.id, def: e.def, art: e.art, decider: e.decider, org: e.org, region: e.region, country: e.country,
    title: e.title, headline: e.headline, text: e.text, options: e.options, createdAt: e.createdAt, endsAt: e.endsAt,
    status: e.status, choice: e.choice, outcome: e.outcome, resolvedAt: e.resolvedAt ?? null,
    canDecide: e.status === 'open' && deciders(match, e).includes(player) && !(e.decider === 'vote' && e.votes[player.id]),
    myVote: e.votes[player.id] ?? null,
    tally: e.decider === 'vote' ? tally(e) : null,
    voters: e.decider === 'vote' ? deciders(match, e).length : null,
  }));
}
