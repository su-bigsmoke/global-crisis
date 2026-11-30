// GLOBAL CRISIS — rules constants shared by server and client.
// All threat mechanics are fictional and abstract ("crisis pressure").

export const VERSION = '0.3.0';

export const ROUNDS = 12;
export const ROUNDS_PER_EPOCH = 3;
export const AP_PER_PLAYER = 2;
export const AP_EMERGENCY = 1;
export const MAX_PLAYERS = 10;
export const MIN_PLAYERS = 6;
export const MAX_PER_ORG = 2;

export const ORDER_SECONDS_DEFAULT = 180;
export const ORDER_SECONDS_MIN = 60;
export const ORDER_SECONDS_MAX = 300;
export const SUMMIT_SECONDS = 90;
export const SUMMIT_ROUNDS = [4, 7, 10];

export const ALLIANCES = ['WATO', 'EAC', 'SCC', 'CEC'];
export const NETWORKS = ['FTM', 'PLF'];
export const ORG_IDS = [...ALLIANCES, ...NETWORKS];

export const EPOCHS = [
  { n: 1, name: 'Deployment and Intelligence', rounds: [1, 3],
    summary: 'No crisis spread. Networks organise for free. Intelligence decays slowly.' },
  { n: 2, name: 'Escalation', rounds: [4, 6],
    summary: 'Pressure above 70 spreads to neighbours. Network cells add pressure every round.' },
  { n: 3, name: 'Global Crisis', rounds: [7, 9],
    summary: 'Pressure above 60 spreads. Cells add double pressure. A global event every round.' },
  { n: 4, name: 'Endgame', rounds: [10, 12],
    summary: 'Faster spread. Final objectives score. Winner determined after round 12.' },
];

export const epochOf = (round) => Math.min(4, Math.max(1, Math.ceil(round / ROUNDS_PER_EPOCH)));

export const COLLAPSE = { stability: 15, pressure: 90, crisisStability: 20 };
export const RECOVERY = { progress: 2, stability: 35, pressure: 60 };
export const MAX_CELLS = 5;

// ------------------------------------------------------------------ outbreak (fictional, abstract)
// Each network runs one invented strain described only by game statistics.
export const TICK_SECONDS = 5;          // the world advances continuously between turns
export const STRAIN_COLORS = { FTM: '#e8545e', PLF: '#b07cf2' };
export const CURE_NEEDED = 100;
export const INFECTED = 0.5;            // a country counts as infected at 0.5%
export const TRAITS = {
  spread: { label: 'Transmission', help: 'Faster growth inside countries and across borders, routes and air travel.' },
  stealth: { label: 'Stealth', help: 'Later detection by the alliances; cure research cannot start before detection.' },
  resilience: { label: 'Resilience', help: 'Slows cure research and blunts assistance and quarantine.' },
  disruption: { label: 'Disruption', help: 'More damage to stability and more crisis pressure; collapses come sooner.' },
};
export const TRAIT_MAX = 4;
export const TRAIT_COST = [4, 7, 11, 16];   // evolution points for levels 1..4

// Global outcome thresholds (see docs/RULES.md).
export const GLOBAL = {
  containment: 46, crisis: 55, collapsedCrisis: 5, collapsedImmediate: 8,
  worldInfectionCrisis: 35, worldInfectionImmediate: 65, worldInfectionContained: 10,
};

// Action catalogue. target: region | country | org | player | none
// side: alliance | network | any. phase decides resolution order.
export const ACTIONS = {
  investigate: { side: 'alliance', ap: 1, funds: 0, target: 'region', phase: 2, label: 'Investigate',
    help: 'Raise intelligence coverage by 25. At 50+ you see network cells in the region.' },
  counterintel: { side: 'alliance', ap: 1, funds: 1, target: 'region', phase: 1, label: 'Counterintelligence',
    help: 'Halve network actions in the region this round and remove one unconcealed cell per network.' },
  stabilise: { side: 'alliance', ap: 1, funds: 2, target: 'region', phase: 3, label: 'Stabilise',
    help: 'Stability +12, public confidence +5.' },
  develop: { side: 'alliance', ap: 1, funds: 3, target: 'region', phase: 3, label: 'Develop infrastructure',
    help: 'Infrastructure +12. Infrastructure slows pressure growth.' },
  outreach: { side: 'alliance', ap: 1, funds: 2, target: 'country', phase: 3, label: 'Diplomatic outreach',
    help: 'Your influence in a country +10 (scaled by reputation); rivals lose 3.' },
  aid: { side: 'alliance', ap: 2, funds: 4, target: 'region', phase: 3, label: 'International assistance',
    help: 'Stability +20, pressure -10, confidence +10, infection -20% in the region, recovery +1 if collapsed. Reputation +3.' },
  research: { side: 'alliance', ap: 1, funds: 2, target: 'strain', phase: 3, label: 'Cure research',
    help: 'Advance the cure for a detected strain (+10, less against resilient strains). Credit counts for your score.' },
  quarantine: { side: 'alliance', ap: 1, funds: 1, target: 'region', phase: 1, label: 'Quarantine region',
    help: 'Cut spread into, out of and inside the region by 70%. Costs half its income and 2 confidence a round until lifted.' },
  lift: { side: 'alliance', ap: 1, funds: 0, target: 'region', phase: 1, label: 'Lift quarantine',
    help: 'Reopen a quarantined region.' },
  recover: { side: 'alliance', ap: 1, funds: 2, target: 'region', phase: 3, label: 'Recovery programme',
    help: 'Recovery +1 in a collapsed region.' },
  accuse: { side: 'alliance', ap: 1, funds: 0, target: 'player', phase: 5, label: 'Internal investigation',
    help: 'Accuse a teammate of being a double agent. Wrong accusations cost reputation.' },
  leak: { side: 'alliance', ap: 1, funds: 0, target: 'none', phase: 2, label: 'Covert disclosure', doubleAgentOnly: true,
    help: 'Double agents only: pass your alliance secrets and 3 funds to your network.' },

  seed: { side: 'network', ap: 1, funds: 3, target: 'country', phase: 4, label: 'Seed outbreak',
    help: 'Start your strain in a country of a region where you hold a cell. Your first seeding is free.' },
  organise: { side: 'network', ap: 1, funds: 1, target: 'region', phase: 4, label: 'Organise cell',
    help: 'Add a cell. Must border a region where you already have cells. Free in epoch I.' },
  agitate: { side: 'network', ap: 1, funds: 1, target: 'region', phase: 4, label: 'Agitate',
    help: 'Needs a cell. Pressure +8 (+2 per cell), stability -4 (-1 per cell), confidence -5.' },
  conceal: { side: 'network', ap: 1, funds: 0, target: 'region', phase: 1, label: 'Conceal',
    help: 'Hide your cells here this round; exposure -5.' },
  subvert: { side: 'network', ap: 2, funds: 3, target: 'country', phase: 4, label: 'Subvert institutions',
    help: 'Needs 2 cells in the region. The leading alliance loses 12 influence in the country.' },
  infiltrate: { side: 'network', ap: 1, funds: 1, target: 'org', phase: 2, label: 'Infiltrate',
    help: 'Learn the secret treaties of one alliance.' },
  recruit: { side: 'network', ap: 1, funds: 0, target: 'none', phase: 4, label: 'Raise resources',
    help: 'Funds +3.' },
};

export const TREATY_KINDS = {
  'non-aggression': { label: 'Non-aggression pact',
    help: 'Parties may not act against each other. Breach: reputation -15 and 3 funds to the victim.' },
  'intel-sharing': { label: 'Intelligence sharing', help: 'Each party sees the other\'s intelligence coverage.' },
  'resource-exchange': { label: 'Resource exchange', help: 'Funds transfer every round as agreed.' },
  'joint-operation': { label: 'Joint operation', help: 'Actions by both parties in the same region this round are 50% stronger.' },
  'accord': { label: 'Strategic accord', help: 'Outreach no longer erodes the partner. +3 final score each if active at the end.' },
};

export const TREATY_MAX_DURATION = 6;
