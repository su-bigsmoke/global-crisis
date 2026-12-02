// AI rivals with personalities. Every AI-run organisation gets a fictional leader (an archetype, never a real
// person) who talks in chat, sends treaty proposals to human players, threatens the leader, holds grudges and
// sometimes betrays. Everything here is flavour plus diplomacy; operations stay in ai.js.
import { ALLIANCES, NETWORKS, ORG_IDS } from '../../shared/rules.js';
import { REGION } from '../data.js';
import { activeTreaties, partnerOf } from './diplomacy.js';
import { orgScores, globalOutcome } from './victory.js';

const nowOf = (m) => (m.now ? m.now() : Date.now());

export const LEADERS = {
  WATO: { name: 'Admiral Vance Hollister', style: 'hawk', diplomacy: 0.45, aggression: 0.8 },
  EAC: { name: 'Chairwoman Lin Mei-Ra', style: 'strategist', diplomacy: 0.7, aggression: 0.5 },
  SCC: { name: 'Presidente Aurelio Cruz', style: 'populist', diplomacy: 0.6, aggression: 0.6 },
  CEC: { name: 'Commissar Oleg Varn', style: 'strongman', diplomacy: 0.35, aggression: 0.9 },
  FTM: { name: 'The Conductor', style: 'zealot', diplomacy: 0.3, aggression: 0.9 },
  PLF: { name: 'Comrade Ash', style: 'revolutionary', diplomacy: 0.5, aggression: 0.7 },
};

// Lines by situation and style. {you} = target organisation, {region} = a region name.
const LINES = {
  hello: {
    hawk: ['WATO fleets are at sea. Choose your friends carefully, {you}.', 'Stability through strength. Stay out of our waters.'],
    strategist: ['A long game rewards patience. I am very patient.', 'EAC will be the last one standing. Shall we talk, {you}?'],
    populist: ['The people of the South are with SCC. Who is with you?', 'Bienvenidos. Make me an offer I cannot refuse.'],
    strongman: ['CEC does not negotiate from weakness. Negotiate with us from yours.', 'Order will come to the East. And beyond.'],
    zealot: ['The music is already playing. You simply cannot hear it yet.', 'Everything burns beautifully at the right tempo.'],
    revolutionary: ['Every border is a lie. Every port is ours.', 'The ports belong to the people. And the people belong to us.'],
  },
  lead: {
    hawk: ['{you} is getting ahead of itself. We will correct that.', 'Enjoy first place, {you}. It is a lonely spot.'],
    strategist: ['{you} leads. Leaders make the best targets.', 'Interesting move, {you}. Unwise, but interesting.'],
    populist: ['{you} thinks it owns the world? The people disagree.', 'Everyone, look at {you}: that is what greed looks like.'],
    strongman: ['{you}, you have been noted. Being noted is not good.', 'Too much success, {you}. That can be fixed.'],
    zealot: ['{you} shines brightest. The brightest burn first.', 'I have a special song for {you}.'],
    revolutionary: ['{you} is the new empire. Empires fall.', 'Comrades, {you} is the enemy of the week.'],
  },
  flashWin: {
    hawk: ['Boots on the ground in {region}. That is how it is done.', 'WATO answered in {region}. Where were the rest of you?', '{region} is secure. You are welcome.'],
    strategist: ['{region}: handled. Others were still reading the briefing.', 'We were in {region} before the headlines.', 'Another crisis in {region}, another favour owed to EAC.'],
    populist: ['SCC was first in {region}. As always.', 'The people of {region} will remember who showed up.', '{region}? Done. Next.'],
    strongman: ['CEC restored order in {region}. Note the speed.', '{region} is quiet now. Quiet is good.', 'Chaos in {region} ended the moment we arrived.'],
    zealot: ['{region} is ripe.', 'Such a lovely crowd in {region}.'],
    revolutionary: ['{region} sends its regards.', 'The streets of {region} are listening.'],
  },
  lostRegion: {
    hawk: ['Losing {region} is a setback, not a defeat.'],
    strategist: ['{region} was a pawn. Pawns are for trading.'],
    populist: ['{region} will remember who abandoned it.'],
    strongman: ['Whoever took {region} will regret it.'],
    zealot: ['{region} was getting boring anyway.'],
    revolutionary: ['They took {region}? We will take it back from the streets.'],
  },
  cured: {
    zealot: ['You think one cure stops the music? There is always an encore.', 'A cure. How quaint. Variants are my favourite remix.'],
    revolutionary: ['Your vaccine will not reach the ports in time.', 'Cure the body, the movement lives on.'],
  },
  betray: {
    hawk: ['Our agreement with {you} no longer serves WATO.'],
    strategist: ['Nothing personal, {you}. Simply arithmetic.'],
    populist: ['The people demanded it. Sorry, {you}.'],
    strongman: ['CEC tears up paper when paper gets in the way.'],
    zealot: ['Promises are just notes in a song, {you}.'],
    revolutionary: ['Alliances with empires are temporary, {you}.'],
  },
};

const pick = (m, list) => list[m.rng.int(0, list.length - 1)];
const fill = (s, ctx) => s.replace('{you}', ctx.you ?? 'friend').replace('{region}', ctx.region ?? 'the region');

/** Give AI players their leader name. */
export function nameAI(match) {
  for (const p of match.players) {
    if (!p.isAI || !LEADERS[p.org]) continue;
    p.name = LEADERS[p.org].name;
    p.persona = LEADERS[p.org].style;
  }
}

function say(match, p, kind, ctx = {}, force = false) {
  const t = nowOf(match);
  const lines = LINES[kind]?.[p.persona];
  if (!lines) return false;
  if (!force && t < (p.nextChatAt ?? 0)) return false;
  p.nextChatAt = t + 45_000 + match.rng.int(0, 30_000);
  const fresh = lines.filter((l) => !(p.saidLines ?? []).includes(l));
  const line = pick(match, fresh.length ? fresh : lines);
  p.saidLines = [...(p.saidLines ?? []), line].slice(-6);
  try { match.chat(p, 'global', fill(line, ctx)); return true; } catch { return false; }
}

/** Score leader among organisations (from the standing computed for views, if available). */
export function leaderOrg(match) {
  const t = nowOf(match);
  if (match.__leader && t - match.__leader.at < 10_000) return match.__leader.org;
  if (!match.world) return null;
  const scores = orgScores(match, globalOutcome(match.world, false));
  const org = Object.keys(scores).sort((a, b) => scores[b].total - scores[a].total)[0];
  match.__leader = { org, at: t };
  return org;
}

/** Called once a second from Match.tick while the match is live. */
export function personaTick(match) {
  if (match.phase !== 'live') return false;
  const t = nowOf(match);
  const ais = match.players.filter((p) => p.isAI && p.persona);
  const humanOrgs = [...new Set(match.players.filter((p) => !p.isAI && p.org).map((p) => p.org))];
  if (!ais.length || !humanOrgs.length) return false;
  let changed = false;
  // Greetings in the first half minute.
  if (!match.__greeted && t - (match.startedAt ?? t) > 8000) {
    match.__greeted = true;
    for (const p of ais.slice().sort(() => match.rng.next() - 0.5).slice(0, 2)) {
      changed = say(match, p, 'hello', { you: match.rng.pick(humanOrgs) }, true) || changed;
    }
  }
  for (const p of ais) {
    if (t < (p.nextPersonaAt ?? 0)) continue;
    p.nextPersonaAt = t + 20_000 + match.rng.int(0, 15_000);
    const L = LEADERS[p.org];
    const me = p.org;
    const lead = leaderOrg(match);
    // Taunt a human leader.
    if (lead && lead !== me && humanOrgs.includes(lead) && match.rng.chance(0.25 * L.aggression)) {
      changed = say(match, p, 'lead', { you: lead }) || changed;
    }
    // Propose deals to humans (alliances to alliances, networks secretly to anyone).
    if (match.rng.chance(0.3 * L.diplomacy)) {
      const targets = humanOrgs.filter((o) => o !== me && !match.treaties.some((x) => x.parties.includes(o) && x.parties.includes(me) && ['proposed', 'active'].includes(x.status)));
      if (targets.length) {
        const to = match.rng.pick(targets);
        const network = NETWORKS.includes(me);
        const kind = network ? 'non-aggression' : match.rng.pick(['non-aggression', 'intel-sharing', 'joint-operation', 'accord']);
        const shared = Object.keys(REGION).filter((id) => (match.world.regions[id].controlShare?.[me] ?? 0) >= 15 && (match.world.regions[id].controlShare?.[to] ?? 0) >= 15);
        const terms = network
          ? `Look the other way, and we will leave your regions alone.`
          : kind === 'non-aggression' ? `Neither of us operates against the other${shared[0] ? ` in ${REGION[shared[0]].name}` : ''}.`
            : kind === 'intel-sharing' ? 'We share what our analysts see. Both of us see further.'
              : kind === 'joint-operation' ? `Coordinate operations${shared[0] ? ` in ${REGION[shared[0]].name}` : ''}: both of us hit harder.`
                : 'A strategic accord between equals.';
        try {
          match.propose(p, { to, kind, duration: 3 + match.rng.int(0, 2), visibility: network ? 'secret' : 'public', terms });
          changed = true;
        } catch { /* ignore */ }
      }
    }
    // Betrayal: aggressive leaders tear up deals with a human who is pulling ahead.
    if (lead && humanOrgs.includes(lead) && lead !== me && match.rng.chance(0.15 * L.aggression)) {
      const deal = activeTreaties(match, me).find((x) => partnerOf(x, me) === lead);
      if (deal) {
        try {
          say(match, p, 'betray', { you: lead }, true);
          match.denounce(p, deal.id);
          changed = true;
        } catch { /* ignore */ }
      }
    }
  }
  return changed;
}

/** One-off reactions, called from the engine when something happens. */
export function personaReact(match, kind, org, ctx = {}) {
  const p = match.players.find((x) => x.isAI && x.org === org && x.persona);
  if (!p) return;
  if (!match.players.some((x) => !x.isAI)) return;
  if (match.rng.chance(kind === 'cured' ? 0.9 : 0.5)) say(match, p, kind, ctx, kind === 'cured');
}

/** Acceptance odds for proposals to an AI, by personality. */
export function personaAccepts(match, t, receiver) {
  const L = LEADERS[receiver];
  if (!L) return match.rng.chance(0.65);
  // Rivals that lead are viewed with suspicion; secret deals tempt the cynics.
  const lead = leaderOrg(match);
  let p = 0.35 + 0.5 * L.diplomacy;
  if (t.parties[0] === lead) p -= 0.25;
  if (t.visibility === 'secret' && L.aggression > 0.7) p += 0.1;
  return match.rng.chance(Math.max(0.05, Math.min(0.95, p)));
}

export const leaderName = (org) => LEADERS[org]?.name ?? org;
export { ORG_IDS, ALLIANCES };
