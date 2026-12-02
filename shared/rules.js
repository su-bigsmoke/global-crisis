// GLOBAL CRISIS — rules constants shared by server and client.
// All threat mechanics are fictional and abstract ("crisis pressure").

export const VERSION = '0.5.0';

// ------------------------------------------------------------------ real time
// Play is continuous. A "cycle" (formerly a round) passes automatically on a clock; it pays income,
// resolves collapses and treaties and moves the epochs on. Actions start the moment they are clicked,
// cost command points that refill over time, and take effect after a few seconds.
export const CYCLE_SECONDS = { normal: 150, fast: 90 };
export const CP_MAX = 6;
export const CP_START = 2;
export const CP_REGEN_SECONDS = 45;           // at normal speed; scaled with the cycle length
export const MAX_CONCURRENT_OPS = 3;           // per player
export const CEASEFIRE_SECONDS = 60;           // diplomacy-only windows; operations and the world pause
export const CEASEFIRE_CYCLES = [4, 7, 10];
export const HOP_SECONDS = 18;                 // field-team travel time per region border crossed
export const FLASHPOINT_EVERY = [55, 85];      // seconds between flashpoints (normal speed)
export const FLASHPOINT_SECONDS = 60;          // time to respond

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
/** Cure rollout: coverage per region (0-100) once a cure exists. */
export const ROLLOUT = { passive: 14, infraPerTen: 1, aid: 35, medical: 20, disinfo: 25, agentDrag: 0.5 };
export const VARIANTS_MAX = 1;
export const PUPPET = { cells: 2, stability: 50, freeAt: 70, income: 2, points: 3, maxPoints: 9 };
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
  investigate: { side: 'alliance', ap: 1, funds: 0, target: 'region', phase: 2, secs: 25, label: 'Investigate',
    help: 'Raise intelligence coverage by 25. At 50+ you see network cells in the region.' },
  counterintel: { side: 'alliance', ap: 2, funds: 1, target: 'region', phase: 1, secs: 15, label: 'Counterintelligence',
    help: 'Halve network actions in the region this round and remove one unconcealed cell per network.' },
  stabilise: { side: 'alliance', ap: 1, funds: 2, target: 'region', phase: 3, secs: 20, label: 'Stabilise',
    help: 'Stability +12, public confidence +5.' },
  develop: { side: 'alliance', ap: 1, funds: 3, target: 'region', phase: 3, secs: 40, label: 'Develop infrastructure',
    help: 'Infrastructure +12. Infrastructure slows pressure growth.' },
  outreach: { side: 'alliance', ap: 1, funds: 2, target: 'country', phase: 3, secs: 20, label: 'Diplomatic outreach',
    help: 'Your influence in a country +10 (scaled by reputation); rivals lose 3.' },
  aid: { side: 'alliance', ap: 2, funds: 4, target: 'region', phase: 3, secs: 30, label: 'International assistance',
    help: 'Stability +20, pressure -10, confidence +10, infection -20% in the region, recovery +1 if collapsed. Reputation +3.' },
  research: { side: 'alliance', ap: 1, funds: 2, target: 'strain', phase: 3, secs: 30, label: 'Cure research',
    help: 'Advance the cure for a detected strain (+10, less against resilient strains). Credit counts for your score.' },
  quarantine: { side: 'alliance', ap: 1, funds: 1, target: 'region', phase: 1, secs: 10, label: 'Quarantine region',
    help: 'Cut spread into, out of and inside the region by 70%. Costs half its income and 2 confidence a round until lifted.' },
  lift: { side: 'alliance', ap: 1, funds: 0, target: 'region', phase: 1, secs: 10, label: 'Lift quarantine',
    help: 'Reopen a quarantined region.' },
  recover: { side: 'alliance', ap: 1, funds: 2, target: 'region', phase: 3, secs: 30, label: 'Recovery programme',
    help: 'Recovery +1 in a collapsed region.' },
  accuse: { side: 'alliance', ap: 1, funds: 0, target: 'player', phase: 5, secs: 20, label: 'Internal investigation',
    help: 'Accuse a teammate of being a double agent. Wrong accusations cost reputation.' },
  leak: { side: 'alliance', ap: 1, funds: 0, target: 'none', phase: 2, secs: 10, label: 'Covert disclosure', doubleAgentOnly: true,
    help: 'Double agents only: pass your alliance secrets and 3 funds to your network.' },

  seed: { side: 'network', ap: 1, funds: 3, target: 'country', phase: 4, secs: 20, label: 'Seed outbreak',
    help: 'Start your strain in a country of a region where you hold a cell. Your first seeding is free.' },
  organise: { side: 'network', ap: 1, funds: 1, target: 'region', phase: 4, secs: 40, label: 'Organise cell',
    help: 'Add a cell. Must border a region where you already have cells. Free in epoch I.' },
  agitate: { side: 'network', ap: 1, funds: 1, target: 'region', phase: 4, secs: 15, label: 'Agitate',
    help: 'Needs a cell. Pressure +8 (+2 per cell), stability -4 (-1 per cell), confidence -5, exposure +2.' },
  conceal: { side: 'network', ap: 1, funds: 0, target: 'region', phase: 1, secs: 5, label: 'Conceal',
    help: 'Hide your cells here this round; exposure -5.' },
  subvert: { side: 'network', ap: 2, funds: 3, target: 'country', phase: 4, secs: 45, label: 'Subvert institutions',
    help: 'Needs 2 cells in the region. The leading alliance loses 12 influence in the country.' },
  infiltrate: { side: 'network', ap: 1, funds: 1, target: 'org', phase: 2, secs: 30, label: 'Infiltrate',
    help: 'Learn the secret treaties of one alliance.' },
  recruit: { side: 'network', ap: 1, funds: 0, target: 'none', phase: 4, secs: 20, label: 'Raise resources',
    help: 'Funds +3.' },
  disinfo: { side: 'network', ap: 1, funds: 2, target: 'region', phase: 4, secs: 20, label: 'Disinformation campaign',
    help: 'Needs a cell. Cure rollout in the region −25 for every cured strain (yours or the rival\'s), confidence −8, exposure +2.' },
  variant: { side: 'network', ap: 2, funds: 8, target: 'none', phase: 4, secs: 45, label: 'Engineer a variant',
    help: 'Only once your strain has been cured for a cycle, once per match. It returns as a variant: cure back to 80%, rollout coverage cut by 40%, +1 random trait. If wiped out, it re-emerges where your agent or strongest cell stands.' },
  puppet: { side: 'network', ap: 2, funds: 6, target: 'region', phase: 4, secs: 45, label: 'Install puppet government',
    help: 'Needs 2 cells and stability under 50 (or a collapse). No alliance can control the region, you earn +2 funds a cycle and shadow-government points. Alliances free it with counterintelligence or by raising stability to 70.' },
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

// ------------------------------------------------------------------ field teams
// Alliance teams are official and visible to everyone. Network agents are hidden unless spotted
// (50+ intelligence coverage or one of your own teams in the same region).
export const TEAMS = {
  alliance: [
    { kind: 'intel', label: 'Intelligence team', icon: 'I', help: 'Builds intelligence coverage where it stands, spots agents and detects hidden strains on arrival.' },
    { kind: 'medical', label: 'Medical team', icon: 'M', help: 'Slows infection growth and treats cases in its region.' },
    { kind: 'stabilisation', label: 'Stabilisation team', icon: 'S', help: 'Raises stability and lowers crisis pressure in its region.' },
    { kind: 'response', label: 'Rapid response team', icon: 'R', speed: 0.5, help: 'Moves twice as fast and answers any flashpoint, but has no lasting effect where it stands.' },
  ],
  network: [
    { kind: 'agent', label: 'Field agent', icon: 'A', help: 'Lets you organise cells anywhere it stands and protects local cells from counterintelligence.' },
    { kind: 'agent', label: 'Field agent', icon: 'A', help: 'Lets you organise cells anywhere it stands and protects local cells from counterintelligence.' },
    { kind: 'agent', label: 'Field agent', icon: 'A', help: 'Lets you organise cells anywhere it stands and protects local cells from counterintelligence.' },
  ],
};
/** Hop-time multiplier for a team kind (rapid response teams move twice as fast). */
export const teamSpeed = (kind) => (kind === 'response' ? 0.5 : 1);
export const answersFlashpoint = (kind, fp) => kind === fp.team || kind === 'response';

// ------------------------------------------------------------------ flashpoints
export const FLASHPOINTS = [
  { kind: 'riots', team: 'stabilisation', action: 'stabilise', title: 'Unrest in {place}', text: 'Crowds fill the streets of {place}. Send a stabilisation team or stabilise the region.' },
  { kind: 'cluster', team: 'medical', action: 'aid', title: 'Case cluster in {place}', text: 'Hospitals in {place} report a sudden surge. Send a medical team or deliver assistance.' },
  { kind: 'leak', team: 'intel', action: 'investigate', title: 'Intelligence leak in {place}', text: 'Documents surface in {place}. Send an intelligence team or investigate the region.' },
  { kind: 'strike', team: 'stabilisation', action: 'develop', title: 'Port strike in {place}', text: 'Shipping halts around {place}. Send a stabilisation team or invest in infrastructure.' },
];
