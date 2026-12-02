// Strategy at a glance: the score race, this cycle's missions, and live score feedback.
import { useEffect, useRef, useState } from 'react';
import type { View } from './types';
import { ORG, orgColor } from './data';
import { Icon } from './Icons';
import { sfx } from './sound';

const PART_LABEL: Record<string, string> = {
  control: 'Regions controlled', stability: 'Stability of your regions', influence: 'Countries aligned', reputation: 'Reputation',
  cure: 'Cure credit', global: 'World outcome', objective: 'Secret objective', missions: 'Missions', accords: 'Accords', breaches: 'Treaty breaches',
  spread: 'Strain reach', regions: 'Regions reached', cells: 'Cell network', collapse: 'Turmoil', secrecy: 'Secrecy', uncured: 'Uncured strain',
  puppets: 'Puppet regimes',
};
export const partLabel = (k: string) => PART_LABEL[k] ?? k;

/** Every organisation's score as a horizontal race. Rival networks only show a rough figure. */
export function RaceBar({ view }: { view: View }) {
  const race = view.standing?.race;
  if (!race?.length) return null;
  const top = Math.max(1, ...race.map((r) => r.score));
  const me = race.find((r) => r.me);
  const leader = race[0];
  const gap = me && leader ? Math.round((leader.score - me.score) * 10) / 10 : null;
  const second = race[1];
  return (
    <section className="race" aria-label="Score race" data-guide="race">
      <div className="race-head">
        <span className="eyebrow">The race</span>
        <span className="race-gap">
          {me?.org === leader.org
            ? <><b>You lead</b> by {Math.round((me.score - (second?.score ?? 0)) * 10) / 10}</>
            : <><b>{gap}</b> pts behind {leader.org}{leader.approx ? ' (est.)' : ''}</>}
        </span>
      </div>
      {race.map((r, i) => (
        <div key={r.org} className={`race-row ${r.me ? 'me' : ''}`} title={`${ORG[r.org]?.name}: ${r.approx ? '≈' : ''}${r.score} points`}>
          <span className="race-pos">{i + 1}</span>
          <b style={{ color: orgColor(r.org) }}>{r.org}</b>
          <span className="race-track"><i style={{ width: `${(r.score / top) * 100}%`, background: orgColor(r.org) }} /></span>
          <em>{r.approx ? '≈' : ''}{Math.round(r.score)}</em>
        </div>
      ))}
    </section>
  );
}

/** This cycle's missions with live check marks. */
export function MissionCards({ view, onFocus }: { view: View; onFocus: (region: string) => void }) {
  const ms = view.missions ?? [];
  if (!ms.length || view.phase === 'finished') return null;
  return (
    <section className="missions" data-guide="missions">
      <div className="eyebrow">Missions · cycle {view.round}</div>
      {ms.map((m) => (
        <button key={m.id} className={`mission ${m.status} ${m.met && m.status === 'open' ? 'met' : ''}`} disabled={!m.region} onClick={() => m.region && onFocus(m.region)}>
          <span className="mission-check">{m.status === 'done' ? <Icon name="check" size={13} /> : m.status === 'failed' ? <Icon name="x" size={12} /> : m.met ? <Icon name="check" size={13} /> : null}</span>
          <span className="mission-text">{m.text}{m.met && m.status === 'open' ? <small>On track: hold it until the cycle ends</small> : null}</span>
          <em>+{m.points}</em>
        </button>
      ))}
      <p className="small muted">Missions add up to 15 points. New ones every cycle.</p>
    </section>
  );
}

/** Floating "+2.4" next to the score whenever it moves; mission completions get a banner. */
export function ScorePop({ view }: { view: View }) {
  const score = view.standing?.score ?? null;
  const prev = useRef<number | null>(score);
  const [pops, setPops] = useState<{ id: number; v: number }[]>([]);
  useEffect(() => {
    if (score == null) return;
    const d = prev.current == null ? 0 : Math.round((score - prev.current) * 10) / 10;
    prev.current = score;
    if (Math.abs(d) < 0.5) return;
    const id = Date.now() + Math.random();
    setPops((p) => [...p.slice(-3), { id, v: d }]);
    setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 2200);
  }, [score]);
  const log = view.missionLog ?? [];
  const seen = useRef(log.length ? log[log.length - 1].at : 0);
  const [done, setDone] = useState<{ text: string; points: number } | null>(null);
  useEffect(() => {
    const fresh = log.filter((x) => x.at > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].at;
    const last = fresh[fresh.length - 1];
    setDone({ text: last.text, points: last.points });
    sfx('win');
    const t = setTimeout(() => setDone(null), 3600);
    return () => clearTimeout(t);
  }, [log]);
  return (
    <>
      <span className="score-pops" aria-hidden>
        {pops.map((p) => <i key={p.id} className={p.v > 0 ? 'up' : 'down'}>{p.v > 0 ? '+' : ''}{p.v}</i>)}
      </span>
      {done && <div className="mission-toast" role="status"><Icon name="check" /> <span><b>Mission complete</b>{done.text}</span><em>+{done.points}</em></div>}
    </>
  );
}

/** Why the score moved last cycle. */
export function CycleWhy({ view }: { view: View }) {
  const lc = view.standing?.lastCycle;
  if (!lc) return null;
  const parts = Object.entries(lc.parts).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
  return (
    <div className="cycle-why">
      <b>Cycle {lc.round}: {lc.delta >= 0 ? '+' : ''}{lc.delta} points</b>
      {parts.length ? parts.map(([k, v]) => <span key={k} className={v >= 0 ? 'up' : 'down'}>{v >= 0 ? '+' : ''}{v} {partLabel(k).toLowerCase()}</span>)
        : <span className="muted">No change.</span>}
    </div>
  );
}
