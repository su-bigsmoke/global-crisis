// Onboarding: a role briefing at the start, a guided checklist for the first rounds, and an advisor
// that points out what matters right now. Everything is derived from the player's own view.
import { useEffect, useMemo, useState } from 'react';
import type { Layer, OrgId, SuggestionStance, View } from './types';
import type { Act } from './App';
import { named } from './Factions';
import { COUNTRY, ORG, REGION, STRAINS, orgColor, regionInfection } from './data';
import { Icon } from './Icons';
import { TRAIT_COST } from '../../shared/rules.js';
import type { Tab } from './Game';

export interface GuideControls {
  selection: import('./types').Selection;
  setTab: (t: Tab) => void;
  setLayer: (l: Layer) => void;
  focusRegion: (id: string) => void;
  selectCountry: (id: string) => void;
}

interface Step {
  id: string;
  title: string;
  text: string;
  done: boolean;
  show?: () => void;
  showLabel?: string;
}

const key = (v: View) => `gc.guide.${v.code}.${v.you.id}`;
function load(v: View) {
  try { return JSON.parse(localStorage.getItem(key(v)) || '{}'); } catch { return {}; }
}
function save(v: View, data: Record<string, unknown>) {
  try { localStorage.setItem(key(v), JSON.stringify(data)); } catch { /* storage unavailable */ }
}

/** Briefly highlight a UI element marked with data-guide="name". */
export function glow(name: string) {
  const el = document.querySelector(`[data-guide="${name}"]`);
  if (!el) return;
  el.classList.remove('guide-glow');
  void (el as HTMLElement).offsetWidth;
  el.classList.add('guide-glow');
  setTimeout(() => el.classList.remove('guide-glow'), 3200);
}

export function useGuide(view: View) {
  const [state, setState] = useState<Record<string, unknown>>(() => load(view));
  const update = (patch: Record<string, unknown>) => setState((s) => { const n = { ...s, ...patch }; save(view, n); return n; });
  return { state, update };
}

// ------------------------------------------------------------------ briefing
export function Briefing({ view, onTour, onSkip }: { view: View; onTour: () => void; onSkip: () => void }) {
  const org = ORG[view.you.org!];
  const w = view.world!;
  const isNet = org.kind === 'network';
  const strain = isNet ? w.outbreak.strains[view.you.org!] : null;
  const meta = strain?.kind ? STRAINS.find((s) => s.id === strain.kind) : null;
  return (
    <div className="outcome-backdrop" role="dialog" aria-modal="true" aria-labelledby="brief-title">
      <div className="panel briefing" style={{ borderTopColor: org.color }}>
        <div className="eyebrow">Classified briefing · {view.you.role}</div>
        <h2 id="brief-title" style={{ color: org.color }}>You are {org.short}</h2>
        <p className="muted">{org.name} — {org.doctrine}</p>

        <div className="brief-grid">
          <div>
            <b>Your organisation wants to</b>
            <p>{w.orgs[view.you.org!].objective.text}</p>
          </div>
          <div>
            <b>Your secret objective</b>
            <p>{view.you.objective?.text}</p>
          </div>
          {meta && (
            <div className="span2">
              <b>Your strain: {meta.name}</b>
              <p>After {meta.parodyOf}, {meta.era}. {meta.blurb} <i>{meta.quirk}</i></p>
            </div>
          )}
          {view.you.doubleAgent && (
            <div className="span2 agent">
              <b><Icon name="lock" /> You are a double agent for {view.you.doubleAgent.network}</b>
              <p>Act like a loyal member of {org.short}. You win if {view.you.doubleAgent.network} finishes level with or ahead of your alliance and nobody exposes you. Covert disclosure (Operations tab) feeds them secrets.</p>
            </div>
          )}
        </div>

        <b className="brief-sub">How it plays — everything runs in real time</b>
        <ol className="brief-steps">
          <li><b>Command points refill.</b> You get one every {Math.round(view.you.cpSeconds)} seconds (up to {view.you.cpMax}). Spend them on operations: click a region or country on the map.</li>
          <li><b>Operations take time.</b> Each one runs for 10–45 seconds and lands when its bar fills, visible on the map. Three at a time; cancel in the first 5 seconds for a refund.</li>
          <li><b>Move your field teams.</b> {isNet
            ? 'Your three agents travel border to border. Wherever they stand you can organise cells, and they shield local cells from counterintelligence.'
            : 'Intelligence, medical, stabilisation and rapid response teams travel border to border and work wherever they stand. Operations next to your own team run 40% faster.'}</li>
          <li><b>Answer flashpoints.</b> Crises pop up on the map with a countdown. {isNet ? 'Unanswered ones pay any agent nearby.' : 'The first alliance to send the right team, or run the matching operation there, wins influence and reputation.'}</li>
          <li><b>Talk.</b> Diplomacy never stops. Ceasefires before cycles {(view.settings.ceasefires ?? [4, 7, 10]).join(', ').replace(/, (\d+)$/, ' and $1')} freeze operations for 60 seconds of pure negotiation.</li>
        </ol>
        <b className="brief-sub">How you win</b>
        <p className="small brief-win">{isNet
          ? 'Points come from how far your strain reached, your cell network, turmoil, puppet regimes and your missions. A cure is not the end: fight the rollout with disinformation, engineer a variant, or take over unstable regions as puppet states.'
          : 'Points come mainly from the regions you control (their value shows as stars on the map), plus stability, aligned countries, cure credit and your missions. The race panel on the left shows who is ahead.'}</p>
        <p className="small muted">{view.settings.cycles ?? 12} cycles of {Math.round((view.clock?.cycleSeconds ?? 150) / 60 * 10) / 10} minutes. {isNet ? 'Your strain spreads every few seconds; spend evolution points whenever you have them.' : 'The outbreak spreads every few seconds; hidden strains only appear once detected.'}</p>
        <div className="brief-actions">
          <button className="primary" onClick={onTour}>Guide me through the first cycles <Icon name="chevron" /></button>
          <button className="ghost" onClick={onSkip}>I know how to play</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ checklist steps
function allianceSteps(view: View, c: GuideControls, seen: Record<string, unknown>): Step[] {
  const w = view.world!;
  const me = view.you.org as OrgId;
  const own = Object.values(w.regions).filter((r) => r.controller === me);
  const risky = (own.length ? own : Object.values(w.regions)).slice().sort((a, b) => (b.pressure - b.stability / 2) - (a.pressure - a.stability / 2))[0];
  const hot = Object.values(w.regions).filter((r) => r.intel < 50).sort((a, b) => b.pressure - a.pressure)[0];
  const orders = view.orders ?? [];
  const mine = [...orders.filter((o) => o.playerId === view.you.id), ...(view.ops ?? []).filter((o) => o.playerId === view.you.id)];
  const detected = w.outbreak.columns.find((n) => !w.outbreak.strains[n].hidden && !w.outbreak.strains[n].cured);
  const steps: Step[] = [
    { id: 'regions', title: 'Find your territory',
      done: !!seen.regions || (c.selection?.type === 'region' && w.regions[c.selection.id]?.controller === me)
        || (c.selection?.type === 'country' && w.regions[COUNTRY[c.selection.id]?.region ?? '']?.controller === me),
      text: `You start controlling ${own.length} region${own.length === 1 ? '' : 's'}. Select one to see its stability, pressure and the actions you can take there.`,
      show: () => { c.setLayer('regions'); if (own[0]) c.focusRegion(own[0].id); }, showLabel: 'Show my regions' },
    { id: 'stabilise', title: 'Shore up a weak spot', done: mine.some((o) => ['stabilise', 'aid', 'develop'].includes(o.action)) || !!seen.stabilise,
      text: `${risky ? REGION[risky.id].name : 'A region'} looks the most fragile. Start a Stabilise operation there (1 command point): it runs for a few seconds and lands on the map.`,
      show: () => { if (risky) c.focusRegion(risky.id); setTimeout(() => glow('actions'), 300); }, showLabel: 'Take me there' },
    { id: 'investigate', title: 'Hunt for hidden strains', done: mine.some((o) => o.action === 'investigate') || !!seen.investigate,
      text: 'Strains are invisible until detected. Investigate a tense region: at 50% coverage you see network cells and any outbreak there.',
      show: () => { if (hot) c.focusRegion(hot.id); setTimeout(() => glow('actions'), 300); }, showLabel: 'Suggest a region' },
    { id: 'talk', title: 'Open a channel', done: view.messages.some((m) => m.from === view.you.id) || (view.treaties ?? []).some((t) => t.proposer === me),
      text: 'Alliances rarely win alone. Message another organisation or propose a pact: intelligence sharing and joint operations pay off fast.',
      show: () => { c.setTab('diplomacy'); setTimeout(() => glow('tab-diplomacy'), 100); }, showLabel: 'Open Diplomacy' },
    { id: 'locate', title: 'Locate a field team', done: !!seen.locate,
      text: 'Click any team in the strip on the map (or in Operations) to pan straight to its region.',
      show: () => glow('team-strip'), showLabel: 'Show team strip' },
    { id: 'team', title: 'Deploy a field team', done: (view.teams ?? []).some((t) => t.mine && !!t.dest) || !!seen.team,
      text: `Your teams work wherever they stand. Send your stabilisation team to ${risky ? REGION[risky.id].name : 'a fragile region'}: press the send icon in the team strip (or Move in Operations), then click the region — or press Send in Field teams.`,
      show: () => { if (risky) c.focusRegion(risky.id); setTimeout(() => { glow('teams'); glow('team-strip'); }, 300); }, showLabel: 'Show me' },
  ];
  const fp = (view.flashpoints ?? []).find((f) => f.status === 'open');
  if (fp || seen.flash) {
    steps.push({ id: 'flash', title: 'Answer a flashpoint', done: (view.flashpoints ?? []).some((f) => f.resolvedBy === me) || !!seen.flash,
      text: fp ? `${fp.title}: send your ${fp.team} team there or run ${fp.action} in the region before the timer runs out.` : 'Flashpoints pop up on the map with a countdown. Be first to answer.',
      show: () => { if (fp) c.focusRegion(fp.region); setTimeout(() => glow('teams'), 300); }, showLabel: 'Go there' });
  }
  if (detected) {
    const s = w.outbreak.strains[detected];
    steps.push({ id: 'cure', title: `Cure ${s.name}`, done: mine.some((o) => o.action === 'research') || !!seen.cure,
      text: `${s.name} has been detected. Every alliance can run Cure research; the biggest contributor earns the most credit.`,
      show: () => { c.setTab('outbreak'); }, showLabel: 'Open Outbreak' });
  }
  return steps;
}

function networkSteps(view: View, c: GuideControls, seen: Record<string, unknown>): Step[] {
  const w = view.world!;
  const me = view.you.org as OrgId;
  const strain = w.outbreak.strains[me];
  const cells = Object.values(w.regions).filter((r) => (r.cells?.[me] ?? 0) > 0);
  const home = cells.slice().sort((a, b) => (b.cells![me]! - a.cells![me]!))[0];
  const target = home ? REGION[home.id].members.slice().sort((a, b) => COUNTRY[b].population - COUNTRY[a].population)[0] : null;
  const frontier = home ? REGION[home.id].adjacent.find((id) => !(w.regions[id].cells?.[me])) : null;
  const orders = view.orders ?? [];
  const mine = [...orders.filter((o) => o.playerId === view.you.id), ...(view.ops ?? []).filter((o) => o.playerId === view.you.id)];
  const meta = STRAINS.find((s) => s.id === strain.kind) as { perk?: { traits?: Record<string, number> } } | undefined;
  const base = Object.values(meta?.perk?.traits ?? {}).reduce((s, v) => s + v, 0);
  const evolved = Object.values(strain.traits ?? {}).reduce((s, v) => s + v, 0) > base;
  return [
    { id: 'seed', title: `Release ${strain.name ?? 'your strain'}`, done: strain.seeded || mine.some((o) => o.action === 'seed'),
      text: `Pick a populous country in a region where you hold a cell and start Seed outbreak — free the first time.${target ? ` ${COUNTRY[target].name} is a strong start.` : ''}`,
      show: () => { if (target) c.selectCountry(target); setTimeout(() => glow('actions'), 300); }, showLabel: target ? `Select ${COUNTRY[target].name}` : undefined },
    { id: 'evolve', title: 'Evolve your strain', done: evolved,
      text: `Evolution points arrive constantly and can be spent at any moment. The first level of any trait costs ${(TRAIT_COST as number[])[0]} EP. Stealth delays detection; Transmission speeds everything up.`,
      show: () => { c.setTab('outbreak'); }, showLabel: 'Open Outbreak' },
    { id: 'expand', title: 'Grow your cell network', done: mine.some((o) => o.action === 'organise') || !!seen.expand,
      text: `Cells let you seed, agitate and score. Organise a cell next door${frontier ? ` — ${REGION[frontier].name} borders your base` : ''}. Organising is free in epoch I.`,
      show: () => { if (frontier) c.focusRegion(frontier); setTimeout(() => glow('actions'), 300); }, showLabel: frontier ? 'Show frontier' : undefined },
    { id: 'deal', title: 'Make a quiet deal', done: (view.treaties ?? []).some((t) => t.proposer === me) || view.messages.some((m) => m.from === view.you.id),
      text: 'Alliances can secretly agree to look away. A secret non-aggression pact with an alliance keeps its investigators off your cells.',
      show: () => { c.setTab('diplomacy'); setTimeout(() => glow('tab-diplomacy'), 100); }, showLabel: 'Open Diplomacy' },
    { id: 'locate', title: 'Locate a field agent', done: !!seen.locate,
      text: 'Click any agent in the strip on the map (or in Operations) to pan straight to its region.',
      show: () => glow('team-strip'), showLabel: 'Show agent strip' },
    { id: 'team', title: 'Move a field agent', done: (view.teams ?? []).some((t) => t.mine && !!t.dest) || !!seen.team,
      text: `Agents let you organise cells wherever they stand and hide local cells from counterintelligence. Press the send icon on an agent in the strip (or Move in Operations) and click${frontier ? ` ${REGION[frontier].name}` : ' a new region'}, then organise a cell there.`,
      show: () => { if (frontier) c.focusRegion(frontier); setTimeout(() => { glow('teams'); glow('team-strip'); }, 300); }, showLabel: 'Show me' },
  ];
}

// ------------------------------------------------------------------ advisor
interface Tip { id: string; text: string; tone: 'info' | 'warn' | 'good'; action?: () => void; actionLabel?: string }

function advisorTips(view: View, c: GuideControls, secondsLeft: number | null): Tip[] {
  const w = view.world!;
  const me = view.you.org as OrgId;
  const isNet = ORG[me]?.kind === 'network';
  const tips: Tip[] = [];
  const ownStrain = isNet ? w.outbreak.strains[me] : null;
  if (ownStrain?.cured && !ownStrain.eradicated) {
    tips.push({ id: `cured-${view.round}`, tone: 'warn', text: `${ownStrain.name} was cured, but you are not out: fight the rollout with disinformation, engineer a variant, or install puppet governments.`, action: () => c.setTab('outbreak'), actionLabel: 'Options' });
  }
  const unstable = isNet ? Object.values(w.regions).find((r) => !r.puppet && (r.cells?.[me] ?? 0) >= 2 && (r.stability < 50 || r.collapsed)) : null;
  if (unstable) tips.push({ id: `puppet-${unstable.id}-${view.round}`, tone: 'info', text: `${REGION[unstable.id].name} is unstable and you hold 2+ cells: you can install a puppet government there.`, action: () => c.focusRegion(unstable.id), actionLabel: 'Go' });
  const idle = view.phase === 'live' && !view.paused && view.you.cp >= view.you.cpMax - 0.05 && !view.you.running;
  if (idle) {
    tips.push({ id: `cp-${view.round}-${Math.floor((secondsLeft ?? 0) / 40)}`, tone: 'warn', text: `Command points are full and nothing is running: points you do not spend are wasted.`, action: () => glow('recs'), actionLabel: 'Ideas' });
  }
  for (const fp of (view.flashpoints ?? []).filter((f) => f.status === 'open').slice(0, 1)) {
    if (isNet) continue;
    tips.push({ id: `fp-${fp.id}`, tone: 'warn', text: `${fp.title}. First alliance to send a ${fp.team} team or run ${fp.action} there wins influence.`, action: () => c.focusRegion(fp.region), actionLabel: 'Go' });
  }
  const incoming = (view.treaties ?? []).filter((t) => t.status === 'proposed' && t.parties[1] === me);
  if (incoming.length) tips.push({ id: `prop-${incoming[0].id}`, tone: 'info', text: `${incoming[0].parties[0]} sent you a proposal. Accept or reject it in Diplomacy.`, action: () => c.setTab('diplomacy'), actionLabel: 'Review' });
  if (view.phase === 'ceasefire') tips.push({ id: `cease-${view.round}`, tone: 'info', text: 'Ceasefire: operations are frozen for 60 seconds. Treaties signed now give both sides +2 reputation.', action: () => c.setTab('diplomacy'), actionLabel: 'Negotiate' });
  for (const n of w.outbreak.columns) {
    const s = w.outbreak.strains[n];
    if (s.hidden) continue;
    if (!isNet && s.detectedRound === view.round - 1 && !s.cured) {
      tips.push({ id: `det-${n}`, tone: 'warn', text: `${s.name} has just been detected in ${s.countries} countries. Start cure research before it spreads further.`, action: () => c.setTab('outbreak'), actionLabel: 'Research' });
    }
    if (isNet && n === me && s.detectedRound === view.round - 1) {
      tips.push({ id: `found-${n}`, tone: 'warn', text: 'The alliances have detected your strain. Resilience slows their cure; spreading wide fast is now your best defence.', action: () => c.setTab('outbreak'), actionLabel: 'Evolve' });
    }
    if (isNet && n === me && (s.ep ?? 0) >= (TRAIT_COST as number[])[0] && view.round <= 6) {
      tips.push({ id: `ep-${view.round}`, tone: 'good', text: `You have ${s.ep} evolution points to spend.`, action: () => c.setTab('outbreak'), actionLabel: 'Evolve' });
    }
  }
  const ownCollapsed = Object.values(w.regions).find((r) => r.collapsed && r.controller === me);
  if (ownCollapsed) tips.push({ id: `col-${ownCollapsed.id}`, tone: 'warn', text: `${REGION[ownCollapsed.id].name} has collapsed. International assistance and recovery programmes bring it back.`, action: () => c.focusRegion(ownCollapsed.id), actionLabel: 'Go there' });
  if (!isNet) {
    const sick = Object.values(w.regions).find((r) => r.controller === me && !w.outbreak.quarantine[r.id]
      && w.outbreak.columns.some((n, i) => !w.outbreak.strains[n].hidden && regionInfection(w.outbreak, r.id, i) >= 10));
    if (sick) tips.push({ id: `q-${sick.id}-${view.round}`, tone: 'info', text: `Infection in ${REGION[sick.id].name} passed 10%. A quarantine cuts spread by 70% at the cost of income.`, action: () => c.focusRegion(sick.id), actionLabel: 'Show' });
  }
  return tips;
}

// ------------------------------------------------------------------ panel
export function GuidePanel({ view, controls, secondsLeft, guide, act }: {
  view: View; controls: GuideControls; secondsLeft: number | null;
  guide: ReturnType<typeof useGuide>; act: Act;
}) {
  const { state, update } = guide;
  const [collapsed, setCollapsed] = useState(false);
  const isNet = ORG[view.you.org!]?.kind === 'network';
  const seen = (state.seen as Record<string, boolean>) || {};
  const steps = useMemo(() => (isNet ? networkSteps : allianceSteps)(view, controls, seen),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, isNet, state, controls.selection]);

  // Remember completions so steps stay ticked after the round moves on.
  useEffect(() => {
    const now = { ...seen };
    let changed = false;
    for (const s of steps) if (s.done && !now[s.id]) { now[s.id] = true; changed = true; }
    if (changed) update({ seen: now });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps]);

  const enabled = state.enabled !== false;
  const dismissed = (state.dismissed as Record<string, boolean>) || {};
  const tips = advisorTips(view, controls, secondsLeft).filter((t) => !dismissed[t.id]);
  const tutorial = enabled && state.tour !== false && view.round <= 3 && view.phase !== 'finished';
  const stance: SuggestionStance = state.stance === 'aggressive' || state.stance === 'defensive' ? state.stance : 'neutral';
  const recs = enabled && view.phase === 'live' ? (view.suggestionsByStance?.[stance] ?? view.suggestions ?? []) : [];
  const hasAnyRecs = enabled && view.phase === 'live'
    && ((view.suggestions?.length ?? 0) > 0 || Object.values(view.suggestionsByStance ?? {}).some((l) => l.length > 0));
  const STANCES: { id: SuggestionStance; label: string; help: string }[] = [
    { id: 'aggressive', label: 'Aggressive', help: 'Push expansion, contest rivals, disrupt & seize tempo' },
    { id: 'neutral', label: 'Neutral', help: 'Balanced mix of defense, cure/spread, and expansion' },
    { id: 'defensive', label: 'Defensive', help: 'Protect holdings, stabilise/conceal, and build reserves' },
  ];
  const targetName = (s: { action: string; target: string | null }) => {
    if (!s.target) return '';
    if (REGION[s.target]) return REGION[s.target].name;
    if (COUNTRY[s.target]) return COUNTRY[s.target].name;
    return view.world?.outbreak.strains[s.target]?.name ?? s.target;
  };
  const showTarget = (t: string | null) => {
    if (!t) return;
    if (REGION[t]) controls.focusRegion(t);
    else if (COUNTRY[t]) controls.selectCountry(t);
    else controls.setTab('outbreak');
  };
  const doneCount = steps.filter((s) => s.done || seen[s.id]).length;
  const next = steps.find((s) => !(s.done || seen[s.id]));
  if (!enabled) return null;
  if (!tutorial && !tips.length && !hasAnyRecs) return null;
  return (
    <div className={`guide ${collapsed ? 'collapsed' : ''}`} style={{ ['--c' as string]: orgColor(view.you.org) }}>
      {(enabled ? tips : []).slice(0, 2).map((t) => (
        <div key={t.id} className={`advisor ${t.tone}`}>
          <Icon name={t.tone === 'warn' ? 'alert' : 'radio'} />
          <span>{t.text}</span>
          {t.action && <button className="secondary small" onClick={t.action}>{t.actionLabel}</button>}
          <button className="x" aria-label="Dismiss" onClick={() => update({ dismissed: { ...dismissed, [t.id]: true } })}><Icon name="x" size={12} /></button>
        </div>
      ))}
      {hasAnyRecs && !(tutorial && next && !collapsed) && (
        <div className="guide-card recs">
          <div className="guide-head" data-guide="recs"><b>Recommended moves</b><span className="guide-progress">{Math.floor(view.you.cp)} CP · {view.you.running}/3 running</span></div>
          <div className="stance-tabs" role="tablist" aria-label="Recommendation stance">
            {STANCES.map((st) => (
              <button key={st.id} type="button" role="tab" aria-selected={stance === st.id}
                className={`${st.id} ${stance === st.id ? 'active' : ''}`} title={st.help}
                onClick={() => update({ stance: st.id })}>
                {st.label}
              </button>
            ))}
          </div>
          {recs.length === 0 && <p className="small muted">No {stance} moves available with your current CP and funds.</p>}
          {recs.map((r) => (
            <div key={`${r.action}${r.team ?? ''}${r.target}`} className="rec">
              <div><b>{r.label}{r.target ? ` · ${targetName(r)}` : ''}</b><small>{r.why}</small></div>
              <div className="rec-buttons">
                {r.target && <button className="ghost small" onClick={() => showTarget(r.target)}>Show</button>}
                {r.action === 'move'
                  ? <button className="secondary small" onClick={() => act('move', { team: r.team, region: r.target })}>Send · {r.eta ?? ''}s</button>
                  : <button className="secondary small" onClick={() => act('order', { action: r.action, target: r.target })}>Start · {r.ap} CP</button>}
              </div>
            </div>
          ))}
          <small className="muted">Suggestions come from the same engine the AI uses. Your call.</small>
        </div>
      )}
      {tutorial && (
        <div className="guide-card">
          <div className="guide-head" onClick={() => setCollapsed((v) => !v)}>
            <b>First steps · cycle {view.round}</b>
            <span className="guide-progress">{doneCount}/{steps.length}</span>
            <button className="x" aria-label="Close guide" onClick={(e) => { e.stopPropagation(); update({ tour: false }); }}><Icon name="x" size={12} /></button>
          </div>
          {!collapsed && (
            <ol className="guide-steps">
              {steps.map((s) => {
                const done = s.done || seen[s.id];
                const current = s === next;
                return (
                  <li key={s.id} className={`${done ? 'done' : ''} ${current ? 'current' : ''}`}>
                    <span className="tick">{done ? <Icon name="check" size={12} /> : null}</span>
                    <div>
                      <b>{s.title}</b>
                      {current && <p>{s.text}</p>}
                      {current && s.show && <button className="secondary small" onClick={s.show}>{s.showLabel ?? 'Show me'}</button>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {!collapsed && !next && <p className="small guide-done">All set. The checklist closes after cycle 3; reopen it any time with the Guide button.</p>}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ round recap
export function RoundRecap({ view, prev, onClose }: { view: View; prev: { round: number; score: number | null; rank: number | null }; onClose: () => void }) {
  const lines = (view.reports ?? []).filter((r) => r.round === prev.round).map((r) => named(r.text));
  const events = (view.events ?? []).filter((e) => e.round === prev.round && ['major', 'outbreak'].includes(e.kind)).slice(-4);
  const st = view.standing;
  const delta = st && prev.score != null ? Math.round((st.score - prev.score) * 10) / 10 : null;
  return (
    <div className="recap" role="status">
      <div className="guide-head"><b>Cycle {prev.round} report</b>
        {st && <span className={`delta ${delta != null && delta < 0 ? 'down' : 'up'}`}>{delta != null ? `${delta >= 0 ? '+' : ''}${delta} pts` : ''} · rank {st.rank}/{st.of}{prev.rank && st.rank < prev.rank ? ' ▲' : prev.rank && st.rank > prev.rank ? ' ▼' : ''}</span>}
        <button className="x" aria-label="Close report" onClick={onClose}><Icon name="x" size={12} /></button>
      </div>
      <ul>
        {lines.slice(0, 6).map((l, i) => <li key={i}>{l}</li>)}
        {!lines.length && <li className="muted">No operations from your organisation landed last cycle.</li>}
      </ul>
      {events.length > 0 && <div className="recap-events">{events.map((e, i) => <p key={i}>{named(e.text)}</p>)}</div>}
    </div>
  );
}
