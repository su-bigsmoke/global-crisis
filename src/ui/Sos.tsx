// SOS panel (Guide mode): highlights critical regions and pairs each with reasoned one-click moves.
import type { Act } from './App';
import type { Flashpoint, OrgId, RegionView, Team, View } from './types';
import { cpNow, gameNow, teamPosition, useNow } from './clock';
import { ORG, REGION, orgColor, regionInfection } from './data';
import { FactionTag, nick } from './Factions';
import { Icon } from './Icons';
import { ACTION_DEFS, answers, myTeamIn, opSeconds, travelSeconds } from './live';
import { ACTIONS } from '../../shared/rules.js';

type ActionDef = { side: string; ap: number; funds: number; target: string; label: string; help: string; secs: number };
const DEFS = ACTIONS as Record<string, ActionDef>;

type SosMove =
  | { kind: 'order'; action: string; target: string; why: string }
  | { kind: 'move'; team: Team; region: string; eta: number; why: string };

interface CriticalEntry {
  region: RegionView;
  severity: number;
  badges: { text: string; tone: 'bad' | 'warn' | 'info' }[];
  summary: string;
  moves: SosMove[];
}

function fundsCost(view: View, action: string) {
  const d = DEFS[action];
  const org = view.you.org!;
  let c = d.funds;
  if (action === 'develop' && org === 'EAC') c -= 1;
  if (action === 'organise' && view.epoch === 1) c = 0;
  if (action === 'seed' && !view.world?.outbreak.strains[org]?.seeded) c = 0;
  if ((action === 'aid' || action === 'recover') && view.world?.orgs[org].emergency) c = 0;
  return Math.max(0, c);
}

function totalDetectedInfection(view: View, regionId: string) {
  const ob = view.world?.outbreak;
  if (!ob) return 0;
  return ob.columns.reduce((sum, n, i) => {
    if (ob.strains[n]?.hidden) return sum;
    return sum + regionInfection(ob, regionId, i);
  }, 0);
}

function slowRollout(view: View, regionId: string) {
  const ob = view.world?.outbreak;
  if (!ob) return null;
  let worst: { name: string; cov: number } | null = null;
  for (let i = 0; i < ob.columns.length; i++) {
    const n = ob.columns[i];
    const s = ob.strains[n];
    if (!s || s.hidden || !s.cured || s.eradicated) continue;
    if (regionInfection(ob, regionId, i) < 1) continue;
    const cov = s.rollout?.[regionId] ?? 0;
    if (cov < 50 && (!worst || cov < worst.cov)) worst = { name: s.name ?? nick(n), cov };
  }
  return worst;
}

function buildCritical(view: View, now: number): CriticalEntry[] {
  const w = view.world;
  const me = view.you.org as OrgId | null;
  if (!w || !me) return [];
  const isNet = ORG[me]?.kind === 'network';
  const t = gameNow(view, now);
  const fps = new Map<string, Flashpoint>();
  for (const fp of view.flashpoints ?? []) {
    if (fp.status === 'open') fps.set(fp.region, fp);
  }
  const myTeams = (view.teams ?? []).filter((tm) => tm.mine && !tm.dest);
  const out: CriticalEntry[] = [];

  for (const r of Object.values(w.regions)) {
    const inf = Math.round(totalDetectedInfection(view, r.id));
    const fp = fps.get(r.id);
    const cells = r.cells?.[me] ?? 0;
    const share = r.controlShare?.[me] ?? 0;
    const mine = isNet ? cells > 0 || r.puppet === me : r.controller === me || share >= 15;
    const rolloutGap = slowRollout(view, r.id);

    let severity = 0;
    const badges: CriticalEntry['badges'] = [];
    const reasons: string[] = [];

    if (r.collapsed) {
      severity += 55 + (mine ? 15 : 0);
      badges.push({ text: `Collapsed ${r.recovery}/2`, tone: 'bad' });
      reasons.push(`Collapsed into emergency administration (${r.recovery}/2 recovery).`);
    }
    if (fp) {
      const left = Math.max(0, Math.ceil((fp.expiresAt - t) / 1000));
      severity += 45 + (left <= 20 ? 12 : 0);
      badges.push({ text: `Flashpoint ${left}s`, tone: 'warn' });
      reasons.push(`${fp.title} (${left}s left): ${isNet ? 'unanswered crises pay nearby agents (+4 F, +3 EP)' : 'first responder gains +4 rep & +6 influence'}.`);
    }
    if (r.puppet) {
      if (!isNet && (mine || r.intel >= 40)) {
        severity += 40;
        badges.push({ text: `Puppet · ${nick(r.puppet)}`, tone: 'bad' });
        reasons.push(`${nick(r.puppet)} holds a puppet regime here, blocking alliance control.`);
      } else if (isNet && r.puppet === me && r.stability >= 55) {
        severity += 42;
        badges.push({ text: `Puppet at risk`, tone: 'warn' });
        reasons.push(`Your puppet regime falls if stability reaches 70 at cycle end (now ${r.stability}).`);
      }
    }
    if (!r.collapsed && r.pressure >= 60) {
      severity += 24 + (r.pressure - 60) * 0.7 + (mine ? 10 : 0);
      badges.push({ text: `Pressure ${r.pressure}`, tone: 'bad' });
      reasons.push(`Pressure (${r.pressure}) is nearing collapse threshold (90).`);
    }
    if (!r.collapsed && r.stability <= 38) {
      severity += 24 + (38 - r.stability) * 0.8 + (mine ? 10 : 0);
      badges.push({ text: `Stability ${r.stability}`, tone: 'bad' });
      reasons.push(`Stability (${r.stability}) is dangerously close to collapse.`);
    }
    if (inf >= 15) {
      severity += 18 + Math.min(25, inf * 0.4) + (mine ? 8 : 0);
      badges.push({ text: `${inf}% infected`, tone: 'warn' });
      reasons.push(`Heavy detected infection (${inf}%) is eroding stability and spreading.`);
    }
    if (rolloutGap) {
      severity += 16 + (mine ? 8 : 0);
      badges.push({ text: `Rollout ${Math.round(rolloutGap.cov)}%`, tone: 'info' });
      reasons.push(`${rolloutGap.name} cure rollout is at ${Math.round(rolloutGap.cov)}% (flare-up risk under 25%).`);
    }
    if (isNet && !r.puppet && cells >= 2 && (r.stability < 50 || r.collapsed)) {
      severity += 36;
      badges.push({ text: 'Puppet ready', tone: 'info' });
      reasons.push(`You hold ${cells} cells and stability is ${r.stability}: ready for a puppet coup.`);
    }

    if (severity < 28) continue;

    const moves: SosMove[] = [];
    const seenMove = new Set<string>();
    const addOrder = (action: string, why: string) => {
      if (seenMove.has(action)) return;
      seenMove.add(action);
      moves.push({ kind: 'order', action, target: r.id, why });
    };

    if (!isNet) {
      if (fp) {
        const left = Math.max(0, (fp.expiresAt - t) / 1000);
        const responder = myTeams
          .filter((tm) => answers(tm.kind, fp) && tm.region !== r.id && travelSeconds(view, tm.region, r.id, tm.kind) < left - 1)
          .sort((a, b) => travelSeconds(view, a.region, r.id, a.kind) - travelSeconds(view, b.region, r.id, b.kind))[0];
        if (responder) {
          const eta = travelSeconds(view, responder.region, r.id, responder.kind);
          moves.push({ kind: 'move', team: responder, region: r.id, eta,
            why: `${responder.label} arrives in ${eta}s (${Math.ceil(left)}s left) to win the flashpoint for free.` });
        }
        addOrder(fp.action, `Running ${DEFS[fp.action]?.label} here answers the flashpoint for +4 reputation and +6 influence.`);
      }
      if (r.puppet) addOrder('counterintel', `Counterintelligence topples ${nick(r.puppet)}'s puppet regime (+3 reputation) so alliances can contest control.`);
      if (r.collapsed) {
        addOrder('aid', 'Restores +20 stability, cuts infection 20%, and adds +1 toward the 2-step recovery.');
        addOrder('recover', `Adds +1 recovery (${r.recovery}/2 needed to reopen ${REGION[r.id].name}).`);
      }
      if (inf >= 15 && !w.outbreak.quarantine[r.id] && (r.controller === me || share >= 20)) {
        addOrder('quarantine', `Cuts outbreak spread into, out of, and inside ${REGION[r.id].name} by 70%.`);
      }
      if (!r.collapsed && (r.pressure >= 60 || r.stability <= 38)) {
        addOrder(inf >= 10 || rolloutGap ? 'aid' : 'stabilise',
          inf >= 10 || rolloutGap
            ? 'Delivers +20 stability, −10 pressure, −20% infection, and +35 cure rollout.'
            : 'Raises stability (+12) and confidence (+5) to pull the region back from collapse.');
      }
      if (r.intel < 50 && (r.pressure >= 55 || fp)) {
        addOrder('investigate', 'Raises intel (+25) toward 50+ so hidden network cells and strains become visible.');
      }
    } else {
      if (!r.puppet && cells >= 2 && (r.stability < 50 || r.collapsed)) {
        addOrder('puppet', `Installs a puppet government (+3 end points, +2 funds/cycle, blocks alliance control).`);
      }
      if (r.puppet === me && r.stability >= 55 && cells >= 1) {
        addOrder('agitate', 'Pushes pressure up and drops stability away from the 70 threshold that would topple your puppet.');
      }
      if (rolloutGap && cells >= 1) {
        addOrder('disinfo', `Cuts cure rollout by 25% in ${REGION[r.id].name} to keep ${rolloutGap.name} active.`);
      }
      if (cells >= 1 && !r.collapsed && r.pressure >= 55) {
        addOrder('agitate', `Pushes ${REGION[r.id].name} closer to collapse (+2 funds on collapse & turmoil points).`);
      }
      if (cells >= 1 && (w.orgs[me].exposure ?? 0) >= 55) {
        addOrder('conceal', 'Hides your cells here from counterintelligence and lowers exposure by 5.');
      }
      if (fp) {
        const left = Math.max(0, (fp.expiresAt - t) / 1000);
        const agent = myTeams
          .filter((tm) => tm.region !== r.id && travelSeconds(view, tm.region, r.id, tm.kind) < left - 1)
          .sort((a, b) => travelSeconds(view, a.region, r.id, a.kind) - travelSeconds(view, b.region, r.id, b.kind))[0];
        if (agent && left < 50) {
          const eta = travelSeconds(view, agent.region, r.id, agent.kind);
          moves.push({ kind: 'move', team: agent, region: r.id, eta,
            why: `If alliances miss this flashpoint, an agent standing here earns +4 funds and +3 EP.` });
        }
      }
    }

    out.push({
      region: r,
      severity,
      badges: badges.slice(0, 3),
      summary: reasons.slice(0, 2).join(' '),
      moves: moves.slice(0, 2),
    });
  }

  return out.sort((a, b) => b.severity - a.severity).slice(0, 6);
}

/** Count of critical regions for the SOS dock badge. */
export function criticalCount(view: View): number {
  if (!view.world || view.phase === 'lobby' || view.phase === 'finished') return 0;
  return buildCritical(view, Date.now()).length;
}

export function SosPanel({ view, act, focusRegion }: { view: View; act: Act; focusRegion: (id: string) => void }) {
  const now = useNow(500);
  const w = view.world!;
  const me = view.you.org as OrgId;
  const cp = cpNow(view, now);
  const funds = w.orgs[me]?.funds ?? 0;
  const running = (view.orders ?? []).filter((o) => o.playerId === view.you.id && !o.done);
  const busy = running.length >= 3;
  const live = view.phase === 'live' && !view.paused;
  const critical = buildCritical(view, now);
  const recs = (view.suggestions ?? []).slice(0, 3);

  const blockReason = (action: string, target: string) => {
    if (view.phase === 'ceasefire') return 'Ceasefire: operations resume when it ends.';
    if (view.phase !== 'live') return 'Match over.';
    if (view.paused) return 'Paused.';
    if (running.some((o) => o.action === action && o.target === target)) return 'Already running here.';
    if (busy) return 'Three operations are already running.';
    const d = DEFS[action];
    const cost = fundsCost(view, action);
    if (cp < d.ap) return `Needs ${d.ap} CP.`;
    if (funds < cost) return `Needs ${cost} funds.`;
    return '';
  };

  return (
    <section className="panel sos-panel">
      <div className="eyebrow">Emergency triage · guide</div>
      <h3>Critical regions ({critical.length})</h3>
      <p className="small muted">Regions nearing collapse, under active flashpoints, puppet regimes, or severe outbreaks — with why each move matters.</p>

      {critical.length === 0 ? (
        <div className="sos-calm">
          <Icon name="shield" />
          <div><b>No regions are critical right now</b><small>Check the overall recommendations below to build an edge.</small></div>
        </div>
      ) : (
        <div className="sos-list">
          {critical.map((item) => {
            const r = item.region;
            const onSite = myTeamIn(view, r.id);
            return (
              <article key={r.id} className={`sos-card ${r.collapsed ? 'collapsed' : ''}`}>
                <header>
                  <button type="button" className="sos-region" onClick={() => focusRegion(r.id)} title="Pan map to region">
                    <b>{REGION[r.id].name}</b>
                    <span className="sos-star">★{r.value}</span>
                  </button>
                  {r.puppet ? <FactionTag org={r.puppet} compact /> : r.controller ? <FactionTag org={r.controller} compact /> : <span className="faction-tag none compact">{r.contested ? 'Contested' : 'Uncontrolled'}</span>}
                </header>
                <div className="sos-badges">
                  {item.badges.map((b, i) => <span key={i} className={`sos-badge ${b.tone}`}>{b.text}</span>)}
                </div>
                <p className="small muted sos-why">{item.summary}</p>
                {onSite && (
                  <p className="small onsite"><b className="team-glyph" style={{ background: orgColor(me) }}>{onSite.icon}</b> {onSite.label} on site (40% faster, +25% stronger)</p>
                )}
                {item.moves.length > 0 && (
                  <div className="sos-moves">
                    {item.moves.map((m, i) => {
                      if (m.kind === 'move') {
                        const pos = teamPosition(view, m.team, now);
                        const disabled = !live || pos.moving;
                        return (
                          <div key={`mv-${i}`} className="sos-move">
                            <div><b>Send {m.team.label}</b><small>{m.why}</small></div>
                            <button type="button" className="primary small" disabled={disabled}
                              onClick={() => act('move', { team: m.team.id, region: m.region })}>
                              Send · {m.eta}s
                            </button>
                          </div>
                        );
                      }
                      const def = ACTION_DEFS[m.action];
                      const cost = fundsCost(view, m.action);
                      const whyBlocked = blockReason(m.action, m.target);
                      const { secs, onSite: fast } = opSeconds(view, m.action, m.target);
                      return (
                        <div key={`op-${m.action}-${i}`} className="sos-move">
                          <div><b>{def?.label ?? m.action}</b><small>{m.why}</small></div>
                          <button type="button" className="secondary small" disabled={!!whyBlocked} title={whyBlocked || `Takes ${secs}s${fast ? ' (on-site boost)' : ''}`}
                            onClick={() => act('order', { action: m.action, target: m.target })}>
                            {def?.ap ?? 1} CP{cost ? ` · ${cost} F` : ''}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {recs.length > 0 && (
        <div className="sos-overall">
          <div className="eyebrow">Top recommended moves</div>
          {recs.map((r) => (
            <div key={`${r.action}${r.team ?? ''}${r.target}`} className="rec">
              <div>
                <b>{r.label}{r.target && REGION[r.target] ? ` · ${REGION[r.target].name}` : ''}</b>
                <small>{r.why}</small>
              </div>
              <div className="rec-buttons">
                {r.target && REGION[r.target] && <button type="button" className="ghost small" onClick={() => focusRegion(r.target!)}>Show</button>}
                {r.action === 'move'
                  ? <button type="button" className="secondary small" disabled={!live} onClick={() => act('move', { team: r.team, region: r.target })}>Send · {r.eta ?? ''}s</button>
                  : <button type="button" className="secondary small" disabled={!live} onClick={() => act('order', { action: r.action, target: r.target })}>Start · {r.ap} CP</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
