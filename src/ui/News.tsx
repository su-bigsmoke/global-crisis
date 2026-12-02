// The news layer: a breaking-news bar that interrupts with big headlines, a scrolling ticker of recent
// headlines (click one to jump the map there), and the world-event card with its decision or vote.
import { useEffect, useRef, useState } from 'react';
import type { Act } from './App';
import type { GameEvent, View, WorldEvent } from './types';
import { COUNTRY, ORG, REGION, orgColor } from './data';
import { Icon } from './Icons';
import { gameNow, useNow } from './clock';
import { sfx } from './sound';
import { named, nick } from './Factions';

const NEWS_KINDS = ['major', 'outbreak', 'global', 'epoch', 'flashpoint', 'world'];
const LABEL: Record<string, string> = { major: 'WORLD', outbreak: 'OUTBREAK', global: 'GLOBAL', epoch: 'ERA', flashpoint: 'CRISIS', world: 'EVENT', info: 'WIRE' };

export const headlineOf = (e: GameEvent) => named(e.headline ?? e.text);
const placeOf = (e: GameEvent) => e.region ?? (e.country ? COUNTRY[e.country]?.region : null) ?? null;

/** News bar across the top of the map. Breaking stories take over for a few seconds. */
export function HeadlineBar({ events, onJump }: { events: GameEvent[]; onJump: (region: string) => void }) {
  const items = events.filter((e) => NEWS_KINDS.includes(e.kind) || e.headline).slice(-8).reverse();
  const [breaking, setBreaking] = useState<GameEvent | null>(null);
  const seen = useRef<number>(events.length ? events[events.length - 1].at : 0);
  useEffect(() => {
    const fresh = events.filter((e) => e.at > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].at;
    const big = fresh.filter((e) => e.breaking).pop();
    if (!big) return;
    setBreaking(big);
    sfx('breaking');
    const t = setTimeout(() => setBreaking(null), 7000);
    return () => clearTimeout(t);
  }, [events]);
  if (!items.length && !breaking) return null;
  if (breaking) {
    const where = placeOf(breaking);
    return (
      <button className={`newsbar breaking ${breaking.kind}`} onClick={() => { if (where) onJump(where); setBreaking(null); }} key={breaking.at}>
        <span className="news-flag"><i /> BREAKING</span>
        <span className="news-head">{headlineOf(breaking)}</span>
        {where && <span className="news-where">{REGION[where]?.name} <Icon name="chevron" size={12} /></span>}
      </button>
    );
  }
  return (
    <div className="newsbar" aria-label="Latest headlines">
      <span className="news-flag live"><i /> LIVE</span>
      <div className="news-window">
        <div className="news-track" key={items[0]?.at}>
          {[...items, ...items].map((e, i) => {
            const where = placeOf(e);
            return (
              <button key={i} className={`news-item ${e.kind}`} disabled={!where} onClick={() => where && onJump(where)} tabIndex={i < items.length ? 0 : -1}>
                <em>{LABEL[e.kind] ?? 'WIRE'}</em>{headlineOf(e)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const ART: Record<string, { icon: string; color: string; glyph: string }> = {
  festival: { icon: 'radio', color: '#ff5ad1', glyph: '♫' },
  blast: { icon: 'alert', color: '#ff5a3c', glyph: '✸' },
  summit: { icon: 'handshake', color: '#6fb3ff', glyph: '⚖' },
  coup: { icon: 'lock', color: '#b36bff', glyph: '♛' },
  flare: { icon: 'bolt', color: '#ffd23c', glyph: '☀' },
  crash: { icon: 'pulse', color: '#ff4d6a', glyph: '↘' },
  rumour: { icon: 'flask', color: '#5ae0b8', glyph: '✚' },
  parade: { icon: 'flag', color: '#e0a23c', glyph: '★' },
  oil: { icon: 'globe', color: '#f0c05a', glyph: '♦' },
  sleep: { icon: 'clock', color: '#9aa8c0', glyph: 'z' },
  migration: { icon: 'route', color: '#ff9a5a', glyph: '➜' },
};
export const eventArt = (art: string) => ART[art] ?? ART.summit;

/** Full-screen card for a world event. Collapses to a chip; reopens on click. */
export function WorldEventCard({ view, act, onJump }: { view: View; act: Act; onJump: (region: string) => void }) {
  const now = useNow(250);
  const list = view.worldEvents ?? [];
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const announced = useRef<Set<string>>(new Set(list.map((e) => e.id)));
  useEffect(() => {
    for (const e of list) {
      if (announced.current.has(e.id)) continue;
      announced.current.add(e.id);
      sfx(e.art === 'blast' ? 'blast' : 'event');
    }
  }, [list]);
  const current = list.filter((e) => e.status === 'open' || (now - (e.resolvedAt ?? e.createdAt)) < 9000).slice(-1)[0] as WorldEvent | undefined;
  if (!current) return null;
  const a = eventArt(current.art);
  if (hidden[current.id]) {
    return (
      <button className="event-chip" style={{ ['--ev' as string]: a.color }} onClick={() => setHidden((h) => ({ ...h, [current.id]: false }))}>
        <b>{a.glyph}</b> {current.title}{current.canDecide ? ' · your decision' : current.status === 'open' ? ' · deciding…' : ''}
      </button>
    );
  }
  const t = gameNow(view, now);
  const left = Math.max(0, Math.ceil((current.endsAt - t) / 1000));
  const total = Math.max(1, current.endsAt - current.createdAt);
  const deciderText = current.decider === 'vote' ? `Every delegation votes · ${Object.values(current.tally ?? {}).reduce((s, x) => s + x, 0)}/${current.voters} voted`
    : current.decider === 'none' ? 'Breaking news' : `${nick(current.org)} decides`;
  const chosen = current.options.find((o) => o.id === current.choice);
  return (
    <div className="event-veil" onClick={(e) => { if (e.target === e.currentTarget) setHidden((h) => ({ ...h, [current.id]: true })); }}>
      <div className={`event-card art-${current.art}`} style={{ ['--ev' as string]: a.color }} role="dialog" aria-label={current.title}>
        <div className="event-art" aria-hidden><span>{a.glyph}</span><i /><i /><i /></div>
        <div className="event-body">
          <div className="eyebrow">World event · {deciderText}</div>
          <h2>{current.headline}</h2>
          <p>{named(current.text)}</p>
          {current.status === 'open' && current.options.length > 0 && (
            <div className="event-options">
              {current.options.map((o) => {
                const votes = current.tally?.[o.id] ?? 0;
                return (
                  <button key={o.id} className={`event-option ${current.myVote === o.id ? 'mine' : ''}`} disabled={!current.canDecide}
                    onClick={() => { sfx('click'); act('decide', { id: current.id, option: o.id }); }}>
                    <b>{o.label}</b>{o.hint && <small>{o.hint}</small>}
                    {current.tally && <em>{votes} vote{votes === 1 ? '' : 's'}</em>}
                  </button>
                );
              })}
            </div>
          )}
          {current.status === 'open' && !current.canDecide && (
            <p className="small muted">{current.myVote ? 'Vote cast. Waiting for the others…' : current.decider === 'vote' ? '' : `Waiting for ${nick(current.org)} to decide.`}</p>
          )}
          {current.status === 'resolved' && chosen && <p className="event-result"><Icon name="check" /> {current.decider === 'vote' ? 'The summit chose' : `${nick(current.org)} chose`}: <b>{chosen.label}</b>{current.outcome ? ` — ${current.outcome}` : ''}</p>}
          {current.status === 'resolved' && !chosen && current.outcome && <p className="event-result">{current.outcome}</p>}
          <div className="event-actions">
            {current.region && <button className="secondary" onClick={() => { onJump(current.region!); setHidden((h) => ({ ...h, [current.id]: true })); }}><Icon name="target" /> Show on map</button>}
            <button className="ghost" onClick={() => setHidden((h) => ({ ...h, [current.id]: true }))}>{current.status === 'open' && current.canDecide ? 'Decide later' : 'Close'}</button>
            {current.status === 'open' && <span className="event-timer">{left}s<i style={{ width: `${Math.max(0, (current.endsAt - t) / total) * 100}%`, background: orgColor(current.org) ?? a.color }} /></span>}
          </div>
        </div>
      </div>
    </div>
  );
}
