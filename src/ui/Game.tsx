import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Act } from './App';
import type { Layer, OrgId, Selection, View, WorldGeo } from './types';
import { ORG, REGION, COUNTRY, orgColor } from './data';
import { WorldMap, LAYERS } from './map/WorldMap';
import { Icon } from './Icons';
import { SituationPanel, DiplomacyPanel, IntelligencePanel, OperationsPanel, ObjectivesPanel, OutbreakPanel } from './Panels';
import { Outcome } from './Outcome';
import { Briefing, GuidePanel, RoundRecap, useGuide } from './Guide';
import { ROUNDS, STRAIN_COLORS, EPOCHS } from '../../shared/rules.js';

const STRAIN_COLOR = STRAIN_COLORS as Record<string, string>;

export type Tab = 'situation' | 'outbreak' | 'diplomacy' | 'intelligence' | 'operations' | 'objectives';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'situation', label: 'Situation', icon: 'globe' },
  { id: 'outbreak', label: 'Outbreak', icon: 'pulse' },
  { id: 'diplomacy', label: 'Diplomacy', icon: 'handshake' },
  { id: 'intelligence', label: 'Intelligence', icon: 'eye' },
  { id: 'operations', label: 'Operations', icon: 'target' },
  { id: 'objectives', label: 'Objectives', icon: 'flag' },
];

function useCountdown(view: View) {
  const [now, setNow] = useState(Date.now());
  const offset = useMemo(() => view.serverNow - Date.now(), [view.serverNow]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  if (!view.deadline) return null;
  return Math.max(0, Math.round((view.deadline - (now + offset)) / 1000));
}

export function Game({ view, geo, act, leave }: { view: View; geo: WorldGeo | null; act: Act; leave: () => void }) {
  const [tab, setTab] = useState<Tab>('situation');
  const [layer, setLayer] = useState<Layer>('outbreak');
  const [banner, setBanner] = useState<{ round: number; text: string; sub: string } | null>(null);
  const lastRound = useRef(view.round);
  const [selection, setSelection] = useState<Selection>(null);
  const [focus, setFocus] = useState<{ region: string; n: number } | null>(null);
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [seenTreaties, setSeenTreaties] = useState(0);
  const left = useCountdown(view);
  const w = view.world!;
  const myOrg = view.you.org as OrgId;
  const org = ORG[myOrg];
  const mine = w.orgs[myOrg];
  const apLeft = view.you.ap - view.you.apUsed;

  const select = useCallback((s: Selection) => { setSelection(s); setTab('situation'); setShowRight(true); }, []);
  const focusRegion = useCallback((id: string) => {
    setSelection({ type: 'region', id });
    setFocus((f) => ({ region: id, n: (f?.n ?? 0) + 1 }));
    setTab('situation');
  }, []);

  // Banner when a round resolves.
  useEffect(() => {
    if (view.round === lastRound.current) return;
    lastRound.current = view.round;
    const epochStart = (view.round - 1) % 3 === 0;
    setBanner({
      round: view.round,
      text: view.phase === 'finished' ? 'Match concluded' : `Round ${view.round}`,
      sub: epochStart ? `Epoch ${['I', 'II', 'III', 'IV'][view.epoch - 1]} — ${EPOCHS[view.epoch - 1].name}` : view.phase === 'summit' ? 'Diplomatic summit' : 'Orders open',
    });
    const t = setTimeout(() => setBanner(null), 3200);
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
    } else if (view.phase === 'orders' && view.standing) {
      lastStanding.current = { ...lastStanding.current, score: view.standing.score, rank: view.standing.rank };
    }
  }, [view.round, view.phase, view.standing]);
  const controls = useMemo(() => ({
    selection,
    setTab: (t: Tab) => { setTab(t); setShowRight(true); },
    setLayer,
    focusRegion: (id: string) => { focusRegion(id); setShowRight(true); },
    selectCountry: (id: string) => {
      const region = COUNTRY[id]?.region;
      if (region) setFocus((f) => ({ region, n: (f?.n ?? 0) + 1 }));
      select({ type: 'country', id });
    },
  }), [selection, focusRegion, select]);

  const incoming = (view.treaties ?? []).filter((t) => t.status === 'proposed' && t.parties[1] === myOrg).length;
  useEffect(() => { if (tab === 'diplomacy') setSeenTreaties(incoming); }, [tab, incoming]);

  const phaseLabel = view.phase === 'summit' ? 'Diplomatic summit' : view.phase === 'orders' ? 'Orders open' : 'Match complete';
  const mm = left == null ? '--:--' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const ownRegions = Object.values(w.regions).filter((r) => r.controller === myOrg);
  const ownCells = Object.values(w.regions).filter((r) => (r.cells?.[myOrg] ?? 0) > 0);
  const events = view.events ?? [];

  return (
    <div className="app-shell" style={{ ['--org' as string]: org?.color }}>
      <header className="topbar">
        <button className="icon-btn only-mobile" onClick={() => setShowLeft((v) => !v)} aria-label="Organisation panel"><Icon name="menu" /></button>
        <div className="brand compact"><div className="brandmark"><Icon name="globe" /></div><b>GLOBAL <span>CRISIS</span></b></div>
        <nav className="tabs" aria-label="Command sections">
          {TABS.map((t) => (
            <button key={t.id} title={t.label} data-guide={`tab-${t.id}`} className={tab === t.id ? 'active' : ''} onClick={() => { setTab(t.id); setShowRight(true); }}>
              <Icon name={t.icon} /> <span>{t.label}</span>
              {t.id === 'diplomacy' && incoming > seenTreaties && <i className="badge">{incoming}</i>}
            </button>
          ))}
        </nav>
        <div className="top-status">
          <span className="pill">Round <b>{view.round}</b>/{ROUNDS}</span>
          <span className="pill hide-md">Epoch <b>{['I', 'II', 'III', 'IV'][view.epoch - 1]}</b> · {view.epochName}</span>
          {view.standing && <span className="pill standing" title="Your organisation's current score and rank">#{view.standing.rank}/{view.standing.of} · {Math.round(view.standing.score)} pts</span>}
          <span className="pill infection" title="World infection (strains you know about)"><i className="pulse-dot" /> {w.crisis.infection}%</span>
          {w.outbreak.columns.filter((n) => !w.outbreak.strains[n].hidden && w.outbreak.strains[n].detectedRound).map((n) => {
            const s = w.outbreak.strains[n];
            return (
              <span key={n} className="pill cure-pill hide-md" title={`${s.name} cure`}>
                <i style={{ background: STRAIN_COLOR[n] }} />{s.cured ? 'cured' : <span className="mini-bar"><b style={{ width: `${s.cure}%` }} /></span>}
              </span>
            );
          })}
          <span className={`pill timer ${left != null && left <= 20 ? 'urgent' : ''}`}><Icon name="clock" /> {view.paused ? 'Paused' : mm}</span>
          <span className="pill hide-md"><Icon name="users" /> {view.players.filter((p) => !p.isAI && p.connected).length}/{view.players.filter((p) => !p.isAI).length}</span>
        </div>
        <button className={`guide-toggle ${guideOn ? 'on' : ''}`} data-guide="guide-toggle"
          onClick={() => { guide.update({ enabled: !guideOn, tour: !guideOn ? true : guide.state.tour }); }}
          title={guideOn ? 'Guidance is on: briefing, first steps, recommended moves and advisor tips. Click to turn off.' : 'Guidance is off. Click to turn it back on.'}>
          <Icon name="flag" /> <span>Guide {guideOn ? 'on' : 'off'}</span>
        </button>
        {guideOn && <button className="icon-btn hide-sm" onClick={() => setBriefing(true)} title="Show the briefing again" aria-label="Show briefing"><Icon name="eye" /></button>}
        <button className="icon-btn" onClick={() => { if (confirm('Leave this match? You can rejoin with the same browser while it lasts.')) leave(); }} aria-label="Leave match"><Icon name="settings" /></button>
      </header>

      <div className="main-grid">
        <aside className={`left-panel ${showLeft ? 'open' : ''}`}>
          <section className="panel org-panel" style={{ borderTopColor: org?.color }}>
            <div className="eyebrow">Your delegation · {view.you.role}</div>
            <h2 style={{ color: org?.color }}>{org?.short}</h2>
            <p className="org-name">{org?.name}</p>
            {view.you.doubleAgent && !view.you.exposed && (
              <p className="secret-banner"><Icon name="lock" /> Secretly serving <b>{view.you.doubleAgent.network}</b></p>
            )}
            {view.you.exposed && <p className="secret-banner bad"><Icon name="alert" /> You have been exposed</p>}
            {mine.emergency && <p className="secret-banner bad"><Icon name="alert" /> Emergency administration</p>}
            <div className="stat-grid">
              <div><small>Action points</small><b>{apLeft}/{view.you.ap}</b></div>
              <div><small>Funds</small><b>{mine.funds}</b></div>
              <div><small>Reputation</small><b>{mine.reputation}</b></div>
              {org?.kind === 'alliance'
                ? <div><small>Research</small><b>{mine.research}</b></div>
                : <div><small>Exposure</small><b>{mine.exposure}</b></div>}
            </div>
            <div className="eyebrow">Members</div>
            <ul className="members">
              {view.players.filter((p) => p.org === myOrg).map((p) => (
                <li key={p.id}><i className={p.connected ? 'on' : ''} />{p.name}<small>{p.role}{p.ready ? ' · ready' : ''}</small></li>
              ))}
            </ul>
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

        <main className="map-column">
          <WorldMap geo={geo} view={view} layer={layer} selection={selection} onSelect={select} focus={focus} />
          <Ticker events={events} />
          {banner && <div className="round-banner" key={banner.round}><b>{banner.text}</b><span>{banner.sub}</span></div>}
          <div className="guide-column">
            {recap && <RoundRecap view={view} prev={recap} onClose={() => setRecap(null)} />}
            <GuidePanel view={view} controls={controls} secondsLeft={left} guide={guide} act={act} />
          </div>
          <div className="layer-bar" data-guide="layers" role="toolbar" aria-label="Map layers">
            <Icon name="layers" />
            {LAYERS.map((l) => (
              <button key={l.id} className={layer === l.id ? 'active' : ''} onClick={() => setLayer(l.id)}>{l.label}</button>
            ))}
          </div>
        </main>

        <aside className={`right-panel ${showRight ? 'open' : ''}`}>
          <button className="sheet-close only-mobile" onClick={() => setShowRight(false)} aria-label="Close panel"><Icon name="x" /></button>
          {tab === 'situation' && <SituationPanel view={view} selection={selection} act={act} onSelect={select} focusRegion={focusRegion} />}
          {tab === 'outbreak' && <OutbreakPanel view={view} act={act} focusRegion={focusRegion} />}
          {tab === 'diplomacy' && <DiplomacyPanel view={view} act={act} />}
          {tab === 'intelligence' && <IntelligencePanel view={view} focusRegion={focusRegion} />}
          {tab === 'operations' && <OperationsPanel view={view} act={act} />}
          {tab === 'objectives' && <ObjectivesPanel view={view} />}
        </aside>
      </div>

      <footer className="bottom-bar">
        <div className={`event-feed ${eventsOpen ? 'open' : ''}`}>
          <button className="feed-toggle" onClick={() => setEventsOpen((v) => !v)}><Icon name="radio" /> Events</button>
          <div className="feed-items">
            {events.slice().reverse().slice(0, eventsOpen ? 40 : 2).map((e, i) => (
              <p key={`${e.at}-${i}`} className={`ev ${e.kind} ${e.to ? 'private' : ''}`}><span>R{e.round}</span>{e.text}</p>
            ))}
          </div>
        </div>
        <div className="footer-actions">
          <span className="phase-tag">{phaseLabel}</span>
          <span className="muted hide-sm">{apLeft} AP · {(view.orders ?? []).filter((o) => o.playerId === view.you.id).length} orders</span>
          {view.phase !== 'finished' && (
            <button data-guide="submit" className={`primary ${view.you.ready ? 'is-ready' : ''}`} onClick={() => act('ready', { ready: !view.you.ready })}>
              {view.you.ready ? <><Icon name="check" /> Ready — waiting</> : view.phase === 'summit' ? 'End summit' : 'Submit orders'}
            </button>
          )}
          {view.hostId === view.you.id && view.phase !== 'finished' && (
            <button className="ghost hide-sm" onClick={() => act('advance')} title="Host: resolve now">Resolve now</button>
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

/** Scrolling headline ticker for major, outbreak and global events. */
function Ticker({ events }: { events: { text: string; kind: string; round: number; at: number }[] }) {
  const items = events.filter((e) => ['major', 'outbreak', 'global', 'epoch'].includes(e.kind)).slice(-6).reverse();
  if (!items.length) return null;
  const text = items.map((e) => `R${e.round} · ${e.text}`);
  return (
    <div className="ticker" aria-label="Latest headlines">
      <span className="ticker-tag">LIVE</span>
      <div className="ticker-window">
        <div className="ticker-track" key={items[0].at}>
          {[...text, ...text].map((t, i) => <span key={i}>{t}</span>)}
        </div>
      </div>
    </div>
  );
}
