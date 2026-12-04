import { useMemo, useState } from 'react';
import type { Act } from './App';
import type { Order, OrgId, Selection, Team, Treaty, View } from './types';
import { cpNow, gameNow, nextCpIn, opProgress, opSecondsLeft, teamCurrentRegion, teamPosition, useNow } from './clock';
import { FactionTag, named, nick } from './Factions';
import { actionRegion, answers, myTeamIn, opSeconds, targetName, teamGlyph, teamHelp, travelSeconds } from './live';
import { COUNTRY, ORG, ORGS, REGION, REGIONS, ROUTES, flag, orgColor, regionInfection } from './data';
import { Icon } from './Icons';
import { ACTIONS, TREATY_KINDS, TREATY_MAX_DURATION, RECOVERY, TRAITS, TRAIT_COST, TRAIT_MAX, STRAIN_COLORS, CURE_NEEDED, GLOBAL } from '../../shared/rules.js';

const TRAIT_DEFS = TRAITS as Record<string, { label: string; help: string }>;
const STRAIN_COLOR = STRAIN_COLORS as Record<string, string>;
const G = GLOBAL as Record<string, number>;

type ActionDef = { side: string; ap: number; funds: number; target: string; label: string; help: string; secs: number; doubleAgentOnly?: boolean };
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

const OrgTag = ({ id, muted }: { id: string | null; muted?: string }) => <FactionTag org={id} muted={muted} />;

function fundsCost(view: View, action: string) {
  const d = ACTION_DEFS[action];
  const org = view.you.org!;
  let c = d.funds;
  if (action === 'develop' && org === 'EAC') c -= 1;
  if (action === 'organise' && view.epoch === 1) c = 0;
  if (action === 'seed' && !view.world?.outbreak.strains[org]?.seeded) c = 0;
  if ((action === 'aid' || action === 'recover') && view.world?.orgs[org].emergency) c = 0;
  return Math.max(0, c);
}

/** Why an action cannot be ordered on this target right now (mirrors the server's checks), or ''. */
function requirement(view: View, action: string, target: string | null): string {
  const w = view.world;
  const me = view.you.org as OrgId;
  if (w && action === 'variant') {
    const s = w.outbreak.strains[me];
    if (!s?.cured) return 'Only once your strain has been cured.';
    if ((s.variants ?? 0) >= 1) return 'Your strain has already produced its variant.';
    if ((s.curedRound ?? view.round) >= view.round) return 'The cure is too fresh: wait for the next cycle.';
  }
  if (!w || !target) return '';
  const def = ACTION_DEFS[action];
  if (def.target === 'region') {
    const r = w.regions[target];
    const mine = r.cells?.[me] ?? 0;
    if (action === 'develop' && r.collapsed) return 'Not possible while the region is collapsed.';
    if (action === 'recover' && !r.collapsed) return 'Only for collapsed regions.';
    if (action === 'organise') {
      if (mine >= 5) return 'This region already holds the maximum of 5 cells.';
      const home = Object.values(w.regions).filter((x) => (x.cells?.[me] ?? 0) > 0);
      const agent = (view.teams ?? []).some((t) => t.mine && !t.dest && t.region === target);
      const ok = mine > 0 || agent || home.length === 0 || home.some((x) => REGION[x.id].adjacent.includes(target));
      if (!ok) return `Cells spread region by region, or wherever one of your agents stands. Pick a region bordering one you already hold: ${[...new Set(home.flatMap((x) => REGION[x.id].adjacent))].filter((id) => !(w.regions[id].cells?.[me])).map((id) => REGION[id].name).slice(0, 4).join(', ')}.`;
    }
    if (action === 'agitate' && mine < 1) return 'You need a cell here first: organise one in this region.';
    if (action === 'quarantine') {
      if (w.outbreak.quarantine[target]) return 'Already under quarantine.';
      if (r.controller !== me && (r.controlShare?.[me] ?? 0) < 20) return 'Needs control of the region or 20% influence in it.';
    }
    if (action === 'lift' && !w.outbreak.quarantine[target]) return 'This region is not under quarantine.';
    if (action === 'disinfo') {
      if (mine < 1) return 'You need a cell here first.';
      if (!Object.values(w.outbreak.strains).some((s) => s.cured)) return 'There is no cure to fight yet.';
    }
    if (action === 'puppet') {
      if (r.puppet) return `${r.puppet} already runs a puppet regime here.`;
      if (mine < 2) return `Needs 2 cells here (you have ${mine}).`;
      if (r.stability >= 50 && !r.collapsed) return `Too stable (${r.stability}): needs stability under 50 or a collapse. Agitate first.`;
    }
  }
  if (def.target === 'country') {
    const c = COUNTRY[target];
    const r = c?.region ? w.regions[c.region] : null;
    if (!c?.playable || !r) return 'Only sovereign countries can be targeted.';
    const mine = r.cells?.[me] ?? 0;
    if (action === 'outreach' && r.collapsed) return 'Impossible while the region is collapsed.';
    if (action === 'seed') {
      const s = w.outbreak.strains[me];
      if (s?.cured || s?.eradicated) return 'Your strain has been cured.';
      if (mine < 1) return `No cell in ${REGION[c.region!].name} yet. Organise one in that region first (below), then seed here.`;
    }
    if (action === 'subvert' && mine < 2) return `Needs 2 cells in ${REGION[c.region!].name} (you have ${mine}).`;
  }
  if (def.target === 'strain') {
    const s = w.outbreak.strains[target];
    if (!s?.detectedRound) return 'Not detected yet.';
    if (s.cured) return 'Already cured.';
  }
  return '';
}

function ActionList({ view, targetType, target, act, heading }: { view: View; targetType: string; target: string | null; act: Act; heading?: string }) {
  const now = useNow(500);
  const org = view.you.org!;
  const side = ORG[org]?.kind;
  const cp = cpNow(view, now);
  const funds = view.world?.orgs[org].funds ?? 0;
  const list = Object.entries(ACTION_DEFS).filter(([, d]) => d.side === side && d.target === targetType
    && (!d.doubleAgentOnly || view.you.doubleAgent));
  if (!list.length) return null;
  const running = (view.orders ?? []).filter((o) => o.target === target && !o.done);
  const busy = (view.orders ?? []).filter((o) => o.playerId === view.you.id && !o.done).length >= 3;
  const region = target ? actionRegion(list[0][0], target) : null;
  const team = myTeamIn(view, region);
  const nextIn = nextCpIn(view, now);
  return (
    <div className="actions" data-guide="actions">
      <div className="eyebrow">{heading ?? 'Operations'}</div>
      {team && <p className="small onsite"><b className="team-glyph" style={{ background: orgColor(org) }}>{teamGlyph(team)}</b> {team.label} on site: operations here run 40% faster and 25% stronger.</p>}
      {running.map((o) => <RunningOp key={o.id} view={view} op={o} act={act} now={now} />)}
      {list.map(([id, d]) => {
        const cost = fundsCost(view, id);
        const why = requirement(view, id, target);
        const { secs, onSite } = opSeconds(view, id, target);
        const blocked = why || (view.phase === 'ceasefire' ? 'Ceasefire: operations resume when it ends.'
          : view.phase !== 'live' ? 'Match over.'
            : view.paused ? 'Paused.'
              : busy ? 'Three of your operations are already running.'
                : cp < d.ap ? `Not enough command points${nextIn != null ? ` (next in ${nextIn}s)` : ''}.`
                  : funds < cost ? `Not enough funds (${cost} needed).` : '');
        return (
          <div key={id} className={`action-row ${blocked ? 'blocked' : ''}`}>
            <div><b>{d.label}</b><small>{d.help}</small>{blocked && <small className="why">{blocked}</small>}</div>
            <button className="secondary op-btn" disabled={!!blocked} title={blocked || `Takes ${secs}s${onSite ? ' (team on site)' : ''}`}
              onClick={() => act('order', { action: id, target })}>
              <span>{d.ap} CP{cost ? ` · ${cost} F` : ''}</span><small className={onSite ? 'fast' : ''}>{secs}s</small>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** A running operation with a live progress bar; cancellable (refund in the first 5 seconds). */
export function RunningOp({ view, op, act, now }: { view: View; op: Order; act: Act; now: number }) {
  const p = opProgress(view, op, now);
  const left = opSecondsLeft(view, op, now);
  const refund = now - op.startAt <= 5000;
  const mine = op.playerId === view.you.id;
  return (
    <div className="running-op" style={{ ['--c' as string]: orgColor(op.org) }}>
      <div className="running-head">
        <b>{ACTION_DEFS[op.action]?.label}</b><small>{targetName(view, op)}</small>
        <span className="secs">{view.clock?.frozenAt ? 'frozen' : `${left}s`}</span>
        {mine && <button className="x" title={refund ? 'Cancel (full refund)' : 'Abort (no refund)'} aria-label="Cancel operation"
          onClick={() => act('cancelOrder', { id: op.id })}><Icon name="x" size={12} /></button>}
      </div>
      <div className="op-track"><i style={{ width: `${p * 100}%` }} /></div>
    </div>
  );
}

/** Your field teams, with a "send here" button for the given region and click-to-pan to their location. */
export function TeamDeploy({ view, region, act, compact, focusRegion }: {
  view: View; region: string; act: Act; compact?: boolean; focusRegion?: (id: string) => void;
}) {
  const now = useNow(1000);
  const teams = (view.teams ?? []).filter((t) => t.mine);
  const here = (view.teams ?? []).filter((t) => !t.mine && !t.dest && t.region === region);
  if (!teams.length && !here.length) return null;
  const fp = (view.flashpoints ?? []).find((f) => f.region === region && f.status === 'open');
  return (
    <div className="actions team-deploy" data-guide="teams">
      <div className="eyebrow">Field teams</div>
      {here.length > 0 && <p className="small muted">Also here: {here.map((t) => `${nick(t.org)} ${t.label.toLowerCase()}`).join(', ')}.</p>}
      {teams.map((t) => {
        const pos = teamPosition(view, t, now);
        const at = !t.dest && t.region === region;
        const going = t.dest === region;
        const eta = travelSeconds(view, pos.moving ? (pos.t < 0.5 ? pos.from : pos.to) : t.region, region, t.kind);
        const wanted = fp && answers(t.kind, fp);
        const currentReg = teamCurrentRegion(view, t, now);
        const status = at ? 'Here now' : going ? `Arriving in ${pos.eta}s` : t.dest ? `En route to ${REGION[t.dest].name} (${pos.eta}s)` : `In ${REGION[t.region].name}`;
        return (
          <div key={t.id} className={`team-row ${wanted ? 'wanted' : ''}`}>
            <button type="button" className="team-locate" disabled={!focusRegion} title={focusRegion ? `Pan map to ${REGION[currentReg].name}` : undefined}
              onClick={() => focusRegion?.(currentReg)}>
              <b className="team-glyph" style={{ background: orgColor(t.org) }}>{teamGlyph(t)}</b>
              <span>
                <b>{t.label}</b>
                <small>{status}{!compact && !at && !going ? ` · ${eta}s away` : ''}{wanted ? ' · answers the flashpoint here' : ''}</small>
              </span>
            </button>
            {!at && !going && <button className={wanted ? 'primary small' : 'secondary small'} disabled={view.phase !== 'live' || view.paused}
              onClick={() => act('move', { team: t.id, region })}>Send · {eta}s</button>}
          </div>
        );
      })}
    </div>
  );
}

/** Open flashpoint in this region, if any. */
function FlashpointCard({ view, region }: { view: View; region: string }) {
  const now = useNow(500);
  const fp = (view.flashpoints ?? []).find((f) => f.region === region && f.status === 'open');
  if (!fp) return null;
  const left = Math.max(0, Math.ceil((fp.expiresAt - gameNow(view, now)) / 1000));
  return (
    <div className="flash-card">
      <Icon name="bolt" /><div><b>{fp.title}</b><small>{fp.text}</small></div><span className="secs">{left}s</span>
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
          <thead><tr><th>Region · held by</th><th title="Value in points">★</th><th title="Stability">Stab.</th><th title="Abstract threat pressure">Press.</th></tr></thead>
          <tbody>
            {ranked.map((r) => (
              <tr key={r.id} onClick={() => focusRegion(r.id)} className={r.collapsed ? 'collapsed' : ''}>
                <td className="region-cell"><b>{REGION[r.id].name}</b>
                  {r.puppet ? <FactionTag org={r.puppet} compact /> : r.controller ? <FactionTag org={r.controller} compact /> : <span className="faction-tag none compact">{r.contested ? 'Contested' : 'Uncontrolled'}</span>}</td>
                <td className="mono">{r.value}</td>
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
            {(() => {
              const vals = w.outbreak.infection[c.id];
              if (!vals) return null;
              return w.outbreak.columns.map((n, i) => (vals[i] != null && vals[i]! > 0
                ? <Meter key={n} label={`${w.outbreak.strains[n].name} infection`} value={Math.round(vals[i]! * 10) / 10} tone="danger" /> : null));
            })()}
            <div className="eyebrow">Alliance influence</div>
            {ALLIANCE_IDS.map((a) => (
              <div key={a} className="influence-row">
                <span style={{ color: orgColor(a) }}>{a}</span>
                <div className="meter-track"><i style={{ width: `${inf?.[a] ?? 0}%`, background: orgColor(a) }} /></div>
                <b>{inf?.[a] ?? 0}</b>
              </div>
            ))}
            <ActionList view={view} targetType="country" target={c.id} act={act} heading={`Operations in ${c.name}`} />
            {c.region && <FlashpointCard view={view} region={c.region} />}
            {c.region && <ActionList view={view} targetType="region" target={c.region} act={act} heading={`Operations in the region: ${REGION[c.region].name}`} />}
            {c.region && <TeamDeploy view={view} region={c.region} act={act} compact focusRegion={focusRegion} />}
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
      <FlashpointCard view={view} region={r.id} />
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
      {(() => {
        const ob = w.outbreak;
        const rows = ob.columns.map((n, i) => ({ n, v: regionInfection(ob, r.id, i), s: ob.strains[n] })).filter((x) => !x.s.hidden && x.v > 0.05);
        return (
          <>
            {rows.map((x) => <Meter key={x.n} label={`${x.s.name} infection`} value={Math.round(x.v * 10) / 10} tone="danger" />)}
            {ob.quarantine[r.id] && <p className="secret-banner"><Icon name="lock" /> Under quarantine by {ob.quarantine[r.id]}: spread cut by 70%, income halved.</p>}
          </>
        );
      })()}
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
      <TeamDeploy view={view} region={r.id} act={act} focusRegion={focusRegion} />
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

type RecommendedProposal = {
  to: OrgId; kind: string; duration: number; visibility: 'public' | 'secret'; terms: string; why: string;
};

function recommendedProposals(view: View): RecommendedProposal[] {
  const w = view.world;
  const me = view.you.org as OrgId | null;
  if (!w || !me || (view.phase !== 'live' && view.phase !== 'ceasefire')) return [];
  const treaties = view.treaties ?? [];
  const isNet = ORG[me]?.kind === 'network';
  const busy = new Set<string>();
  for (const t of treaties) {
    if (['proposed', 'active'].includes(t.status) && t.parties.includes(me)) {
      const other = t.parties.find((p) => p !== me);
      if (other) busy.add(other);
    }
  }
  const hostile = new Set<string>();
  for (const r of w.relations ?? []) {
    if (r.kind === 'hostile' && (r.a === me || r.b === me)) hostile.add(r.a === me ? r.b : r.a);
  }
  const hasKind = (kind: string, to: OrgId) =>
    treaties.some((t) => ['proposed', 'active'].includes(t.status) && t.kind === kind && t.parties.includes(me) && t.parties.includes(to));
  const regions = Object.values(w.regions);
  const ceaseNote = view.phase === 'ceasefire' ? ' Ceasefire bonus: +2 reputation for both sides.' : '';
  const out: RecommendedProposal[] = [];
  const seen = new Set<string>();
  const add = (p: RecommendedProposal) => {
    const k = `${p.to}:${p.kind}`;
    if (seen.has(k) || hasKind(p.kind, p.to)) return;
    seen.add(k);
    out.push(p);
  };

  if (!isNet) {
    const allies = ALLIANCE_IDS.filter((a) => a !== me && !hostile.has(a));
    const shared = (a: OrgId) => regions
      .filter((r) => (r.controlShare?.[me] ?? 0) >= 15 && (r.controlShare?.[a] ?? 0) >= 15)
      .sort((x, y) => y.pressure - x.pressure || y.value - x.value);

    const accordTarget = allies.filter((a) => !busy.has(a) && !hasKind('accord', a))
      .sort((a, b) => (shared(b).length - shared(a).length) || (w.orgs[b].reputation - w.orgs[a].reputation))[0];
    if (accordTarget) {
      add({
        to: accordTarget, kind: 'accord', duration: 4, visibility: 'public',
        terms: 'Strategic accord: coordinate outreach and protect mutual borders.',
        why: `Stops outreach from eroding each other and pays +3 final score if active at the end.${ceaseNote}`,
      });
    }

    const intelTarget = allies.filter((a) => !hasKind('intel-sharing', a))
      .sort((a, b) => ((b === 'WATO' ? 1 : 0) - (a === 'WATO' ? 1 : 0)) || (w.orgs[b].controlled - w.orgs[a].controlled))[0];
    if (intelTarget) {
      add({
        to: intelTarget, kind: 'intel-sharing', duration: 3, visibility: 'public',
        terms: 'Share intelligence coverage across all strategic regions.',
        why: `Both alliances see the higher coverage everywhere, uncovering cells and hidden strains faster.${ceaseNote}`,
      });
    }

    const jointTarget = allies.find((a) => !hasKind('joint-operation', a) && shared(a).some((r) => r.pressure >= 35));
    if (jointTarget) {
      const reg = shared(jointTarget)[0];
      add({
        to: jointTarget, kind: 'joint-operation', duration: 3, visibility: 'public',
        terms: `Joint operations in ${REGION[reg.id].name} to contain crisis pressure.`,
        why: `Actions by both sides in ${REGION[reg.id].name} within 60 s land 50% stronger.${ceaseNote}`,
      });
    } else {
      const napTarget = allies.find((a) => !busy.has(a) && !hasKind('non-aggression', a));
      if (napTarget) {
        add({
          to: napTarget, kind: 'non-aggression', duration: 3, visibility: 'public',
          terms: 'Non-aggression along shared borders while containing the crisis.',
          why: `Secures a flank so you can focus CP on stability and cure research.${ceaseNote}`,
        });
      }
    }
  } else {
    const held = regions.filter((r) => (r.cells?.[me] ?? 0) > 0).sort((a, b) => (b.cells?.[me] ?? 0) - (a.cells?.[me] ?? 0) || b.value - a.value);
    const holders = held.map((r) => r.controller).filter((a): a is OrgId => !!a && ALLIANCE_IDS.includes(a) && !hostile.has(a));
    const candidates = [...new Set([...holders, ...ALLIANCE_IDS.filter((a) => !hostile.has(a))])];
    for (const a of candidates) {
      if (busy.has(a) || out.length >= 2) continue;
      const where = held.find((r) => r.controller === a);
      add({
        to: a, kind: 'non-aggression', duration: 3, visibility: 'secret',
        terms: where ? `Look the other way in ${REGION[where.id].name} and we will leave your regions alone.` : 'Look the other way and we will avoid your controlled regions.',
        why: where
          ? `${nick(a)} controls ${REGION[where.id].name} where you hold cells—a secret NAP deters counterintelligence.${ceaseNote}`
          : `Keeps ${nick(a)} from sweeping your cells and helps complete secret-treaty objectives.${ceaseNote}`,
      });
    }
    const otherNet = (['FTM', 'PLF'] as OrgId[]).find((n) => n !== me && !hostile.has(n));
    if (otherNet && !hasKind('joint-operation', otherNet)) {
      const sharedNet = held.find((r) => (r.cells?.[otherNet] ?? 0) > 0);
      add({
        to: otherNet, kind: 'joint-operation', duration: 3, visibility: 'secret',
        terms: sharedNet ? `Coordinate pressure in ${REGION[sharedNet.id].name}.` : 'Coordinate network operations across shared regions.',
        why: sharedNet
          ? `Both networks hold cells in ${REGION[sharedNet.id].name}: joint operations boost agitation and subversion by 50%.${ceaseNote}`
          : `Synchronising network operations in the same region within 60 s boosts impact by 50%.${ceaseNote}`,
      });
    }
  }
  return out.slice(0, 3);
}

export function DiplomacyPanel({ view, act, guideOn = false }: { view: View; act: Act; guideOn?: boolean }) {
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
  const recs = useMemo(() => (guideOn ? recommendedProposals(view) : []), [guideOn, view]);
  const fillProposal = (r: RecommendedProposal) => {
    setTo(r.to); setKind(r.kind); setDuration(r.duration); setVisibility(r.visibility); setTerms(r.terms);
  };

  return (
    <section className="panel diplomacy">
      <div className="eyebrow">International relations</div>
      <h3>Negotiations</h3>
      {view.phase === 'ceasefire' && <p className="secret-banner"><Icon name="handshake" /> Ceasefire: operations are frozen. Treaties signed now give both parties +2 reputation.</p>}
      {open.length > 0 && <><div className="eyebrow">Open proposals</div>{open.map((t) => <TreatyRow key={t.id} t={t} view={view} act={act} />)}</>}
      <div className="eyebrow">Active agreements</div>
      {active.length ? active.map((t) => <TreatyRow key={t.id} t={t} view={view} act={act} />) : <p className="small muted">No active agreements visible to you.</p>}

      <details className="compose" open={!active.length}>
        <summary>Propose an agreement</summary>
        <div className="field-row">
          <div className="field"><label>With</label>
            <select value={to} onChange={(e) => setTo(e.target.value as OrgId)}>{others.map((o) => <option key={o} value={o} title={ORG[o].name}>{nick(o)}</option>)}</select></div>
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

      {guideOn && (view.phase === 'live' || view.phase === 'ceasefire') && (
        <div className="diplomacy-recs" data-guide="diplomacy-recs">
          <div className="eyebrow">Recommended proposals · guide</div>
          {recs.length ? recs.map((r) => (
            <div key={`${r.to}:${r.kind}`} className="rec">
              <div>
                <b><OrgTag id={r.to} /> · {KINDS[r.kind]?.label} <small className="rec-meta">{r.visibility} · {r.duration} rounds</small></b>
                <small>{r.why}</small>
              </div>
              <div className="rec-buttons">
                <button type="button" className="ghost small" onClick={() => fillProposal(r)}>Fill</button>
                <button type="button" className="secondary small" onClick={() => act('propose', { to: r.to, kind: r.kind, duration: r.duration, visibility: r.visibility, terms: r.terms })}>
                  Propose <Icon name="send" size={12} />
                </button>
              </div>
            </div>
          )) : <p className="small muted">You already have proposals or agreements in place with likely partners.</p>}
        </div>
      )}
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
  for (const r of reports) (byRound[r.round] ||= []).push(named(r.text));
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
export function OperationsPanel({ view, act, focusRegion, deploy, onDeploy }: {
  view: View; act: Act; focusRegion?: (id: string) => void; deploy?: Team | null; onDeploy?: (t: Team) => void;
}) {
  const now = useNow(500);
  const me = view.you.org!;
  const orders = (view.orders ?? []).filter((o) => !o.done);
  const mine = orders.filter((o) => o.playerId === view.you.id);
  const team = orders.filter((o) => o.playerId !== view.you.id);
  const allies = (view.ops ?? []).filter((o) => o.org !== me && !o.done);
  const teammates = view.players.filter((p) => p.org === me && p.id !== view.you.id && !p.isAI && !p.exposed);
  const isAlliance = ORG[me]?.kind === 'alliance';
  const cp = cpNow(view, now);
  const live = view.phase === 'live' && !view.paused;
  const myTeams = (view.teams ?? []).filter((t) => t.mine);
  const fps = (view.flashpoints ?? []).filter((f) => f.status === 'open');
  return (
    <section className="panel">
      <div className="eyebrow">Operations · cycle {view.round}</div>
      <h3>Running now</h3>
      <p className="small muted">Operations start at once, take time, and land when their bar fills. Up to three at a time; cancel in the first 5 seconds for a full refund.</p>
      {mine.length ? mine.map((o) => <RunningOp key={o.id} view={view} op={o} act={act} now={now} />)
        : <p className="small muted">Nothing running. {cp >= 1 ? 'You have command points to spend: select a region or country on the map.' : 'Command points are refilling.'}</p>}
      {team.length > 0 && <>
        <div className="eyebrow">Teammates</div>
        {team.map((o) => <RunningOp key={o.id} view={view} op={o} act={act} now={now} />)}
      </>}
      {allies.length > 0 && <>
        <div className="eyebrow">Other alliances (public operations)</div>
        {allies.slice(0, 6).map((o) => <RunningOp key={o.id} view={view} op={o} act={act} now={now} />)}
      </>}
      {myTeams.length > 0 && <>
        <div className="eyebrow">{isAlliance ? 'Your field teams' : 'Your field agents'}</div>
        {myTeams.map((t) => {
          const pos = teamPosition(view, t, now);
          const fp = fps.find((f) => answers(t.kind, f));
          const currentReg = teamCurrentRegion(view, t, now);
          const picked = deploy?.id === t.id;
          return (
            <div key={t.id} className={`team-row ${picked ? 'picked' : ''}`}>
              <button type="button" className="team-locate" disabled={!focusRegion}
                title={focusRegion ? `Pan map to ${REGION[currentReg].name}` : undefined}
                onClick={() => focusRegion?.(currentReg)}>
                <b className="team-glyph" style={{ background: orgColor(t.org) }}>{teamGlyph(t)}</b>
                <span><b>{t.label}</b><small>{t.dest ? `→ ${REGION[t.dest].name} in ${pos.eta}s` : `In ${REGION[t.region].name}`} · {teamHelp(t.kind)}</small></span>
              </button>
              <div className="team-actions">
                {fp && !t.dest && t.region !== fp.region && isAlliance && (
                  <button className="primary small" disabled={!live} onClick={() => act('move', { team: t.id, region: fp.region })}>
                    Answer · {travelSeconds(view, t.region, fp.region, t.kind)}s</button>
                )}
                {onDeploy && (
                  <button className={picked ? 'primary small' : 'secondary small'} disabled={!live}
                    title={picked ? 'Cancel move (Esc)' : `Pick a destination on the map for ${t.label.toLowerCase()}`}
                    onClick={() => onDeploy(t)}>{picked ? 'Cancel' : 'Move'}</button>
                )}
              </div>
            </div>
          );
        })}
        <p className="small muted">Click {isAlliance ? 'a team' : 'an agent'} to pan the map there, or press Move and click any destination region.</p>
      </>}
      <ActionList view={view} targetType="none" target={null} act={act} />
      {!isAlliance && (
        <div className="actions">
          <div className="eyebrow">Infiltrate an alliance</div>
          <div className="chips">{ALLIANCE_IDS.map((a) => (
            <button key={a} className="chip link" disabled={!live} onClick={() => act('order', { action: 'infiltrate', target: a })}>{a} · {ACTION_DEFS.infiltrate.ap} CP · {ACTION_DEFS.infiltrate.funds} F</button>
          ))}</div>
        </div>
      )}
      {isAlliance && teammates.length > 0 && (
        <div className="actions">
          <div className="eyebrow">Internal investigation</div>
          <p className="small muted">{ACTION_DEFS.accuse.help}</p>
          <div className="chips">{teammates.map((p) => (
            <button key={p.id} className="chip link" disabled={!live} onClick={() => { if (confirm(`Accuse ${p.name} of working for a network?`)) act('order', { action: 'accuse', target: p.id }); }}>Accuse {p.name}</button>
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
        <li><b>Global:</b> alliances contain the crisis when every strain is cured (or world infection is {G.worldInfectionContained}% or less) and the crisis index is {G.containment} or less. The crisis prevails at {G.worldInfectionCrisis}% world infection, an index of {G.crisis}+, or {G.collapsedCrisis} collapsed regions; {G.worldInfectionImmediate}% infection or {G.collapsedImmediate} collapses end the match at once. Otherwise stalemate.</li>
        <li><b>Organisation:</b> one winner by score — control or reach, stability or pressure, influence, reputation or secrecy, objective progress and the global result. Ties break on regions held, then reputation.</li>
        <li><b>Individual:</b> complete your secret objective. Double agents win if their network scores at least as well as their alliance and they are never exposed.</li>
      </ul>
      <p className="small muted">Regions: {REGIONS.length} · Treaties are binding until denounced or broken.</p>
    </section>
  );
}

// ================================================================== outbreak
export function OutbreakPanel({ view, act, focusRegion }: { view: View; act: Act; focusRegion: (id: string) => void }) {
  const w = view.world!;
  const ob = w.outbreak;
  const me = view.you.org!;
  const isNet = ORG[me]?.kind === 'network';
  const own = isNet ? ob.strains[me] : null;
  const hotRegions = REGIONS.map((r) => ({ id: r.id, name: r.name,
    v: ob.columns.reduce((s, n, i) => s + (ob.strains[n].hidden ? 0 : regionInfection(ob, r.id, i)), 0) }))
    .filter((x) => x.v > 0.05).sort((a, b) => b.v - a.v);

  return (
    <section className="panel outbreak-panel">
      <div className="eyebrow">Outbreak</div>
      <h3>World infection {w.crisis.infection}%</h3>
      <p className="small muted">Strains are fictional and described only by game statistics. Everything runs in real time: infection advances every {ob.tickSeconds} seconds.</p>

      {own && (
        <div className="strain-card own" style={{ ['--c' as string]: STRAIN_COLOR[me] }}>
          <div className="strain-head"><b>{own.name ?? 'Your strain'}</b><span className="ep">{own.ep ?? 0} EP</span></div>
          {own.parodyOf && <p className="parody">After {own.parodyOf}, {own.era}. {own.blurb} <b>{own.quirk}</b></p>}
          {!own.seeded ? (
            <p className="small">Not released yet. Select a country in a region where you hold a cell and order <b>Seed outbreak</b> (free the first time). If you do not, your handlers release it at the end of cycle 1.</p>
          ) : (
            <p className="small muted">{own.countries} countries · {own.share}% of the world · {own.detectedRound ? `detected in round ${own.detectedRound}` : 'undetected'}{own.cured ? ' · CURED' : ''}</p>
          )}
          <div className="trait-grid">
            {Object.entries(TRAIT_DEFS).map(([id, t]) => {
              const level = own.traits?.[id] ?? 0;
              const cost = level < TRAIT_MAX ? (TRAIT_COST as number[])[level] : null;
              return (
                <div key={id} className="trait">
                  <div><b>{t.label}</b><span className="pips">{Array.from({ length: TRAIT_MAX }, (_, i) => <i key={i} className={i < level ? 'on' : ''} />)}</span></div>
                  <small>{t.help}</small>
                  <button className="secondary small" disabled={cost == null || (own.ep ?? 0) < cost || !!own.cured}
                    onClick={() => act('evolve', { trait: id })}>{cost == null ? 'Max' : `Evolve · ${cost} EP`}</button>
                </div>
              );
            })}
          </div>
          <p className="small muted">Evolution points come from infected countries and collapsed regions and can be spent at any moment.</p>
          {own.cured && (
            <div className="postcure">
              <b>Your strain was cured. You are not out.</b>
              <ul>
                <li><b>Fight the rollout:</b> run a Disinformation campaign where you hold cells; uncovered countries flare up again.</li>
                <li><b>Engineer a variant</b> (Operations, once per match, from the cycle after the cure): cure back to 80%, rollout cut.</li>
                <li><b>Take power:</b> Install a puppet government in unstable regions where you hold 2 cells. Each one scores, pays and blocks alliance control.</li>
              </ul>
              <RolloutList view={view} strain={me} focusRegion={focusRegion} />
            </div>
          )}
        </div>
      )}

      <div className="eyebrow">Strains</div>
      {ob.columns.map((n) => {
        const s = ob.strains[n];
        if (s.hidden) return <div key={n} className="strain-card unknown"><b>Unknown</b><small>{isNet ? 'Your rival has not been detected yet.' : 'No strain detected from this source. Investigate regions to find hidden outbreaks.'}</small></div>;
        if (isNet && n === me) return null;
        const credit = Object.entries(s.cureCredit ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
        return (
          <div key={n} className="strain-card" style={{ ['--c' as string]: STRAIN_COLOR[n] }}>
            <div className="strain-head"><b>{s.name}</b><span className="muted small">{n}{s.origin ? ` · origin ${COUNTRY[s.origin]?.name}` : ''}</span></div>
            {s.parodyOf && <p className="parody">After {s.parodyOf}, {s.era}. {s.blurb} <b>{s.quirk}</b></p>}
            <p className="small muted">{s.countries} countries · {s.share}% of the world · {s.detectedRound ? `detected round ${s.detectedRound}${s.detectedBy ? ` by ${s.detectedBy}` : ''}` : ''}{s.eradicated ? ' · eradicated' : ''}</p>
            <div className="trait-line">{Object.entries(TRAIT_DEFS).map(([id, t]) => <span key={id}>{t.label} {s.traits?.[id] ?? 0}</span>)}</div>
            <div className="cure-bar"><div className="meter-track"><i className="cure-fill" style={{ width: `${(100 * (s.cure ?? 0)) / CURE_NEEDED}%` }} /></div><b>{s.cured ? 'Cured' : `${Math.round(s.cure ?? 0)}%`}</b></div>
            {credit.length > 0 && <small className="muted">Research credit: {credit.map(([a, v]) => `${a} ${v}`).join(' · ')}</small>}
            {!isNet && !s.cured && <ActionList view={view} targetType="strain" target={n} act={act} heading="Cure research" />}
            {s.cured && !s.eradicated && <RolloutList view={view} strain={n} focusRegion={focusRegion} />}
            {(s.variants ?? 0) > 0 && <small className="variant-tag">Variant: the old cure gives partial immunity where it reached.</small>}
          </div>
        );
      })}

      {hotRegions.length > 0 && <>
        <div className="eyebrow">Most affected regions</div>
        <ul className="region-list">{hotRegions.slice(0, 8).map((r) => (
          <li key={r.id}><button onClick={() => focusRegion(r.id)}><span>{r.name}{ob.quarantine[r.id] && <em> quarantined</em>}</span><b className="bad">{r.v.toFixed(1)}%</b></button></li>
        ))}</ul>
      </>}
      {!isNet && <p className="small muted">Quarantine a region from its inspector: it cuts spread by 70% but halves your income from it and erodes public confidence.</p>}
    </section>
  );
}

/** Cure rollout by region: lowest coverage first (where the strain can still flare up). */
function RolloutList({ view, strain, focusRegion }: { view: View; strain: string; focusRegion: (id: string) => void }) {
  const s = view.world?.outbreak.strains[strain];
  if (!s?.rollout) return null;
  const inf = (id: string) => REGION[id].members.reduce((m, c) => Math.max(m, view.world!.outbreak.infection[c]?.[view.world!.outbreak.columns.indexOf(strain as OrgId)] ?? 0), 0);
  const rows = Object.entries(s.rollout).filter(([id]) => inf(id) >= 0.5).sort((a, b) => a[1] - b[1]).slice(0, 6);
  const avg = Math.round(Object.values(s.rollout).reduce((a, b) => a + b, 0) / Math.max(1, Object.keys(s.rollout).length));
  return (
    <div className="rollout">
      <div className="rollout-head"><b>Cure rollout</b><span>{avg}% average</span></div>
      <p className="small muted">Coverage rises on its own; assistance (+35) and medical teams speed it up; disinformation (−25) sets it back. Below 25% the strain can flare up again.</p>
      {rows.length ? rows.map(([id, v]) => (
        <button key={id} className="rollout-row" onClick={() => focusRegion(id)}>
          <span>{REGION[id].name}</span>
          <span className="meter-track"><i style={{ width: `${v}%`, background: v < 25 ? 'var(--bad)' : v < 60 ? 'var(--warn)' : 'var(--good)' }} /></span>
          <em>{v}%</em>
        </button>
      )) : <p className="small muted">No infected region left.</p>}
    </div>
  );
}
