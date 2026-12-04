import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Act } from './App';
import type { Layer, OrgId, Selection, View, WorldGeo } from './types';
import { ORG, REGION, COUNTRY, orgColor } from './data';
import { WorldMap, LAYERS } from './map/WorldMap';
import { Icon } from './Icons';
import { SituationPanel, DiplomacyPanel, IntelligencePanel, OperationsPanel, ObjectivesPanel, OutbreakPanel } from './Panels';
import { Outcome } from './Outcome';
import { Briefing, GuidePanel, RoundRecap, useGuide } from './Guide';
import { ROUNDS, STRAIN_COLORS, EPOCHS, CEASEFIRE_CYCLES } from '../../shared/rules.js';
import { cpNow, cycleLeft, fmt, gameNow, nextCpIn, opProgress, opSecondsLeft, teamCurrentRegion, teamPosition, useNow } from './clock';
import { ACTION_DEFS, targetName, teamGlyph } from './live';
import type { Team } from './types';
import { HeadlineBar, WorldEventCard } from './News';
import { CycleWhy, MissionCards, ScorePop } from './Strategy';
import { Emblem, FactionStandings, FactionsPanel, named, nick } from './Factions';
import { Dock, FloatWindow, WINDOWS, useIsDesktop, useWindows, type Win } from './Dock';
import { SosPanel, criticalCount } from './Sos';
import { isMuted, onMute, setMuted, sfx } from './sound';

const STRAIN_COLOR = STRAIN_COLORS as Record<string, string>;

export type Tab = 'situation' | 'outbreak' | 'diplomacy' | 'intelligence' | 'operations' | 'objectives' | 'factions' | 'sos';
const LAYER_INFO: Record<string, { icon: string; text: string; legend: string }> = {
  outbreak: { icon: 'pulse', text: 'Where each known strain has spread, with hotspots and quarantines.', legend: 'linear-gradient(90deg,#2a1c22,#c23a4a,#ff6b6b)' },
  personal: { icon: 'target', text: 'Your personal view: only your territory/cells, your strain, your secret goal, your ops and teams.', legend: 'linear-gradient(90deg,#16202c,#4f8df7,#ffd166)' },
  political: { icon: 'flag', text: 'Which alliance each country leans to, and contested ground.', legend: 'linear-gradient(90deg,#4f8df7,#e0a23c,#3cc7a8,#c264ff)' },
  regions: { icon: 'globe', text: 'The 22 strategic regions and who controls them.', legend: 'linear-gradient(90deg,#20344f,#4f8df7,#e0a23c)' },
  diplomacy: { icon: 'handshake', text: 'Your treaties and rivalries at a glance.', legend: 'linear-gradient(90deg,#3cc79a,#5a6a80,#e2525c)' },
  trade: { icon: 'route', text: 'Trade routes: the arteries that carry money and infection.', legend: 'linear-gradient(90deg,#1b2a3d,#d9b25a)' },
  threat: { icon: 'alert', text: 'Abstract crisis pressure: where collapse is coming.', legend: 'linear-gradient(90deg,#1b2a3d,#e2a052,#e2525c)' },
  intel: { icon: 'eye', text: 'Your intelligence coverage: you only see cells where it is 50+.', legend: 'linear-gradient(90deg,#141d2a,#3a6fb0,#7ec3ff)' },
  infra: { icon: 'shield', text: 'Infrastructure: it damps pressure growth.', legend: 'linear-gradient(90deg,#141d2a,#4a8b6e,#7fe0b0)' },
};

export function Game({ view, geo, act, leave }: { view: View; geo: WorldGeo | null; act: Act; leave: () => void }) {
  const [tab, setTab] = useState<Tab>('situation');
  const [layer, setLayer] = useState<Layer>('outbreak');
  const [banner, setBanner] = useState<{ round: number; text: string; sub: string } | null>(null);
  const lastRound = useRef(view.round);
  const [selection, setSelection] = useState<Selection>(null);
  const [focus, setFocus] = useState<{ region: string; n: number } | null>(null);
  const [showLeft, setShowLeftRaw] = useState(() => { try { return localStorage.getItem('gc-left') !== '0' && window.matchMedia('(min-width: 961px)').matches; } catch { return false; } });
  const setShowLeft = (v: boolean | ((x: boolean) => boolean)) => setShowLeftRaw((cur) => {
    const next = typeof v === 'function' ? v(cur) : v;
    try { if (window.matchMedia('(min-width: 961px)').matches) localStorage.setItem('gc-left', next ? '1' : '0'); } catch { /* ignore */ }
    return next;
  });
  const [showRight, setShowRight] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [seenTreaties, setSeenTreaties] = useState(0);
  const [deploy, setDeploy] = useState<Team | null>(null);
  const w = view.world!;
  const myOrg = view.you.org as OrgId;
  const org = ORG[myOrg];
  const mine = w.orgs[myOrg];
  const isHost = view.hostId === view.you.id;
  const desktop = useIsDesktop();
  const wins = useWindows();
  const [muted, setMutedState] = useState(isMuted());
  useEffect(() => onMute(setMutedState), []);
  const [shake, setShake] = useState(0);
  useGameSounds(view, setShake);
  useEffect(() => { if (!shake) return; const t = setTimeout(() => setShake(0), 800); return () => clearTimeout(t); }, [shake]);
  /** Open a section: a floating window on desktop, the bottom sheet on phones. */
  const openSection = useCallback((t: Tab) => {
    if (t === 'situation') { setTab('situation'); setShowRight(true); return; }
    if (desktop) wins.show(t as Win);
    else { setTab(t); setShowRight(true); }
  }, [desktop, wins]);
  const toggleSection = useCallback((w: Win) => {
    if (desktop) wins.toggle(w);
    else { setTab((cur) => (cur === w && showRight ? 'situation' : w)); setShowRight((v) => !(v && tab === w)); }
  }, [desktop, wins, showRight, tab]);

  // Deploy mode: a team is picked, the next map click sends it.
  const select = useCallback((s: Selection) => {
    if (deploy && s) {
      const region = s.type === 'region' ? s.id : COUNTRY[s.id]?.region;
      if (region) act('move', { team: deploy.id, region });
      setDeploy(null);
      return;
    }
    setSelection(s); setTab('situation'); setShowRight(true);
  }, [deploy, act]);
  const [factionFocus, setFactionFocus] = useState<OrgId | null>(null);
  const openFaction = useCallback((o: OrgId) => {
    setFactionFocus(o);
    openSection('factions');
    setTimeout(() => document.getElementById(`faction-${o}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }, [openSection]);
  const jump = useCallback((region: string) => { focusRegionRef.current(region); setShowRight(true); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'Escape') setDeploy(null);
      if (e.key === ' ' && isHost && view.phase !== 'finished') { e.preventDefault(); act('pause'); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [isHost, view.phase, act]);
  const focusRegion = useCallback((id: string) => {
    setSelection({ type: 'region', id });
    setFocus((f) => ({ region: id, n: (f?.n ?? 0) + 1 }));
    setTab('situation');
  }, []);
  const focusRegionRef = useRef(focusRegion);
  focusRegionRef.current = focusRegion;

  // Banner when a cycle ends, a ceasefire starts or ends, or the match finishes.
  const lastPhase = useRef(view.phase);
  useEffect(() => {
    const roundChanged = view.round !== lastRound.current;
    const phaseChanged = view.phase !== lastPhase.current;
    if (!roundChanged && !phaseChanged) return;
    lastRound.current = view.round;
    lastPhase.current = view.phase;
    const epochStart = (view.round - 1) % 3 === 0;
    let b: { round: number; text: string; sub: string } | null = null;
    if (view.phase === 'finished') b = { round: view.round, text: 'Match concluded', sub: '' };
    else if (view.phase === 'ceasefire') b = { round: view.round, text: 'Ceasefire', sub: '60 seconds of diplomacy · operations frozen' };
    else if (phaseChanged && !roundChanged) b = { round: view.round + 0.5, text: 'Ceasefire over', sub: `Cycle ${view.round} · operations resume` };
    else b = { round: view.round, text: `Cycle ${view.round}`, sub: epochStart ? `Epoch ${['I', 'II', 'III', 'IV'][view.epoch - 1]} — ${EPOCHS[view.epoch - 1].name}` : 'Income paid · the world moves on' };
    setBanner(b);
    const t = setTimeout(() => setBanner(null), 3000);
    return () => clearTimeout(t);
  }, [view.round, view.phase, view.epoch]);

  const guide = useGuide(view);
  const [briefing, setBriefing] = useState(() => !guide.state.briefed && view.phase !== 'finished' && view.round <= 2);
  const guideOn = guide.state.enabled !== false;
  // Round recap: remember the standing at the end of each round and show what changed.
  const lastStanding = useRef<{ round: number; score: number | null; rank: number | null }>({ round: view.round, score: view.standing?.score ?? null, rank: view.standing?.rank ?? null });
  const [recap, setRecap] = useState<{ round: number; score: number | null; rank: number | null } | null>(null);
  useEffect(() => {
    if (view.round !== lastStanding.current.round) {
      if (view.round > 1) setRecap({ ...lastStanding.current, round: view.round - 1 });
      lastStanding.current = { round: view.round, score: view.standing?.score ?? null, rank: view.standing?.rank ?? null };
    } else if (view.phase === 'live' && view.standing) {
      lastStanding.current = { ...lastStanding.current, score: view.standing.score, rank: view.standing.rank };
    }
  }, [view.round, view.phase, view.standing]);
  const controls = useMemo(() => ({
    selection,
    setTab: (t: Tab) => openSection(t),
    setLayer,
    focusRegion: (id: string) => { focusRegion(id); setShowRight(true); },
    selectCountry: (id: string) => {
      const region = COUNTRY[id]?.region;
      if (region) setFocus((f) => ({ region, n: (f?.n ?? 0) + 1 }));
      select({ type: 'country', id });
    },
  }), [selection, focusRegion, select, openSection]);

  const incoming = (view.treaties ?? []).filter((t) => t.status === 'proposed' && t.parties[1] === myOrg).length;
  const diplomacyOpen = tab === 'diplomacy' || wins.open.includes('diplomacy');
  useEffect(() => { if (diplomacyOpen) setSeenTreaties(incoming); }, [diplomacyOpen, incoming]);
  const idle = view.phase === 'live' && !view.paused && view.you.cp >= view.you.cpMax - 0.05 && !view.you.running;
  const isNet = org?.kind === 'network';
  const evolvable = isNet && (w.outbreak.strains[myOrg]?.ep ?? 0) >= 4;
  const sosCount = guideOn ? criticalCount(view) : 0;
  const badges: Partial<Record<Win, number | boolean>> = {
    diplomacy: incoming > seenTreaties ? incoming : 0,
    operations: idle,
    outbreak: evolvable,
    sos: sosCount > 0 ? sosCount : false,
  };
  const toggleDeploy = useCallback((t: Team) => {
    if (view.phase !== 'live' || view.paused) return;
    setDeploy((d) => (d?.id === t.id ? null : t));
  }, [view.phase, view.paused]);

  const panToTeam = useCallback((region: string) => {
    focusRegion(region);
    const seen = (guide.state.seen as Record<string, boolean>) || {};
    if (!seen.locate) guide.update({ seen: { ...seen, locate: true } });
  }, [focusRegion, guide]);

  const renderSection = (t: Tab) => (
    t === 'outbreak' ? <OutbreakPanel view={view} act={act} focusRegion={(id) => focusRegion(id)} />
      : t === 'diplomacy' ? <DiplomacyPanel view={view} act={act} guideOn={guideOn} />
        : t === 'intelligence' ? <IntelligencePanel view={view} focusRegion={focusRegion} />
          : t === 'operations' ? <OperationsPanel view={view} act={act} focusRegion={panToTeam} deploy={deploy} onDeploy={toggleDeploy} />
            : t === 'objectives' ? <ObjectivesPanel view={view} />
            : t === 'factions' ? <FactionsPanel view={view} focus={factionFocus} onFocusRegion={focusRegion} />
            : t === 'sos' ? <SosPanel view={view} act={act} focusRegion={focusRegion} />
              : <SituationPanel view={view} selection={selection} act={act} onSelect={select} focusRegion={focusRegion} />
  );

  const ownRegions = Object.values(w.regions).filter((r) => r.controller === myOrg);
  const ownCells = Object.values(w.regions).filter((r) => (r.cells?.[myOrg] ?? 0) > 0);
  const events = view.events ?? [];

  return (
    <div className="app-shell" style={{ ['--org' as string]: org?.color }}>
      <header className="topbar">
        <button className="hud-faction" onClick={() => setShowLeft((v) => !v)} title={`${org?.name} · show or hide the side panel`} aria-label="Faction panel">
          <Emblem org={myOrg} size={34} ring />
          <span><b style={{ color: org?.color }}>{nick(myOrg)}</b><small>{view.you.role}{view.you.doubleAgent && !view.you.exposed ? ` · secretly ${nick(view.you.doubleAgent.network)}` : ''}</small></span>
        </button>
        {!desktop && <Dock open={showRight ? [tab as Win] : []} onToggle={toggleSection} badges={badges} guideOn={guideOn} />}
        <ResourceBar view={view} guideOn={guideOn} />
        <div className="top-status">
          <CycleClock view={view} />
          {view.standing && <span className="pill standing" title="Your faction's score and rank">#{view.standing.rank}/{view.standing.of} · {Math.round(view.standing.score)} pts<ScorePop view={view} /></span>}
          <span className="pill hide-md"><Icon name="users" /> {view.players.filter((p) => !p.isAI && p.connected).length}/{view.players.filter((p) => !p.isAI).length}</span>
        </div>
        <button className="icon-btn" onClick={() => { setMuted(!muted); if (muted) setTimeout(() => sfx('click'), 30); }} aria-label={muted ? 'Sound on' : 'Mute'} title={muted ? 'Sound is off' : 'Sound is on'}>
          <Icon name={muted ? 'mute' : 'sound'} />
        </button>
        <button className={`guide-toggle ${guideOn ? 'on' : ''}`} data-guide="guide-toggle"
          onClick={() => { guide.update({ enabled: !guideOn, tour: !guideOn ? true : guide.state.tour }); }}
          title={guideOn ? 'Guidance is on: briefing, first steps, recommended moves and advisor tips. Click to turn off.' : 'Guidance is off. Click to turn it back on.'}>
          <Icon name="flag" /> <span>Guide {guideOn ? 'on' : 'off'}</span>
        </button>
        {guideOn && <button className="icon-btn hide-sm" onClick={() => setBriefing(true)} title="Show the briefing again" aria-label="Show briefing"><Icon name="eye" /></button>}
        <button className="icon-btn" onClick={() => { if (confirm('Leave this match? You can rejoin with the same browser while it lasts.')) leave(); }} aria-label="Leave match"><Icon name="settings" /></button>
      </header>

      <div className={`main-grid ${showLeft ? 'left-open' : 'left-closed'} ${showRight ? 'right-open' : 'right-closed'}`}>
        <aside className={`left-panel ${showLeft ? 'open' : ''}`}>
          <button className="panel-close" onClick={() => setShowLeft(false)} aria-label="Hide side panel" title="Hide (the map gets the space)"><Icon name="x" size={13} /></button>
          {!desktop && <ResourceBar view={view} guideOn={guideOn} />}
          <section className="panel org-panel" style={{ borderTopColor: org?.color }}>
            <div className="eyebrow">Your delegation · {view.you.role}</div>
            <div className="org-ident">
              <Emblem org={myOrg} size={46} ring />
              <div><h2 style={{ color: org?.color }}>{nick(myOrg)}</h2><p className="org-name">{org?.name}</p></div>
            </div>
            {view.you.doubleAgent && !view.you.exposed && (
              <p className="secret-banner"><Icon name="lock" /> Secretly serving <b>{nick(view.you.doubleAgent.network)}</b></p>
            )}
            {view.you.exposed && <p className="secret-banner bad"><Icon name="alert" /> You have been exposed</p>}
            {mine.emergency && <p className="secret-banner bad"><Icon name="alert" /> Emergency administration</p>}
            <div className="eyebrow">Members</div>
            <ul className="members">
              {view.players.filter((p) => p.org === myOrg).map((p) => (
                <li key={p.id}><i className={p.connected ? 'on' : ''} />{p.name}<small>{p.role}</small></li>
              ))}
            </ul>
          </section>
          <section className="panel strategy-panel">
            <FactionStandings view={view} onOpen={openFaction} guideOn={guideOn} />
            <MissionCards view={view} onFocus={(id) => focusRegion(id)} />
            <CycleWhy view={view} />
          </section>
          <section className="panel">
            <div className="eyebrow">{org?.kind === 'alliance' ? `Controlled regions (${ownRegions.length})` : `Cell network (${ownCells.length} regions)`}</div>
            <ul className="region-list">
              {(org?.kind === 'alliance' ? ownRegions : ownCells).map((r) => (
                <li key={r.id}>
                  <button onClick={() => focusRegion(r.id)}>
                    <span>{REGION[r.id].name}{r.collapsed && <em className="bad"> collapsed</em>}</span>
                    <span className="mini-meters">
                      {org?.kind === 'network' && <b>{r.cells?.[myOrg]} cells</b>}
                      <i title="Stability" style={{ width: `${r.stability * 0.4}px`, background: '#58b8a0' }} />
                      <i title="Pressure" style={{ width: `${r.pressure * 0.4}px`, background: '#e2525c' }} />
                    </span>
                  </button>
                </li>
              ))}
              {!(org?.kind === 'alliance' ? ownRegions : ownCells).length && <li className="muted small">None — act fast.</li>}
            </ul>
          </section>
          <section className="panel">
            <div className="eyebrow">Global situation</div>
            <div className="crisis-gauge">
              <div className="gauge-head"><span>Crisis index</span><b className={w.crisis.index >= 55 ? 'bad' : w.crisis.index <= 32 ? 'good' : ''}>{w.crisis.index}</b></div>
              <div className="meter-track"><i className="danger-fill" style={{ width: `${Math.min(100, w.crisis.index)}%` }} /><span className="mark" style={{ left: '40%' }} /><span className="mark" style={{ left: '55%' }} /></div>
              <small className="muted">Contained at 46 or less with the outbreak cured or under 10%; the crisis prevails at 55+, 35% world infection or 5 collapsed regions.</small>
            </div>
            <div className="kv"><span>World infection</span><b className={w.crisis.infection >= 20 ? 'bad' : ''}>{w.crisis.infection}%</b></div>
            <div className="kv"><span>Collapsed regions</span><b>{w.crisis.collapsed}</b></div>
            {w.outbreak.columns.map((n) => {
              const s = w.outbreak.strains[n];
              if (s.hidden || !s.detectedRound) return null;
              return <div key={n} className="kv"><span style={{ color: STRAIN_COLOR[n] }}>{s.name} cure</span><b>{s.cured ? 'Cured' : `${Math.round(s.cure ?? 0)}%`}</b></div>;
            })}
            <div className="kv"><span>Objective · {mine.objective.progress}%</span></div>
            <p className="small muted">{mine.objective.text}</p>
          </section>
        </aside>

        <main className={`map-column ${shake ? 'shake' : ''}`}>
          <WorldMap geo={geo} view={view} layer={layer} selection={selection} onSelect={select} focus={focus}
            deploy={deploy} onTeam={(t) => { if (t.mine && view.phase === 'live') setDeploy((d) => (d?.id === t.id ? null : t)); else focusRegion(t.region); }} />
          <TeamStrip view={view} deploy={deploy} onPan={panToTeam} onDeploy={toggleDeploy} />
          <FlashpointStack view={view} onGo={(id) => { focusRegion(id); setShowRight(true); }} />
          {deploy && <div className="deploy-hint"><b className="team-glyph" style={{ background: org?.color }}>{teamGlyph(deploy)}</b>
            Click a region to send your {deploy.label.toLowerCase()} · <button className="ghost small" onClick={() => setDeploy(null)}>Cancel (Esc)</button></div>}
          {view.paused && <div className="paused-veil"><b>Paused</b><span>{view.clock?.pausedBy === 'away' ? 'Every delegate is away.' : isHost ? 'Press Resume or Space to continue.' : 'The host paused the match.'}</span></div>}
          {desktop && !showLeft && <button className="edge-handle left" onClick={() => setShowLeft(true)} title="Show standings, missions and your regions"><Icon name="chevron" size={13} /><span>Standings</span></button>}
          {desktop && !showRight && <button className="edge-handle right" onClick={() => { setTab('situation'); setShowRight(true); }} title="Show the regions list and details"><span>Regions</span><Icon name="chevron" size={13} /></button>}
          <HeadlineBar events={events} onJump={jump} />
          {desktop && <Dock open={wins.open} onToggle={toggleSection} badges={badges} guideOn={guideOn} />}
          {desktop && wins.open.filter((id) => guideOn || id !== 'sos').map((id, i) => {
            const def = WINDOWS.find((x) => x.id === id)!;
            return (
              <FloatWindow key={id} id={id} title={def.label === 'Intel' ? 'Intelligence' : def.label === 'SOS' ? 'SOS · Critical Regions' : def.label} icon={def.icon}
                index={WINDOWS.indexOf(def)} z={i} onClose={() => wins.close(id)} onFront={() => wins.front(id)}>
                {renderSection(id)}
              </FloatWindow>
            );
          })}
          <WorldEventCard view={view} act={act} onJump={jump} />
          {banner && <div className="round-banner" key={banner.round}><b>{banner.text}</b><span>{banner.sub}</span></div>}
          <div className="guide-column">
            {recap && <RoundRecap view={view} prev={recap} onClose={() => setRecap(null)} />}
            <GuidePanel view={view} controls={controls} secondsLeft={cycleLeft(view)} guide={guide} act={act} />
          </div>
          <div className="layer-bar" data-guide="layers" role="toolbar" aria-label="Map layers">
            {LAYERS.map((l) => {
              const info = LAYER_INFO[l.id];
              return (
                <button key={l.id} className={`layer-btn ${layer === l.id ? 'active' : ''}`} onClick={() => { sfx('click'); setLayer(l.id); }} aria-label={l.label}>
                  <Icon name={info?.icon ?? 'layers'} />
                  <span className="layer-name">{l.label}</span>
                  <span className="layer-tip" role="tooltip"><b>{l.label}</b>{info?.text}<i style={{ background: info?.legend }} /></span>
                </button>
              );
            })}
          </div>
        </main>

        <aside className={`right-panel ${showRight ? 'open' : ''}`}>
          <button className="panel-close" onClick={() => setShowRight(false)} aria-label="Hide regions panel" title="Hide"><Icon name="x" size={13} /></button>
          <button className="sheet-close only-mobile" onClick={() => setShowRight(false)} aria-label="Close panel"><Icon name="x" /></button>
          {renderSection(desktop ? 'situation' : tab)}
        </aside>
      </div>

      <footer className="bottom-bar">
        <div className={`event-feed ${eventsOpen ? 'open' : ''}`}>
          <button className="feed-toggle" onClick={() => setEventsOpen((v) => !v)}><Icon name="radio" /> Events</button>
          <div className="feed-items">
            {events.slice().reverse().slice(0, eventsOpen ? 40 : 2).map((e, i) => (
              <p key={`${e.at}-${i}`} className={`ev ${e.kind} ${e.to ? 'private' : ''}`}><span>C{e.round}</span>{named(e.text)}</p>
            ))}
          </div>
        </div>
        <OpsDock view={view} act={act} />
        <div className="footer-actions">
          {isHost && view.phase !== 'finished' && (
            <button className={view.paused ? 'primary' : 'secondary'} data-guide="pause" onClick={() => act('pause')} title="Host: pause or resume (Space)">
              <Icon name={view.paused ? 'play' : 'pause'} /> <span className="hide-sm">{view.paused ? 'Resume' : 'Pause'}</span>
            </button>
          )}
          {isHost && view.phase !== 'finished' && (
            <button className="ghost hide-sm" onClick={() => { if (confirm(view.phase === 'ceasefire' ? 'End the ceasefire now?' : 'Skip to the end of this cycle? Running operations land immediately.')) act('advance'); }}
              title="Host: skip ahead"><Icon name="skip" /></button>
          )}
        </div>
      </footer>
      {view.phase === 'finished' && view.outcome && <Outcome view={view} leave={leave} />}
      {briefing && view.phase !== 'finished' && (
        <Briefing view={view}
          onTour={() => { guide.update({ briefed: true, tour: true, enabled: true }); setBriefing(false); }}
          onSkip={() => { guide.update({ briefed: true, tour: false, enabled: false }); setBriefing(false); }} />
      )}
    </div>
  );
}

export const regionLabel = (id: string | null | undefined) => (id ? REGION[id]?.name ?? id : '—');
export const countryLabel = (id: string) => COUNTRY[id]?.name ?? id;
export { orgColor };

/** Cycle number, phase and countdown with a draining bar. */
function CycleClock({ view }: { view: View }) {
  const now = useNow(250);
  const left = cycleLeft(view, now);
  const total = view.phase === 'ceasefire' ? 60 : view.clock?.cycleSeconds ?? 150;
  const frac = left == null ? 0 : Math.max(0, Math.min(1, left / total));
  const cease = view.phase === 'ceasefire';
  const nextCease = (view.settings.ceasefires ?? (CEASEFIRE_CYCLES as number[])).find((c) => c > view.round);
  const tag = view.phase === 'finished' ? 'FINAL' : view.paused ? 'PAUSED' : cease ? 'CEASEFIRE' : 'LIVE';
  return (
    <span className={`pill cycle-clock ${tag.toLowerCase()} ${left != null && left <= 15 && !cease ? 'urgent' : ''}`}
      title={nextCease && !cease ? `Ceasefire before cycle ${nextCease}` : undefined} data-guide="clock">
      <i className="phase-dot" />
      <b className="phase-tag">{tag}</b>
      <span>Cycle <b>{view.round}</b>/{view.settings.cycles ?? ROUNDS}</span>
      <span className="clock-time"><Icon name="clock" /> {fmt(left)}</span>
      <span className="clock-bar"><i style={{ width: `${frac * 100}%` }} /></span>
    </span>
  );
}

/** Command points as segmented pips that fill continuously. */
export function CpMeter({ view, compact }: { view: View; compact?: boolean }) {
  const now = useNow(200);
  const cp = cpNow(view, now);
  const next = nextCpIn(view, now);
  return (
    <span className={`cp-meter ${compact ? 'compact' : ''}`} data-guide="cp" title={`${cp.toFixed(1)} of ${view.you.cpMax} command points${next != null ? ` · next in ${next}s` : ' · full'}`}>
      <span className="cp-pips">
        {Array.from({ length: view.you.cpMax }, (_, i) => {
          const f = Math.max(0, Math.min(1, cp - i));
          return <i key={i} className={f >= 1 ? 'full' : ''}><b style={{ width: `${f * 100}%` }} /></i>;
        })}
      </span>
      <em>{Math.floor(cp)}{next != null && !compact ? <small>+1 in {next}s</small> : null}</em>
    </span>
  );
}

/** Running operations as chips with progress (bottom bar). */
function OpsDock({ view, act }: { view: View; act: Act }) {
  const now = useNow(250);
  const mine = (view.orders ?? []).filter((o) => !o.done);
  return (
    <div className="ops-dock" data-guide="ops">
      <CpMeter view={view} compact />
      {mine.length === 0 && <span className="muted small hide-sm">No operations running</span>}
      {mine.map((o) => {
        const p = opProgress(view, o, now);
        return (
          <span key={o.id} className="op-chip" style={{ ['--p' as string]: `${p * 360}deg`, ['--c' as string]: orgColor(o.org) }}
            title={`${ACTION_DEFS[o.action]?.label} · ${targetName(view, o)}`}>
            <i className="ring" />
            <span><b>{ACTION_DEFS[o.action]?.label}</b><small>{targetName(view, o)} · {view.clock?.frozenAt ? 'frozen' : `${opSecondsLeft(view, o, now)}s`}</small></span>
            {o.playerId === view.you.id && <button className="x" aria-label="Cancel operation" onClick={() => act('cancelOrder', { id: o.id })}><Icon name="x" size={11} /></button>}
          </span>
        );
      })}
    </div>
  );
}

/** Compact HUD strip of your field teams / agents on the map: click to pan, or click Move to deploy. */
function TeamStrip({ view, deploy, onPan, onDeploy }: {
  view: View; deploy: Team | null; onPan: (region: string) => void; onDeploy: (t: Team) => void;
}) {
  const now = useNow(500);
  const myTeams = (view.teams ?? []).filter((t) => t.mine);
  if (!myTeams.length || view.phase === 'lobby' || view.phase === 'finished') return null;
  const live = view.phase === 'live' && !view.paused;
  const isNet = ORG[view.you.org!]?.kind === 'network';
  return (
    <div className="team-strip" data-guide="team-strip" role="region" aria-label={isNet ? 'Your field agents' : 'Your field teams'}>
      {myTeams.map((t, i) => {
        const pos = teamPosition(view, t, now);
        const cur = teamCurrentRegion(view, t, now);
        const picked = deploy?.id === t.id;
        const shortLabel = isNet ? `Agent ${i + 1}` : t.label.replace(' team', '');
        const loc = t.dest ? `→ ${REGION[t.dest].name} (${pos.eta}s)` : REGION[t.region].name;
        return (
          <div key={t.id} className={`team-pill ${t.dest ? 'moving' : ''} ${picked ? 'picked' : ''}`}>
            <button type="button" className="team-pill-go" onClick={() => onPan(cur)}
              title={`${t.label} · ${loc} — click to pan map`}>
              <b className="team-glyph" style={{ background: orgColor(t.org) }}>{teamGlyph(t)}</b>
              <span><b>{shortLabel}</b><small>{loc}</small></span>
            </button>
            <button type="button" className="team-pill-move" disabled={!live} onClick={() => onDeploy(t)}
              aria-label={picked ? `Cancel moving ${t.label}` : `Move ${t.label}`}
              title={picked ? 'Cancel move (Esc)' : `Send ${t.label.toLowerCase()} to a region`}>
              <Icon name={picked ? 'x' : 'send'} size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Open flashpoints with countdowns, floating over the map. */
function FlashpointStack({ view, onGo }: { view: View; onGo: (region: string) => void }) {
  const now = useNow(250);
  const t = gameNow(view, now);
  const list = (view.flashpoints ?? []).filter((f) => f.status === 'open' || t - (f.resolvedAt ?? f.expiresAt) < 6000).slice(-4);
  if (!list.length) return null;
  const isNet = ORG[view.you.org!]?.kind === 'network';
  return (
    <div className="flash-stack" aria-live="polite">
      {list.map((f) => {
        const left = Math.max(0, Math.ceil((f.expiresAt - t) / 1000));
        const frac = Math.max(0, Math.min(1, (f.expiresAt - t) / Math.max(1, f.expiresAt - f.createdAt)));
        return (
          <button key={f.id} className={`flash ${f.status} ${left <= 15 && f.status === 'open' ? 'urgent' : ''}`} onClick={() => onGo(f.region)}>
            <Icon name="bolt" />
            <span>
              <b>{f.title}</b>
              <small>{f.status === 'resolved' ? `Answered by ${nick(f.resolvedBy)}` : f.status === 'expired' ? 'Nobody answered' : isNet ? 'Alliances race to respond' : `Send ${f.team} or rapid response team, or ${ACTION_DEFS[f.action]?.label.toLowerCase()}`}</small>
            </span>
            {f.status === 'open' && <em>{left}s</em>}
            {f.status === 'open' && <i className="flash-bar" style={{ width: `${frac * 100}%` }} />}
          </button>
        );
      })}
    </div>
  );
}

/** Sounds and screen shake driven by what changes between views. */
function useGameSounds(view: View, setShake: (n: number) => void) {
  const prev = useRef<View | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = view;
    if (!p || !view.world) return;
    if (view.phase === 'finished' && p.phase !== 'finished') { sfx(view.outcome?.winner === view.you.org ? 'win' : 'fail'); return; }
    if (view.round !== p.round || (view.phase !== p.phase && (view.phase === 'ceasefire' || p.phase === 'ceasefire'))) sfx('cycle');
    const before = new Map((p.ops ?? []).map((o) => [o.id, o]));
    for (const o of view.ops ?? []) {
      if (o.playerId !== view.you.id) continue;
      const b = before.get(o.id);
      if (!b && !o.done) sfx('start');
      if (o.done && b && !b.done && !o.cancelled) sfx('land');
    }
    const fps = new Set((p.flashpoints ?? []).map((f) => f.id));
    if ((view.flashpoints ?? []).some((f) => !fps.has(f.id) && f.status === 'open')) sfx('alarm');
    const evs = new Set((p.worldEvents ?? []).map((e) => e.id));
    const fresh = (view.worldEvents ?? []).find((e) => !evs.has(e.id));
    if (fresh && ['blast', 'coup', 'crash', 'flare'].includes(fresh.art)) setShake(Date.now());
  }, [view, setShake]);
}

type ResourceTip = { title: string; summary: string; gained: string; used: string };

/** RTS-style resource bar: command points, funds, reputation or exposure, research or evolution, world state. */
function ResourceBar({ view, guideOn }: { view: View; guideOn: boolean }) {
  const w = view.world!;
  const me = view.you.org as OrgId;
  const o = w.orgs[me];
  const isNet = ORG[me]?.kind === 'network';
  const ep = isNet ? w.outbreak.strains[me]?.ep ?? 0 : null;
  const cpSec = Math.round(view.you.cpSeconds / Math.max(0.1, view.you.cpRate));

  const tip = (t: ResourceTip) => (
    <span className="res-tip" role="tooltip">
      <b>{t.title}</b>
      <span>{t.summary}</span>
      <div><em>Gained</em><p>{t.gained}</p></div>
      <div><em>Used for</em><p>{t.used}</p></div>
    </span>
  );

  const res = (icon: string, value: ReactNode, label: string, cls: string, title: string, detail: ResourceTip) => (
    <span className={`res ${cls} ${guideOn ? 'guided' : ''}`} title={guideOn ? undefined : title} tabIndex={guideOn ? 0 : undefined}>
      <Icon name={icon} size={15} /><b>{value}</b><small>{label}</small>
      {guideOn && tip(detail)}
    </span>
  );

  const crisisCls = w.crisis.index >= 55 ? 'bad' : w.crisis.index <= 32 ? 'good' : 'warn';
  const cpTip: ResourceTip = {
    title: `Command points (${view.you.running}/3 ops running)`,
    summary: `Personal action points, capped at ${view.you.cpMax}.`,
    gained: `Refills 1 every ${cpSec}s automatically${view.you.cpRate < 1 ? ' (half speed in emergency admin)' : ''}.`,
    used: 'Launching operations (1–2 CP). Moving field teams/agents costs 0 CP; cancelling within 5s refunds in full.',
  };
  const fundsTip: ResourceTip = {
    title: 'Organisation funds',
    summary: 'Shared treasury used by everyone in your faction.',
    gained: isNet
      ? `Every cycle: 3 base + 1 per region with 2+ cells (max +8), +2 per puppet regime or cell-region collapse${me === 'PLF' ? ', +2 PLF smuggling' : ''}; Raise resources (+3).`
      : `Every cycle: 3 base + half the ★ value of each stable region you hold (max 20)${me === 'WATO' || me === 'CEC' ? `, +2 ${nick(me)} bonus` : ''}.`,
    used: 'Paid upfront when starting operations and for resource-exchange treaties.',
  };

  return (
    <div className="resource-bar" data-guide="cp">
      <span className={`res cp ${guideOn ? 'guided' : ''}`} title={guideOn ? undefined : 'Command points: spend them on operations; they refill over time'} tabIndex={guideOn ? 0 : undefined}>
        <CpMeter view={view} compact /><small>command</small>
        {guideOn && tip(cpTip)}
      </span>
      {res('coin', o.funds ?? 0, 'funds', '', 'Funds: paid when an operation starts; income every cycle', fundsTip)}
      {isNet
        ? res('eye', `${o.exposure ?? 0}%`, 'exposure', (o.exposure ?? 0) >= 60 ? 'bad' : '', 'Exposure: how visible your network is. Conceal to lower it', {
            title: 'Network exposure',
            summary: 'How visible your clandestine network is to the world.',
            gained: 'Rises from agitation, subversion, seeding, puppets, and spotted agents (−2/cycle decay; Conceal lowers by 5).',
            used: 'At 80% you lose a cell (−20 exposure). Lower exposure scores up to +5 Secrecy points.',
          })
        : res('shield', o.reputation, 'reputation', '', 'Reputation: boosts outreach and your score', {
            title: 'Alliance reputation',
            summary: 'Diplomatic credibility of your alliance (0–100).',
            gained: 'Gained from Aid (+3/+5), Flashpoints (+4), toppling puppets (+3), and ceasefire treaties (+2). Lost on breaches/wrong accusations.',
            used: 'Multiplies Diplomatic outreach strength and scores up to +5 points at match end.',
          })}
      {isNet
        ? res('flask', ep, 'evolution', ep! >= 4 ? 'good' : '', 'Evolution points: spend them in the Outbreak window', {
            title: 'Evolution points (EP)',
            summary: 'Biological upgrade currency for your strain.',
            gained: 'Accrues continuously from infected countries and collapsed regions with your strain, plus +3 from missed flashpoints.',
            used: 'Spent anytime in the Outbreak window (4 / 7 / 11 / 16 EP) to evolve Transmission, Stealth, Resilience, and Disruption.',
          })
        : res('flask', o.research ?? 0, 'research', '', 'Research operations completed', {
            title: 'Cure research',
            summary: 'Research operations completed by your alliance.',
            gained: 'Running Cure research (1 CP, 2 F) on any detected strain.',
            used: 'Advances cures to 100%, adds −5 pressure to Investigations at 3+, and scores up to +15 pts by cure credit share.',
          })}
      <span className="res-sep" />
      {res('pulse', `${w.crisis.infection}%`, 'infected', w.crisis.infection >= 20 ? 'bad' : '', 'World infection (strains you know about)', {
        title: 'World infection',
        summary: 'Population-weighted share of detected strains worldwide.',
        gained: 'Grows inside countries and spreads via borders, regions, trade routes, and air hubs (slowed by Quarantine and Aid).',
        used: 'Crisis wins globally at 35%+ (immediate Crisis end at 65%+); Coalition containment requires ≤10% or all strains cured.',
      })}
      {res('alert', w.crisis.index, 'crisis', crisisCls, 'Crisis index: 46 or less with the outbreak beaten means the alliances win; 55+ means the crisis wins', {
        title: 'Crisis index',
        summary: `Average regional pressure (${w.crisis.avgPressure}) + 4 × collapsed regions (${w.crisis.collapsed}).`,
        gained: 'Rises with regional pressure and collapses; falls with Aid, Stabilise, and Infrastructure.',
        used: '≤46 with outbreak beaten = Coalition win (+10 alliances / −4 networks); ≥55 = Crisis win (−10 alliances / +10 networks).',
      })}
      {w.outbreak.columns.filter((n) => !w.outbreak.strains[n].hidden && w.outbreak.strains[n].detectedRound).map((n) => {
        const s = w.outbreak.strains[n];
        return (
          <span key={n} className={`res cure ${guideOn ? 'guided' : ''}`}
            title={guideOn ? undefined : `${s.name}: cure ${s.cured ? 'found' : `${Math.round(s.cure ?? 0)}%`}`}
            tabIndex={guideOn ? 0 : undefined}>
            <i style={{ background: STRAIN_COLOR[n] }} />
            {s.cured ? <b>cured</b> : <span className="mini-bar"><b style={{ width: `${s.cure}%` }} /></span>}
            <small>cure</small>
            {guideOn && tip({
              title: `${s.name} cure`,
              summary: s.cured ? 'Cure discovered — rolling out region by region.' : `Progress ${Math.round(s.cure ?? 0)}% of 100% needed.`,
              gained: 'Alliances run Cure research (1 CP, 2 F) once detected; wider spread speeds up research.',
              used: 'At 100%, rollout spreads each cycle (Aid & Medical boost it; Disinformation & Variants fight back).',
            })}
          </span>
        );
      })}
    </div>
  );
}
