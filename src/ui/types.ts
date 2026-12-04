export type OrgId = 'WATO' | 'EAC' | 'SCC' | 'CEC' | 'FTM' | 'PLF';
export type Phase = 'lobby' | 'live' | 'ceasefire' | 'finished';

export interface PlayerPublic {
  id: string; name: string; org: OrgId | null; role: string | null; isAI: boolean;
  connected: boolean; ready: boolean; exposed: boolean; isHost: boolean; preferred: OrgId | null; persona?: string | null;
}

export interface Objective { kind: string; text: string; region?: string; country?: string; network?: OrgId }

export interface You {
  id: string; name: string; org: OrgId | null; preferred: OrgId | null; role: string | null; ap: number; apUsed: number;
  ready: boolean; exposed: boolean; objective: Objective | null; doubleAgent: { network: OrgId } | null;
  cp: number; cpMax: number; cpSeconds: number; cpRate: number; running: number;
}

export interface RegionView {
  id: string; stability: number; infra: number; pressure: number; confidence: number;
  collapsed: boolean; recovery: number; controller: OrgId | null; contested: boolean;
  controlShare: Record<string, number>; value: number; intel: number; puppet?: OrgId | null;
  cells: Partial<Record<OrgId, number>> | null;
}

export interface OrgView {
  id: OrgId; reputation: number; research?: number; emergency: boolean; breaches: number; controlled: number;
  funds: number | null; exposure: number | null; objective: { text: string; progress: number }; members: string[];
}

export interface Relation { a: OrgId; b: OrgId; kind: string; treaty?: string; round?: number }

export interface Treaty {
  id: string; kind: string; parties: [OrgId, OrgId]; proposer: OrgId; proposerName: string; terms: string;
  duration: number; visibility: 'public' | 'secret'; transfer: Record<string, number>;
  status: 'proposed' | 'active' | 'expired' | 'breached' | 'rejected' | 'denounced';
  proposedRound: number; startRound: number | null; endRound: number | null; summit: boolean; leaked: boolean;
  breachedBy: OrgId | null; known?: boolean;
}

export interface Order {
  id: string; playerId: string; org: OrgId; action: string; target: string | null; region?: string | null;
  startAt: number; endAt: number; done: boolean; cancelled?: boolean; ap: number; funds: number;
}
export interface Team {
  id: string; org: OrgId; kind: string; label: string; icon: string; region: string; dest: string | null;
  path: string[] | null; departAt: number | null; arriveAt: number | null; mine: boolean;
}
export interface Flashpoint {
  id: string; kind: string; region: string; country: string; title: string; text: string; team: string; action: string;
  createdAt: number; expiresAt: number; status: 'open' | 'resolved' | 'expired'; resolvedBy: OrgId | null; resolvedAt?: number;
}
export type SuggestionStance = 'aggressive' | 'neutral' | 'defensive';
export interface Suggestion { action: string; target: string | null; why: string; label: string; ap: number; team?: string; eta?: number }
export interface GameEvent {
  round: number; text: string; to: OrgId[] | null; kind: string; at: number;
  headline?: string; region?: string | null; country?: string | null; breaking?: boolean;
}
export interface WorldEvent {
  id: string; def: string; art: string; decider: 'none' | 'controller' | 'leader' | 'vote'; org: OrgId | null;
  region: string | null; country: string | null; title: string; headline: string; text: string;
  options: { id: string; label: string; hint?: string }[]; createdAt: number; endsAt: number;
  status: 'open' | 'resolved'; choice: string | null; outcome: string | null; resolvedAt: number | null;
  canDecide: boolean; myVote: string | null; tally: Record<string, number> | null; voters: number | null;
}
export interface Message { id: string; channel: string; from: string; name: string; org: OrgId | null; text: string; round: number; at: number }

export interface Outcome {
  global: { side: 'coalition' | 'crisis' | 'stalemate' | null; reason: string; index: number; avgPressure: number; collapsed: number };
  scores: Record<OrgId, { total: number; parts: Record<string, number> }>;
  ranking: OrgId[]; winner: OrgId; coWinner: OrgId | null; reason: string; endedRound: number;
  individuals: { playerId: string; name: string; org: OrgId; doubleAgent: OrgId | null; exposed: boolean; objective: string; completed: boolean }[];
}

export interface View {
  code: string; phase: Phase; round: number; epoch: number; epochName?: string; deadline: number | null;
  paused: boolean; serverNow: number;
  settings: { orderSeconds: number; aiFill: boolean; hasPassword: boolean; speed?: 'normal' | 'fast';
    mode?: 'full' | 'skirmish'; difficulty?: 'easy' | 'normal' | 'hard'; cycles?: number; ceasefires?: number[] };
  clock?: { cycleEndsAt: number | null; ceasefireEndsAt: number | null; cycleSeconds: number | null; pausedBy: string | null; pausedAt: number | null; frozenAt: number | null };
  hostId: string; players: PlayerPublic[]; you: You; messages: Message[];
  world?: {
    regions: Record<string, RegionView>;
    influence: Record<string, Record<string, number>>;
    alignment: Record<string, { alliance: OrgId | null; contested: boolean; between?: OrgId[] }>;
    orgs: Record<OrgId, OrgView>;
    crisis: { index: number; avgPressure: number; collapsed: number; infection: number };
    crisisHistory: { round: number; index: number; collapsed: number }[];
    relations: Relation[];
    outbreak: OutbreakView;
  };
  orders?: Order[];
  ops?: Order[];
  teams?: Team[];
  flashpoints?: Flashpoint[];
  worldEvents?: WorldEvent[];
  treaties?: Treaty[];
  events?: GameEvent[];
  reports?: { round: number; text: string }[];
  outcome?: Outcome | null;
  strainChoice?: Partial<Record<OrgId, string>>;
  standing?: {
    score: number; parts: Record<string, number>; rank: number; of: number;
    lastCycle?: { round: number; delta: number; parts: Record<string, number> };
    race?: { org: OrgId; score: number; approx: boolean; me: boolean }[];
  } | null;
  missions?: Mission[];
  missionLog?: { org: OrgId; round: number; text: string; points: number; at: number }[];
  suggestions?: Suggestion[];
  suggestionsByStance?: Record<SuggestionStance, Suggestion[]>;
}

export interface WorldGeo {
  width: number; height: number; sphere: string; graticule: string;
  countries: Record<string, string>; regionOutlines: Record<string, string>;
}

export type Selection = { type: 'region'; id: string } | { type: 'country'; id: string } | null;
export type Layer = 'outbreak' | 'personal' | 'political' | 'regions' | 'diplomacy' | 'trade' | 'threat' | 'intel' | 'infra';

export interface StrainView {
  network: OrgId; hidden?: boolean; name?: string; kind?: string; parodyOf?: string; era?: string; blurb?: string; quirk?: string;
  traits?: Record<string, number>; seeded: boolean;
  ep?: number | null; origin?: string | null; detectedRound?: number | null; detectedBy?: OrgId | null;
  cure?: number; cureCredit?: Record<string, number>; cured?: boolean; eradicated?: boolean; countries?: number; share?: number;
  variants?: number; rollout?: Record<string, number> | null; curedRound?: number | null;
}
export interface OutbreakView {
  strains: Record<string, StrainView>;
  /** country id -> values per network in `columns` order; null where the strain is hidden from you */
  infection: Record<string, (number | null)[]>;
  quarantine: Record<string, OrgId | null>;
  progress: number; tickSeconds: number; columns: OrgId[];
  feed: { strain: OrgId; country: string; round: number; at: number }[];
  flights: { strain: OrgId; from: string; to: string; at: number }[];
}

export interface Mission {
  id: string; type: string; target: string | null; text: string; points: number;
  status: 'open' | 'done' | 'failed'; met: boolean; region: string | null;
}
