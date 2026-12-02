// Faction identity: emblems, readable names, leaders, and the faction cards that replace bare abbreviations.
import type { OrgId, View } from './types';
import { ORG, REGION, orgColor } from './data';

/** Readable short names used instead of three-letter abbreviations. */
export const NICK: Record<string, string> = {
  WATO: 'Atlantic Treaty', EAC: 'Eastern Accord', SCC: 'Southern Compact', CEC: 'Eurasian Council',
  FTM: 'Free Territories', PLF: 'Liberation Front',
};
export const nick = (o: string | null | undefined) => (o ? NICK[o] ?? o : '');
/** Swap faction codes in server-written text for readable names ("WATO TO THE RESCUE" → "ATLANTIC TREATY TO THE RESCUE"). */
export function named(text: string) {
  return text.replace(/\b(WATO|EAC|SCC|CEC|FTM|PLF)\b/g, (code, _c, i, all) => {
    const name = NICK[code];
    // Keep shouting headlines in capitals.
    const caps = all.slice(Math.max(0, i - 12), i).replace(/[^A-Za-z]/g, '');
    return caps && caps === caps.toUpperCase() ? name.toUpperCase() : name;
  });
}

const STYLE: Record<string, string> = {
  hawk: 'Hawk', strategist: 'Strategist', populist: 'Populist', strongman: 'Strongman', zealot: 'Zealot', revolutionary: 'Revolutionary',
};

// Original emblem glyphs, drawn on a 24×24 grid in white over the faction colour.
const GLYPH: Record<string, JSX.Element> = {
  // Atlantic Treaty: a compass star.
  WATO: <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" />,
  // Eastern Accord: a cog.
  EAC: <path fillRule="evenodd" d="M10.6 3h2.8l.5 2.3 1.6.7 2-1.3 2 2-1.3 2 .7 1.6 2.1.5v2.8l-2.1.5-.7 1.6 1.3 2-2 2-2-1.3-1.6.7-.5 2.1h-2.8l-.5-2.1-1.6-.7-2 1.3-2-2 1.3-2-.7-1.6L3 13.4v-2.8l2.3-.5.7-1.6-1.3-2 2-2 2 1.3 1.6-.7zM12 9a3 3 0 100 6 3 3 0 000-6z" />,
  // Southern Compact: a rising sun over the horizon.
  SCC: <g><path d="M5 15a7 7 0 0114 0z" /><path d="M3 17h18v1.6H3z" /><path d="M11.2 3.5h1.6V7h-1.6zM4.6 7.2l1.1-1.1 2.4 2.4-1.1 1.1zM16.9 8.5l2.4-2.4 1.1 1.1-2.4 2.4z" /></g>,
  // Eurasian Council: a fortified tower.
  CEC: <path d="M6 4h2v2h2V4h4v2h2V4h2v5l-2 1.5V20H8V10.5L6 9zm5 9v4h2v-4z" />,
  // Free Territories: a flame.
  FTM: <path d="M12 3c1 3.2 4.8 5 4.8 9.6A4.8 4.8 0 0112 21a4.8 4.8 0 01-4.8-4.8c0-2.6 1.4-4 2.4-5.4.3 1.6 1 2.5 2 2.8-.6-3.3.2-6.6.4-10.6z" />,
  // Liberation Front: a broken chain.
  PLF: <g fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><path d="M10 7.5l-1.8-1.8a3.2 3.2 0 00-4.5 4.5L6 12.5" /><path d="M14 16.5l1.8 1.8a3.2 3.2 0 004.5-4.5L18 11.5" /><path d="M8.5 15.5l2-2M13.5 10.5l2-2M10 4V2.5M4 10H2.5M14 20v1.5M20 14h1.5" /></g>,
};

/** Round faction emblem. */
export function Emblem({ org, size = 22, ring }: { org: string | null | undefined; size?: number; ring?: boolean }) {
  if (!org || !ORG[org]) return <span className="emblem none" style={{ width: size, height: size }} />;
  return (
    <svg className={`emblem ${ring ? 'ring' : ''}`} width={size} height={size} viewBox="0 0 24 24" aria-label={ORG[org].name} role="img">
      <circle cx="12" cy="12" r="12" fill={orgColor(org)} />
      <circle cx="12" cy="12" r="11.2" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth=".8" />
      <g transform="translate(3.6 3.6) scale(.7)" fill="#fff">{GLYPH[org]}</g>
    </svg>
  );
}

/** Emblem plus readable name; replaces the old three-letter tag. */
export function FactionTag({ org, muted, full, onOpen, compact }: { org: string | null | undefined; muted?: string; full?: boolean; onOpen?: (o: OrgId) => void; compact?: boolean }) {
  if (!org || !ORG[org]) return <span className="faction-tag none">{muted ?? 'None'}</span>;
  if (compact) return <span className="faction-tag compact" style={{ ['--c' as string]: orgColor(org) }} title={ORG[org].name}><Emblem org={org} size={14} /><span>{nick(org)}</span></span>;
  const inner = <><Emblem org={org} size={15} /><span>{full ? ORG[org].name : nick(org)}</span></>;
  return onOpen
    ? <button className="faction-tag link" style={{ ['--c' as string]: orgColor(org) }} title={ORG[org].name} onClick={() => onOpen(org as OrgId)}>{inner}</button>
    : <span className="faction-tag" style={{ ['--c' as string]: orgColor(org) }} title={ORG[org].name}>{inner}</span>;
}

/** Who leads a faction: its human delegates, or the AI leader and temperament. */
export function leaderOf(view: View, org: string) {
  const ps = view.players.filter((p) => p.org === org);
  const ai = ps.find((p) => p.isAI);
  if (ai) return { text: ai.name, sub: ai.persona ? `AI ${STYLE[ai.persona] ?? ''}`.trim() : 'AI', ai: true };
  const humans = ps.filter((p) => !p.isAI);
  return { text: humans.map((p) => p.name).join(' & ') || 'Unclaimed', sub: humans.length ? 'Player' : '', ai: false };
}

/** How a faction stands towards you, from public relations and your own treaties. */
export function relationTo(view: View, org: string) {
  const me = view.you.org;
  if (!me || org === me) return null;
  const rel = view.world?.relations ?? [];
  if (rel.some((r) => r.kind === 'hostile' && ((r.a === me && r.b === org) || (r.b === me && r.a === org)))) return { text: 'Hostile', tone: 'bad' };
  const mine = (view.treaties ?? []).filter((t) => t.status === 'active' && t.parties.includes(me) && t.parties.includes(org as OrgId));
  if (mine.length) return { text: mine.length > 1 ? `${mine.length} treaties` : 'Treaty partner', tone: 'good' };
  const pending = (view.treaties ?? []).some((t) => t.status === 'proposed' && t.parties.includes(me) && t.parties.includes(org as OrgId));
  if (pending) return { text: 'Proposal open', tone: 'warn' };
  return { text: 'No treaty', tone: 'muted' };
}

/** Faction standings: emblem, name, leader, score and rank, ranked. */
export function FactionStandings({ view, onOpen }: { view: View; onOpen: (o: OrgId) => void }) {
  const race = view.standing?.race;
  if (!race?.length) return null;
  const top = Math.max(1, ...race.map((r) => r.score));
  const me = race.find((r) => r.me);
  const leader = race[0];
  const second = race[1];
  const gap = me && leader ? Math.round((leader.score - me.score) * 10) / 10 : null;
  return (
    <section className="standings" aria-label="Faction standings" data-guide="race">
      <div className="race-head">
        <span className="eyebrow">Standings</span>
        <span className="race-gap">
          {me?.org === leader.org ? <><b>You lead</b> by {Math.round((me.score - (second?.score ?? 0)) * 10) / 10}</> : <><b>{gap}</b> behind {nick(leader.org)}</>}
        </span>
      </div>
      {race.map((r, i) => {
        const L = leaderOf(view, r.org);
        const ctl = view.world?.orgs[r.org]?.controlled ?? 0;
        const isNet = ORG[r.org]?.kind === 'network';
        return (
          <button key={r.org} className={`standing-row ${r.me ? 'me' : ''} ${i === 0 ? 'first' : ''}`} style={{ ['--c' as string]: orgColor(r.org) }}
            onClick={() => onOpen(r.org)} title={`${ORG[r.org]?.name}: open the faction card`}>
            <span className="standing-emblem"><Emblem org={r.org} size={26} ring={r.me} /><i>{i + 1}</i></span>
            <span className="standing-name">
              <b>{nick(r.org)}{r.me ? <em> · you</em> : null}</b>
              <small>{L.text}{L.sub ? ` · ${L.sub}` : ''}</small>
              <span className="standing-track"><i style={{ width: `${(r.score / top) * 100}%` }} /></span>
            </span>
            <span className="standing-score"><b>{r.approx ? '≈' : ''}{Math.round(r.score)}</b><small>{isNet ? 'network' : `${ctl} region${ctl === 1 ? '' : 's'}`}</small></span>
          </button>
        );
      })}
    </section>
  );
}

/** Full faction cards (dock window). */
export function FactionsPanel({ view, focus, onFocusRegion }: { view: View; focus?: OrgId | null; onFocusRegion: (id: string) => void }) {
  const race = view.standing?.race ?? [];
  const order = race.length ? race.map((r) => r.org) : (Object.keys(ORG) as OrgId[]);
  const scoreOf = (o: string) => race.find((r) => r.org === o);
  return (
    <section className="panel factions-panel">
      <div className="eyebrow">The world's factions</div>
      <h3>Who you are up against</h3>
      {order.map((o, i) => {
        const meta = ORG[o];
        const L = leaderOf(view, o);
        const rel = relationTo(view, o);
        const wo = view.world?.orgs[o];
        const regions = view.world ? Object.values(view.world.regions).filter((r) => r.controller === o) : [];
        const puppets = view.world ? Object.values(view.world.regions).filter((r) => r.puppet === o) : [];
        const sc = scoreOf(o);
        return (
          <article key={o} className={`faction-card ${focus === o ? 'focus' : ''} ${o === view.you.org ? 'me' : ''}`} style={{ ['--c' as string]: meta.color }} id={`faction-${o}`}>
            <header>
              <Emblem org={o} size={44} ring={o === view.you.org} />
              <div>
                <b>{meta.name}</b>
                <small>{meta.kind === 'network' ? 'Clandestine network' : 'Alliance'} · {meta.tagline}</small>
              </div>
              {sc && <span className="faction-rank">#{i + 1}<small>{sc.approx ? '≈' : ''}{Math.round(sc.score)} pts</small></span>}
            </header>
            <div className="faction-meta">
              <span><small>Leader</small><b>{L.text}</b>{L.sub && <em>{L.sub}</em>}</span>
              {rel && <span><small>Towards you</small><b className={`tone-${rel.tone}`}>{rel.text}</b></span>}
              {wo && <span><small>Reputation</small><b>{wo.reputation}</b></span>}
              {meta.kind === 'alliance' && <span><small>Regions</small><b>{regions.length}</b></span>}
              {puppets.length > 0 && <span><small>Puppet regimes</small><b>{puppets.length}</b></span>}
            </div>
            {regions.length > 0 && (
              <div className="faction-regions">{regions.map((r) => <button key={r.id} className="chip link" onClick={() => onFocusRegion(r.id)}>★{r.value} {REGION_NAME(r.id)}</button>)}</div>
            )}
            <p className="small"><b>Edge:</b> {meta.bonus?.effect}</p>
            {wo?.objective && <p className="small muted"><b>Public goal:</b> {wo.objective.text} ({wo.objective.progress}%)</p>}
          </article>
        );
      })}
    </section>
  );
}

const REGION_NAME = (id: string) => REGION[id]?.name ?? id;

/** Emblem for use inside the map SVG (centre x, y; radius r in map units). */
export function MapEmblem({ org, x, y, r }: { org: string; x: number; y: number; r: number }) {
  const k = (2 * r) / 24;
  return (
    <g transform={`translate(${x - r} ${y - r}) scale(${k})`}>
      <circle cx="12" cy="12" r="12" fill={orgColor(org)} stroke="rgba(7,12,20,.9)" strokeWidth="1.5" />
      <g transform="translate(3.6 3.6) scale(.7)" fill="#fff">{GLYPH[org]}</g>
    </g>
  );
}
