import type { View } from './types';
import { ORG, orgColor } from './data';

const PART_LABELS: Record<string, string> = {
  control: 'Control', stability: 'Stability', influence: 'Influence', reputation: 'Reputation', reach: 'Reach',
  pressure: 'Pressure', collapse: 'Collapses', secrecy: 'Secrecy', objective: 'Objective', global: 'Global result',
  accords: 'Accords', breaches: 'Breaches',
};

export function Outcome({ view, leave }: { view: View; leave: () => void }) {
  const o = view.outcome!;
  const g = o.global;
  const headline = g.side === 'coalition' ? 'The alliances contained the crisis'
    : g.side === 'crisis' ? 'The crisis prevailed' : 'A fragile stalemate';
  return (
    <div className="outcome-backdrop" role="dialog" aria-modal="true" aria-labelledby="outcome-title">
      <div className="panel outcome">
        <div className="eyebrow">Match concluded · round {o.endedRound}</div>
        <h2 id="outcome-title">{headline}</h2>
        <p className="muted">{o.reason} Crisis index {g.index} · {g.collapsed} collapsed region{g.collapsed === 1 ? '' : 's'}.</p>
        <div className="winner-card" style={{ borderColor: orgColor(o.winner) }}>
          <small>Organisation victory</small>
          <b style={{ color: orgColor(o.winner) }}>{ORG[o.winner].name}</b>
          {o.coWinner && <span>Negotiated co-victory with <b style={{ color: orgColor(o.coWinner) }}>{ORG[o.coWinner].name}</b></span>}
        </div>
        <table className="score-table">
          <thead><tr><th>#</th><th>Organisation</th><th>Score</th><th>Breakdown</th></tr></thead>
          <tbody>
            {o.ranking.map((id, i) => (
              <tr key={id}>
                <td>{i + 1}</td>
                <td style={{ color: orgColor(id) }}><b>{id}</b></td>
                <td><b>{o.scores[id].total}</b></td>
                <td className="small">{Object.entries(o.scores[id].parts).filter(([, v]) => v !== 0).map(([k, v]) => `${PART_LABELS[k] ?? k} ${v > 0 ? '+' : ''}${v}`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="eyebrow">Individual objectives</div>
        <ul className="individuals">
          {o.individuals.map((p) => (
            <li key={p.playerId} className={p.completed ? 'done' : ''}>
              <b>{p.completed ? '✓' : '✗'} {p.name}</b> <span style={{ color: orgColor(p.org) }}>{p.org}</span>
              {p.doubleAgent && <em> double agent for {p.doubleAgent}{p.exposed ? ' (exposed)' : ''}</em>}
              <small>{p.objective}</small>
            </li>
          ))}
        </ul>
        <button className="primary" onClick={leave}>Return to start</button>
      </div>
    </div>
  );
}
