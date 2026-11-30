import { useMemo, useState } from 'react';
import type { Act } from './App';
import type { OrgId, Selection, Treaty, View } from './types';
import { COUNTRY, ORG, ORGS, REGION, REGIONS, ROUTES, flag, orgColor } from './data';
import { Icon } from './Icons';
import { ACTIONS, TREATY_KINDS, TREATY_MAX_DURATION, RECOVERY } from '../../shared/rules.js';

type ActionDef = { side: string; ap: number; funds: number; target: string; label: string; help: string; doubleAgentOnly?: boolean };
const ACTION_DEFS = ACTIONS as Record<string, ActionDef>;
const KINDS = TREATY_KINDS as Record<string, { label: string; help: string }>;
const ALL_ORGS = ORGS.map((o) => o.id) as OrgId[];
const ALLIANCE_IDS: OrgId[] = ['WATO', 'EAC', 'SCC', 'CEC'];

function Meter({ label, value, tone, hint }: { label: string; value: number; tone?: 'danger' | 'good' | 'info'; hint?: string }) {
  return (
    <div className="meter" title={hint}>
      <div><span>{label}</span><b>{value}</b></div>
      <div className="meter-track"><i className={tone ? `${tone}-fill` : ''} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

const OrgTag = ({ id, muted }: { id: string | null; muted?: string }) => (id
  ? <span className="org-tag" style={{ ['--c' as string]: orgColor(id) }}>{id}</span>
  : <span className="org-tag none">{muted ?? 'None'}</span>);

function fundsCost(view: View, action: string) {
  const d = ACTION_DEFS[action];
  const org = view.you.org!;
  let c = d.funds;
  if (action === 'develop' && org === 'EAC') c -= 1;
  if (action === 'organise' && view.epoch === 1) c = 0;
  if ((action === 'aid' || action === 'recover') && view.world?.orgs[org].emergency) c = 0;
  return Math.max(0, c);
}

function ActionList({ view, targetType, target, act }: { view: View; targetType: string; target: string | null; act: Act }) {
  const org = view.you.org!;
  const side = ORG[org]?.kind;
  const apLeft = view.you.ap - view.you.apUsed;
  const reserved = (view.orders ?? []).reduce((s, o) => s + o.funds, 0);
  const funds = (view.world?.orgs[org].funds ?? 0) - reserved;
  const list = Object.entries(ACTION_DEFS).filter(([, d]) => d.side === side && d.target === targetType
    && (!d.doubleAgentOnly || view.you.doubleAgent));
  if (!list.length) return null;
  const queued = (view.orders ?? []).filter((o) => o.target === target);
  return (
    <div className="actions">
      <div className="eyebrow">Available actions</div>
      {queued.length > 0 && <p className="small muted">Queued here: {queued.map((o) => ACTION_DEFS[o.action]?.label).join(', ')}</p>}
      {list.map(([id, d]) => {
        const cost = fundsCost(view, id);
        const blocked = view.phase !== 'orders' ? (view.phase === 'summit' ? 'Orders open after the summit' : 'Match over')
          : apLeft < d.ap ? 'Not enough action points' : funds < cost ? 'Not enough funds' : '';
        return (
          <div key={id} className="action-row">
            <div><b>{d.label}</b><small>{d.help}</small></div>
            <button className="secondary" disabled={!!blocked} title={blocked || undefined}
              onClick={() => act('order', { action: id, target })}>
              {d.ap} AP{cost ? ` · ${cost} F` : ''}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ================================================================== situation / inspector
export function SituationPanel({ view, selection, act, onSelect, focusRegion }: {
  view: View; selection: Selection; act: Act; onSelect: (s: Selection) => void; focusRegion: (id: string) => void;
}) {
  const w = view.world!;
  if (!selection) {
    const ranked = Object.values(w.regions).sort((a, b) => b.pressure - a.pressure);
    return (
      <section className="panel inspector">
        <div className="eyebrow">Global situation</div>
        <h3>Strategic regions</h3>
        <p className="small muted">Select a country on the map, or a region below. Double-click the map to zoom; drag to pan.</p>
        <table className="region-table">
          <thead><tr><th>Region</th><th>Control</th><th title="Stability">Stab.</th><th title="Abstract threat pressure">Press.</th></tr></thead>
          <tbody>
            {ranked.map((r) => (
              <tr key={r.id} onClick={() => focusRegion(r.id)} className={r.collapsed ? 'collapsed' : ''}>
                <td>{REGION[r.id].name}</td>
                <td>{r.controller ? <OrgTag id={r.controller} /> : r.contested ? <span className="org-tag none">Contested</span> : <OrgTag id={null} muted="—" />}</td>
                <td>{r.stability}</td>
                <td className={r.pressure >= 60 ? 'bad' : ''}>{r.pressure}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  }

  if (selection.type === 'country') {
    const c = COUNTRY[selection.id];
    const al = w.alignment[c.id];
    const inf = w.influence[c.id];
    return (
      <section className="panel inspector">
        <div className="eyebrow">Country</div>
        <h3><span className="flag">{flag(c.iso2)}</span> {c.name}</h3>
        {c.formalName && c.formalName !== c.name && <p className="small muted">{c.formalName}</p>}
        <div className="chips">
          <span className="chip">{c.iso2 ?? c.id}{c.iso3 ? ` · ${c.iso3}` : ''}</span>
          <span className="chip">{c.status.replace('_', ' ')}</span>
          {c.region && <button className="chip link" onClick={() => focusRegion(c.region!)}>{REGION[c.region].name}</button>}
        </div>
        {!c.playable && (
          <p className="small muted">This territory is shown for geographic reference. It is neutral and cannot be owned in this version; the game takes no position on sovereignty.</p>
        )}
        {c.playable && (
          <>
            <div className="kv"><span>Political alignment</span>{al?.alliance ? <OrgTag id={al.alliance} /> : al?.contested ? <span className="org-tag none">Contested {al.between?.join(' / ')}</span> : <span className="org-tag none">Neutral</span>}</div>
            <div className="kv"><span>Economic weight</span><b>{'●'.repeat(c.economicWeight)}{'○'.repeat(5 - c.economicWeight)}</b></div>
            <div className="kv"><span>Population</span><b>{c.population >= 1e6 ? `${(c.population / 1e6).toFixed(1)} M` : c.population.toLocaleString()}</b></div>
            <div className="kv"><span>Regional stability</span><b>{c.region ? w.regions[c.region].stability : '—'}</b></div>
            <div className="eyebrow">Alliance influence</div>
            {ALLIANCE_IDS.map((a) => (
              <div key={a} className="influence-row">
                <span style={{ color: orgColor(a) }}>{a}</span>
                <div className="meter-track"><i style={{ width: `${inf?.[a] ?? 0}%`, background: orgColor(a) }} /></div>
                <b>{inf?.[a] ?? 0}</b>
              </div>
            ))}
            <ActionList view={view} targetType="country" target={c.id} act={act} />
          </>
        )}
      </section>
    );
  }

  const meta = REGION[selection.id];
  const r = w.regions[selection.id];
  const routes = ROUTES.filter((rt) => rt.regions.includes(r.id));
  const shares = Object.entries(r.controlShare).sort((a, b) => b[1] - a[1]);
  const total = shares.reduce((s, [, v]) => s + v, 0) || 1;
  return (
    <section className="panel inspector">
      <div className="eyebrow">Strategic region · {meta.id}</div>
      <h3>{meta.name}</h3>
      <p className="small muted">{meta.coverage}</p>
      <div className="kv"><span>Control</span>{r.controller ? <OrgTag id={r.controller} /> : <span className="org-tag none">{r.contested ? 'Contested' : 'Uncontrolled'}</span>}</div>
      <div className="share-bar" aria-label="Control shares">
        {shares.map(([a, v]) => <i key={a} title={`${a} ${v}%`} style={{ width: `${(100 * v) / total}%`, background: orgColor(a) }} />)}
      </div>
      {r.collapsed && (
        <p className="secret-banner bad"><Icon name="alert" /> Collapsed — emergency administration. Recovery {r.recovery}/{RECOVERY.progress}; needs stability {RECOVERY.stability}+ and pressure {RECOVERY.pressure} or less.</p>
      )}
      <Meter label="Stability" value={r.stability} tone="good" />
      <Meter label="Threat pressure (abstract)" value={r.pressure} tone="danger" />
      <Meter label="Infrastructure" value={r.infra} tone="info" />
      <Meter label="Public confidence" value={r.confidence} />
      {ORG[view.you.org!]?.kind === 'alliance' && <Meter label="Your intelligence coverage" value={r.intel} tone="info" hint="At 50+ you can see network cells here" />}
      <div className="kv"><span>Network cells</span><b>{r.cells
        ? Object.entries(r.cells).filter(([, n]) => (n ?? 0) > 0).map(([n, k]) => `${n} ${k}`).join(' · ') || 'None detected'
        : 'Unknown — investigate'}</b></div>
      <div className="kv"><span>Economic value</span><b>{r.value}/10</b></div>
      <p className="small"><b>Economy:</b> {meta.economy}</p>
      {routes.length > 0 && <p className="small"><b>Trade routes:</b> {routes.map((x) => x.name).join(', ')}</p>}
      <div className="eyebrow">Neighbouring regions</div>
      <div className="chips">{meta.adjacent.map((id) => <button key={id} className="chip link" onClick={() => focusRegion(id)}>{REGION[id].name}</button>)}</div>
      <div className="eyebrow">Countries ({meta.members.length})</div>
      <ul className="country-list">
        {meta.members.map((id) => {
          const al = w.alignment[id];
          return (
            <li key={id}><button onClick={() => onSelect({ type: 'country', id })}>
              <span>{flag(COUNTRY[id].iso2)} {COUNTRY[id].name}</span>
              {al?.alliance ? <OrgTag id={al.alliance} /> : <span className="org-tag none">{al?.contested ? 'contested' : 'neutral'}</span>}
            </button></li>
          );
        })}
      </ul>
      <ActionList view={view} targetType="region" target={r.id} act={act} />
    </section>
  );
}

// ================================================================== diplomacy
const pair = (a: string, b: string) => `pair:${[a, b].sort().join('|')}`;

function TreatyRow({ t, view, act }: { t: Treaty; view: View; act: Act }) {
  const me = view.you.org!;
  const left = t.endRound != null ? t.endRound - view.round + 1 : null;
  return (
    <div className={`treaty-row ${t.status}`}>
      <div>
        <b><OrgTag id={t.parties[0]} /> ⇄ <OrgTag id={t.parties[1]} /></b>
        <small>{KINDS[t.kind]?.label} · {t.visibility === 'secret' ? 'secret' : 'public'}{t.leaked ? ' (leaked)' : ''}{t.known ? ' · uncovered by your agents' : ''}
          {' · '}{t.status}{t.status === 'active' && left != null ? `, ${left} round${left === 1 ? '' : 's'} left` : ''}
          {t.kind === 'resource-exchange' ? ` · ${t.parties[0]} pays ${t.transfer[t.parties[0]]}, ${t.parties[1]} pays ${t.transfer[t.parties[1]]} per round` : ''}
          {t.breachedBy ? ` · broken by ${t.breachedBy}` : ''}</small>
        {t.terms && <small className="terms">“{t.terms}”</small>}
      </div>
      <span className="treaty-buttons">
        {t.status === 'proposed' && t.parties[1] === me && <>
          <button onClick={() => act('respond', { id: t.id, accept: true })} aria-label="Accept"><Icon name="check" /></button>
          <button onClick={() => act('respond', { id: t.id, accept: false })} aria-label="Reject"><Icon name="x" /></button>
        </>}
        {t.status === 'active' && t.parties.includes(me) && (
          <button className="ghost small" onClick={() => { if (confirm('Denounce this treaty? Your reputation drops by 8.')) act('denounce', { id: t.id }); }}>Denounce</button>
        )}
      </span>
    </div>
  );
}

export function DiplomacyPanel({ view, act }: { view: View; act: Act }) {
  const me = view.you.org!;
  const others = ALL_ORGS.filter((o) => o !== me);
  const [to, setTo] = useState<OrgId>(others[0]);
  const [kind, setKind] = useState('non-aggression');
  const [duration, setDuration] = useState(3);
  const [visibility, setVisibility] = useState<'public' | 'secret'>('public');
  const [terms, setTerms] = useState('');
  const [give, setGive] = useState(2);
  const [receive, setReceive] = useState(2);
  const [channel, setChannel] = useState('global');
  const [text, setText] = useState('');
  const treaties = view.treaties ?? [];
  const open = treaties.filter((t) => t.status === 'proposed');
  const active = treaties.filter((t) => t.status === 'active');
  const past = treaties.filter((t) => !['proposed', 'active'].includes(t.status)).slice(-8).reverse();
  const channels = useMemo(() => [
    { id: 'global', label: 'Global' },
    { id: `org:${me}`, label: `${me} only` },
    ...others.map((o) => ({ id: pair(me, o), label: `${me} ⇄ ${o}` })),
  ], [me, others]);
  const msgs = view.messages.filter((m) => m.channel === channel).slice(-60);
  const unread = (id: string) => view.messages.filter((m) => m.channel === id && m.round === view.round && m.from !== view.you.id).length;

  const propose = async () => {
    const r = await act('propose', { to, kind, duration, visibility, terms, give, receive });
    if (r.ok) setTerms('');
  };
  const send = async () => {
    if (!text.trim()) return;
    const r = await act('chat', { channel, text });
    if (r.ok) setText('');
  };

  return (
    <section className="panel diplomacy">
      <div className="eyebrow">International relations</div>
      <h3>Negotiations</h3>
      {view.phase === 'summit' && <p className="secret-banner"><Icon name="handshake" /> Summit in session: treaties signed now give both parties +2 reputation.</p>}
      {open.length > 0 && <><div className="eyebrow">Open proposals</div>{open.map((t) => <TreatyRow key={t.id} t={t} view={view} act={act} />)}</>}
      <div className="eyebrow">Active agreements</div>
      {active.length ? active.map((t) => <TreatyRow key={t.id} t={t} view={view} act={act} />) : <p className="small muted">No active agreements visible to you.</p>}

      <details className="compose" open={!active.length}>
        <summary>Propose an agreement</summary>
        <div className="field-row">
          <div className="field"><label>With</label>
            <select value={to} onChange={(e) => setTo(e.target.value as OrgId)}>{others.map((o) => <option key={o} value={o} title={ORG[o].name}>{o}</option>)}</select></div>
          <div className="field"><label>Type</label>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        </div>
        <p className="small muted">{KINDS[kind]?.help}</p>
        <div className="field-row">
          <div className="field"><label>Duration</label>
            <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{Array.from({ length: TREATY_MAX_DURATION }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d} round{d > 1 ? 's' : ''}</option>)}</select></div>
          <div className="field"><label>Visibility</label>
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'secret')}><option value="public">Public</option><option value="secret">Secret</option></select></div>
        </div>
        {kind === 'resource-exchange' && (
          <div className="field-row">
            <div className="field"><label>You pay / round</label><input type="number" min={0} max={5} value={give} onChange={(e) => setGive(Number(e.target.value))} /></div>
            <div className="field"><label>They pay / round</label><input type="number" min={0} max={5} value={receive} onChange={(e) => setReceive(Number(e.target.value))} /></div>
          </div>
        )}
        <div className="field"><label>Terms (shown to both parties)</label><input value={terms} maxLength={240} onChange={(e) => setTerms(e.target.value)} placeholder="e.g. Neither side operates in Southeast Asia" /></div>
        {visibility === 'secret' && <p className="small muted">Secret agreements can leak each round; collusion between an alliance and a network costs the alliance reputation when exposed.</p>}
        <button className="secondary wide" onClick={propose}>Send proposal <Icon name="send" /></button>
      </details>

      <div className="eyebrow">Channels</div>
      <div className="channel-tabs">
        {channels.map((c) => (
          <button key={c.id} className={channel === c.id ? 'active' : ''} onClick={() => setChannel(c.id)}>
            {c.label}{unread(c.id) > 0 && channel !== c.id ? <i className="badge">{unread(c.id)}</i> : null}
          </button>
        ))}
      </div>
      <div className="chat-feed" aria-live="polite">
        {msgs.length ? msgs.map((m) => (
          <div key={m.id} className="chat-message"><b>{m.name} <OrgTag id={m.org} muted="—" /></b><p>{m.text}</p></div>
        )) : <p className="small muted">{channel === 'global' ? 'Everyone sees this channel.' : channel.startsWith('org:') ? 'Only your organisation sees this channel.' : 'Only the two organisations see this channel.'}</p>}
      </div>
      <div className="chat-compose">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Message…" maxLength={400} />
        <button onClick={send} aria-label="Send"><Icon name="send" /></button>
      </div>

      {past.length > 0 && <><div className="eyebrow">History</div>{past.map((t) => <TreatyRow key={t.id} t={t} view={view} act={act} />)}</>}
      <div className="eyebrow">Public relations</div>
      <ul className="relations">
        {(view.world?.relations ?? []).map((r, i) => (
          <li key={i}><OrgTag id={r.a} /> {r.kind === 'hostile' ? '✕' : '⇄'} <OrgTag id={r.b} /> <small>{r.kind === 'hostile' ? `hostile since round ${r.round}` : KINDS[r.kind]?.label}</small></li>
        ))}
        {!(view.world?.relations ?? []).length && <li className="small muted">No public agreements or hostilities yet.</li>}
      </ul>
    </section>
  );
}

// ================================================================== intelligence
export function IntelligencePanel({ view, focusRegion }: { view: View; focusRegion: (id: string) => void }) {
  const w = view.world!;
  const me = view.you.org!;
  const isNet = ORG[me]?.kind === 'network';
  const reports = (view.reports ?? []).slice().reverse();
  const byRound: Record<number, string[]> = {};
  for (const r of reports) (byRound[r.round] ||= []).push(r.text);
  const detected = Object.values(w.regions).filter((r) => r.cells && Object.entries(r.cells).some(([n, k]) => n !== me && (k ?? 0) > 0));
  const coverage = Object.values(w.regions).filter((r) => r.intel > 0).sort((a, b) => b.intel - a.intel);
  const known = (view.treaties ?? []).filter((t) => t.known);
  return (
    <section className="panel">
      <div className="eyebrow">Intelligence</div>
      <h3>Situation reports</h3>
      {Object.keys(byRound).length === 0 && <p className="small muted">Reports arrive after each round resolves.</p>}
      {Object.entries(byRound).sort((a, b) => Number(b[0]) - Number(a[0])).slice(0, 4).map(([round, lines]) => (
        <div key={round} className="report"><b>Round {round}</b>{lines.map((l, i) => <p key={i}>{l}</p>)}</div>
      ))}
      <div className="eyebrow">{isNet ? 'Other networks near your cells' : 'Detected network activity'}</div>
      {detected.length ? (
        <ul className="region-list">{detected.map((r) => (
          <li key={r.id}><button onClick={() => focusRegion(r.id)}><span>{REGION[r.id].name}</span>
            <span>{Object.entries(r.cells!).filter(([n, k]) => n !== me && (k ?? 0) > 0).map(([n, k]) => <OrgTag key={n} id={`${n}`} muted={`${k}`} />)}
              {Object.entries(r.cells!).filter(([n, k]) => n !== me && (k ?? 0) > 0).map(([n, k]) => <small key={`${n}k`}> {k}</small>)}</span></button></li>
        ))}</ul>
      ) : <p className="small muted">{isNet ? 'No rival cells share your regions.' : 'Investigate regions to 50+ coverage to see network cells.'}</p>}
      {!isNet && (
        <>
          <div className="eyebrow">Your coverage</div>
          <ul className="region-list">{coverage.slice(0, 10).map((r) => (
            <li key={r.id}><button onClick={() => focusRegion(r.id)}><span>{REGION[r.id].name}</span><b>{r.intel}</b></button></li>
          ))}{!coverage.length && <li className="small muted">No coverage yet.</li>}</ul>
        </>
      )}
      {known.length > 0 && <><div className="eyebrow">Secrets uncovered</div>{known.map((t) => (
        <p key={t.id} className="small"><OrgTag id={t.parties[0]} /> ⇄ <OrgTag id={t.parties[1]} /> {KINDS[t.kind]?.label} ({t.status})</p>
      ))}</>}
    </section>
  );
}

// ================================================================== operations
export function OperationsPanel({ view, act }: { view: View; act: Act }) {
  const me = view.you.org!;
  const orders = view.orders ?? [];
  const mine = orders.filter((o) => o.playerId === view.you.id);
  const team = orders.filter((o) => o.playerId !== view.you.id);
  const teammates = view.players.filter((p) => p.org === me && p.id !== view.you.id && !p.isAI && !p.exposed);
  const targetName = (o: { action: string; target: string | null }) => {
    const t = ACTION_DEFS[o.action]?.target;
    if (!o.target) return '';
    if (t === 'region') return REGION[o.target]?.name;
    if (t === 'country') return COUNTRY[o.target]?.name;
    if (t === 'player') return view.players.find((p) => p.id === o.target)?.name;
    return o.target;
  };
  const isAlliance = ORG[me]?.kind === 'alliance';
  return (
    <section className="panel">
      <div className="eyebrow">Operations · round {view.round}</div>
      <h3>Your orders</h3>
      <p className="small muted">Orders are secret and resolve simultaneously when the timer ends or everyone is ready. You can cancel until then.</p>
      {mine.length ? mine.map((o) => (
        <div key={o.id} className="order-row">
          <span><b>{ACTION_DEFS[o.action]?.label}</b> <small>{targetName(o)}</small></span>
          <span className="muted small">{o.ap} AP{o.funds ? ` · ${o.funds} F` : ''}</span>
          {view.phase === 'orders' && <button className="ghost small" onClick={() => act('cancelOrder', { id: o.id })}>Cancel</button>}
        </div>
      )) : <p className="small muted">No orders yet. Select a region or country on the map to act.</p>}
      {team.length > 0 && <>
        <div className="eyebrow">Teammates' orders</div>
        {team.map((o) => <div key={o.id} className="order-row"><span><b>{ACTION_DEFS[o.action]?.label}</b> <small>{targetName(o)}</small></span></div>)}
      </>}
      <ActionList view={view} targetType="none" target={null} act={act} />
      {!isAlliance && (
        <div className="actions">
          <div className="eyebrow">Infiltrate an alliance</div>
          <div className="chips">{ALLIANCE_IDS.map((a) => (
            <button key={a} className="chip link" disabled={view.phase !== 'orders'} onClick={() => act('order', { action: 'infiltrate', target: a })}>{a} · 1 AP · 1 F</button>
          ))}</div>
        </div>
      )}
      {isAlliance && teammates.length > 0 && (
        <div className="actions">
          <div className="eyebrow">Internal investigation</div>
          <p className="small muted">{ACTION_DEFS.accuse.help}</p>
          <div className="chips">{teammates.map((p) => (
            <button key={p.id} className="chip link" disabled={view.phase !== 'orders'} onClick={() => { if (confirm(`Accuse ${p.name} of working for a network?`)) act('order', { action: 'accuse', target: p.id }); }}>Accuse {p.name}</button>
          ))}</div>
        </div>
      )}
    </section>
  );
}

// ================================================================== objectives
export function ObjectivesPanel({ view }: { view: View }) {
  const w = view.world!;
  const o = view.you.objective;
  return (
    <section className="panel">
      <div className="eyebrow">Objectives</div>
      <h3>Your secret objective</h3>
      <div className={`objective-card ${view.you.doubleAgent ? 'agent' : ''}`}>
        {view.you.doubleAgent && <b><Icon name="lock" /> Double agent for {view.you.doubleAgent.network}</b>}
        <p>{o?.text ?? 'No personal objective.'}</p>
        <small className="muted">Personal objectives decide individual victory and stay hidden from other players until the end.</small>
      </div>
      <div className="eyebrow">Organisation objectives (public)</div>
      {ORGS.map((org) => (
        <div key={org.id} className="objective-row">
          <div className="kv"><OrgTag id={org.id} /><b>{w.orgs[org.id].objective.progress}%</b></div>
          <small>{w.orgs[org.id].objective.text}</small>
          <div className="meter-track"><i style={{ width: `${w.orgs[org.id].objective.progress}%`, background: org.color }} /></div>
        </div>
      ))}
      <div className="eyebrow">How the match is won</div>
      <ul className="small rules-list">
        <li><b>Global:</b> alliances contain the crisis (index ≤ 40 with the countermeasure, or ≤ 32), the crisis prevails (index ≥ 55 or 5 collapsed regions; 8 collapses end the match at once), otherwise stalemate.</li>
        <li><b>Organisation:</b> one winner by score — control or reach, stability or pressure, influence, reputation or secrecy, objective progress and the global result. Ties break on regions held, then reputation.</li>
        <li><b>Individual:</b> complete your secret objective. Double agents win if their network scores at least as well as their alliance and they are never exposed.</li>
      </ul>
      <p className="small muted">Regions: {REGIONS.length} · Treaties are binding until denounced or broken.</p>
    </section>
  );
}
