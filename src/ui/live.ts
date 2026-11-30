// Real-time helpers shared by panels, guide and map: travel paths, durations and labels.
import type { Team, View } from './types';
import { COUNTRY, REGION } from './data';
import { ACTIONS, HOP_SECONDS, TEAMS } from '../../shared/rules.js';

type ActionDef = { side: string; ap: number; funds: number; target: string; label: string; help: string; secs: number };
export const ACTION_DEFS = ACTIONS as Record<string, ActionDef>;
type TeamDef = { kind: string; label: string; icon: string; help: string };
const TEAM_DEFS = [...(TEAMS as { alliance: TeamDef[]; network: TeamDef[] }).alliance, ...(TEAMS as { network: TeamDef[] }).network];
export const teamHelp = (kind: string) => TEAM_DEFS.find((t) => t.kind === kind)?.help ?? '';

const speed = (view: View | null) => (view?.clock?.cycleSeconds ?? 150) / 150;

export function pathBetween(a: string, b: string): string[] {
  if (a === b) return [a];
  const prev: Record<string, string | null> = { [a]: null };
  const queue = [a];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of REGION[cur].adjacent) {
      if (n in prev) continue;
      prev[n] = cur;
      if (n === b) {
        const path = [b];
        let p: string | null = cur;
        while (p) { path.unshift(p); p = prev[p]; }
        return path;
      }
      queue.push(n);
    }
  }
  return [a, b];
}

export const travelSeconds = (view: View | null, from: string, to: string, kind?: string) =>
  Math.round((pathBetween(from, to).length - 1) * (HOP_SECONDS as number) * speed(view) * (kind === 'response' ? 0.5 : 1));
export const answers = (kind: string, fp: { team: string }) => kind === fp.team || kind === 'response';

/** The region an action lands in (for region and country targets). */
export function actionRegion(action: string, target: string | null) {
  const t = ACTION_DEFS[action]?.target;
  if (!target) return null;
  if (t === 'region') return target;
  if (t === 'country') return COUNTRY[target]?.region ?? null;
  return null;
}

export function myTeamIn(view: View, region: string | null) {
  if (!region) return null;
  return (view.teams ?? []).find((t) => t.mine && t.region === region && !t.dest) ?? null;
}

/** How long an operation would take right now (seconds), and whether a team on site speeds it up. */
export function opSeconds(view: View, action: string, target: string | null) {
  const d = ACTION_DEFS[action];
  const onSite = !!myTeamIn(view, actionRegion(action, target));
  return { secs: Math.round(d.secs * speed(view) * (onSite ? 0.6 : 1)), onSite };
}

export const teamGlyph = (t: Pick<Team, 'kind'>) => ({ intel: 'I', medical: '+', stabilisation: 'S', agent: 'A', response: 'R' } as Record<string, string>)[t.kind] ?? '•';

export function targetName(view: View, o: { action: string; target: string | null }) {
  const t = ACTION_DEFS[o.action]?.target;
  if (!o.target) return '';
  if (t === 'region') return REGION[o.target]?.name ?? o.target;
  if (t === 'country') return COUNTRY[o.target]?.name ?? o.target;
  if (t === 'player') return view.players.find((p) => p.id === o.target)?.name ?? '';
  if (t === 'strain') return view.world?.outbreak.strains[o.target]?.name ?? o.target;
  return o.target;
}
