// Organisation objectives (public) and personal objectives (secret), including double agents.
import { ALLIANCES, NETWORKS } from '../../shared/rules.js';
import { REGION, REGION_IDS, ROUTE_REGIONS, PLAYABLE, isAdjacent } from '../data.js';
import { controlledBy } from './world.js';
import { countriesInfected, regionInfection } from './outbreak.js';

const regionName = (id) => REGION[id]?.name ?? id;
const cellRegions = (w, net, min = 1) => Object.values(w.regions).filter((r) => r.cells[net] >= min);

/** Organisation objectives: each returns progress 0..1 and a description. Public to all players. */
export const ORG_OBJECTIVES = {
  WATO: {
    text: 'Hold North America and Northern Europe and control at least 4 regions.',
    progress: (w) => {
      const own = controlledBy(w, 'WATO').filter((r) => !r.collapsed);
      const core = ['REGION_001', 'REGION_006'].filter((id) => w.regions[id].controller === 'WATO' && !w.regions[id].collapsed).length;
      return Math.min(1, (core / 2) * 0.5 + Math.min(own.length, 4) / 8);
    },
  },
  EAC: {
    text: 'Control at least 4 regions with average infrastructure of 65 or more.',
    progress: (w) => {
      const own = controlledBy(w, 'EAC').filter((r) => !r.collapsed);
      if (!own.length) return 0;
      const infra = own.reduce((s, r) => s + r.infra, 0) / own.length;
      return Math.min(1, Math.min(own.length, 4) / 8 + Math.min(infra, 65) / 130);
    },
  },
  SCC: {
    text: 'Control at least 5 regions with average stability of 50 or more.',
    progress: (w) => {
      const own = controlledBy(w, 'SCC').filter((r) => !r.collapsed);
      if (!own.length) return 0;
      const stab = own.reduce((s, r) => s + r.stability, 0) / own.length;
      return Math.min(1, Math.min(own.length, 5) / 10 + Math.min(stab, 50) / 100);
    },
  },
  CEC: {
    text: 'Hold Russia and Eastern Europe, the Caucasus and Central Asia, and either Western Europe or the Middle East.',
    progress: (w) => {
      const has = (id) => w.regions[id].controller === 'CEC' && !w.regions[id].collapsed;
      const core = ['REGION_010', 'REGION_011'].filter(has).length;
      const extra = has('REGION_007') || has('REGION_012') ? 1 : 0;
      return (core + extra) / 3;
    },
  },
  FTM: {
    text: 'Hold strongholds (2+ cells) in 6 regions at the end, puppet regimes included.',
    progress: (w) => Math.min(1, Object.values(w.regions).filter((r) => r.cells.FTM >= 2 || r.puppet === 'FTM').length / 6),
  },
  PLF: {
    text: 'The PLF strain reaches 8 trade-route regions, and PLF runs a puppet regime at the end.',
    progress: (w) => 0.5 * Math.min(1, Math.max(w.outbreak.strains.PLF.peakRouteRegions || 0,
      [...ROUTE_REGIONS].filter((id) => REGION[id].members.some((m) => w.outbreak.infection[m].PLF >= 0.5)).length) / 8)
      + 0.5 * (Object.values(w.regions).some((r) => r.puppet === 'PLF') ? 1 : 0),
  },
};

// ------------------------------------------------------------------ personal objectives
const ALLIANCE_DECK = ['hold-region', 'stabilise-region', 'treaty-maker', 'investigator', 'win-country', 'clean-hands', 'cure-lead'];
const NETWORK_DECK = ['spread', 'flashpoint', 'shadow', 'broker', 'collapse'];

function candidateRegions(w, org) {
  const ranked = REGION_IDS.map((id) => [id, w.regions[id].controlShare?.[org] ?? 0]).sort((a, b) => b[1] - a[1]);
  return ranked.slice(0, 5).map(([id]) => id);
}

function makeObjective(kind, match, player) {
  const w = match.world;
  const rng = match.rng;
  switch (kind) {
    case 'hold-region': {
      const region = rng.pick(candidateRegions(w, player.org));
      return { kind, region, text: `Your alliance controls ${regionName(region)} at the end of the match.` };
    }
    case 'stabilise-region': {
      const region = rng.pick(candidateRegions(w, player.org));
      return { kind, region, text: `${regionName(region)} ends the match uncollapsed with stability 60 or more.` };
    }
    case 'treaty-maker':
      return { kind, text: 'Your alliance takes part in at least 2 treaties and never breaches one.' };
    case 'investigator':
      return { kind, text: 'Personally investigate at least 4 different regions.' };
    case 'win-country': {
      const own = new Set(controlledBy(w, player.org).map((r) => r.id));
      const pool = PLAYABLE.filter((c) => w.alignment[c.id]?.alliance !== player.org
        && [...own].some((r) => r === c.region || isAdjacent(r, c.region)) && c.economicWeight >= 3);
      const c = pool.length ? rng.pick(pool) : rng.pick(PLAYABLE);
      return { kind, country: c.id, text: `${c.name} is aligned with your alliance at the end of the match.` };
    }
    case 'clean-hands':
      return { kind, text: 'Your alliance ends with reputation 65 or more and no breaches.' };
    case 'cure-lead':
      return { kind, text: 'Your alliance contributes the most research to at least one cure.' };
    case 'spread':
      return { kind, text: 'Your strain is present in at least 30 countries at the end.' };
    case 'flashpoint': {
      const region = rng.pick(REGION_IDS);
      return { kind, region, text: `Pressure in ${regionName(region)} is 70 or more at the end.` };
    }
    case 'shadow':
      return { kind, text: 'Your network ends with exposure of 30 or less.' };
    case 'broker':
      return { kind, text: 'Hold an active secret treaty with an alliance at the end, or sign two treaties with alliances.' };
    case 'collapse': {
      const region = rng.pick(REGION_IDS);
      return { kind, region, text: `${regionName(region)} collapses at some point during the match.` };
    }
    default:
      throw new Error(kind);
  }
}

/** Deal secret objectives at match start. With 7+ humans one alliance player becomes a double agent. */
export function dealObjectives(match) {
  const rng = match.rng;
  const byOrg = {};
  for (const p of match.players) (byOrg[p.org] ||= []).push(p);
  for (const [org, members] of Object.entries(byOrg)) {
    const deck = rng.shuffle(ALLIANCES.includes(org) ? ALLIANCE_DECK : NETWORK_DECK);
    members.forEach((p, i) => { p.secret = { objective: makeObjective(deck[i % deck.length], match, p), doubleAgent: null }; });
  }
  const humans = match.players.filter((p) => !p.isAI);
  if (humans.length >= 7) {
    const pool = humans.filter((p) => ALLIANCES.includes(p.org) && byOrg[p.org].length >= 2);
    if (pool.length) {
      const agent = rng.pick(pool);
      const network = rng.pick(NETWORKS);
      agent.secret.doubleAgent = { network };
      agent.secret.objective = {
        kind: 'double-agent', network,
        text: `You secretly serve ${network}. Win if ${network} finishes with an organisation score at least equal to your alliance's and you are never exposed.`,
      };
    }
  }
}

export function evaluatePersonal(match, player, orgScores) {
  const w = match.world;
  const o = player.secret?.objective;
  if (!o) return { done: false, text: 'No objective' };
  const hist = match.history;
  const org = player.org;
  let done = false;
  switch (o.kind) {
    case 'hold-region': done = w.regions[o.region].controller === org; break;
    case 'stabilise-region': done = !w.regions[o.region].collapsed && w.regions[o.region].stability >= 60; break;
    case 'treaty-maker':
      done = match.treaties.filter((t) => t.parties.includes(org) && t.startRound != null).length >= 2
        && !hist.breaches.some((b) => b.offender === org)
        && !match.treaties.some((t) => t.status === 'denounced' && t.breachedBy === org);
      break;
    case 'investigator':
      done = new Set(hist.actions.filter((a) => a.playerId === player.id && a.action === 'investigate' && a.ok).map((a) => a.target)).size >= 4;
      break;
    case 'win-country': done = w.alignment[o.country]?.alliance === org; break;
    case 'clean-hands': done = w.orgs[org].reputation >= 65 && w.orgs[org].breaches === 0; break;
    case 'spread': done = countriesInfected(w.outbreak, org) >= 30; break;
    case 'cure-lead':
      done = Object.values(w.outbreak.strains).some((s) => s.cure > 0
        && ALLIANCES.every((a) => a === org || s.cureCredit[a] < s.cureCredit[org]));
      break;
    case 'flashpoint': done = w.regions[o.region].pressure >= 70; break;
    case 'shadow': done = w.orgs[org].exposure <= 30; break;
    case 'broker': {
      const withAlliances = match.treaties.filter((t) => t.parties.includes(org) && t.startRound != null
        && t.parties.some((p) => ALLIANCES.includes(p)));
      done = withAlliances.some((t) => t.status === 'active' && t.visibility === 'secret') || withAlliances.length >= 2;
      break;
    }
    case 'collapse': done = hist.collapses.some((c) => c.region === o.region); break;
    case 'double-agent': done = !player.exposed && orgScores[o.network] >= orgScores[org]; break;
    default: break;
  }
  return { done, text: o.text };
}
