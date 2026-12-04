// Real-time SVG layer: field teams moving along borders, operations filling up where they will land,
// flashpoints counting down. It re-renders on its own clock so the rest of the map stays still.
import { memo } from 'react';
import type { Flashpoint, Layer, Order, Team, View } from '../types';
import { COUNTRY, REGION_CENTROIDS, orgColor } from '../data';
import { gameNow, opProgress, teamPosition, useNow } from '../clock';
import { MapEmblem, nick } from '../Factions';
import { ACTION_DEFS, actionRegion, pathBetween, teamGlyph, travelSeconds } from '../live';

type Pt = [number, number];

const OP_GLYPH: Record<string, string> = {
  investigate: '◎', counterintel: '⊘', stabilise: '▲', develop: '▣', outreach: '✦', aid: '+', research: '⚗', quarantine: '▢',
  lift: '▢', recover: '↺', accuse: '!', leak: '✉', seed: '✺', organise: '◆', agitate: '✸', conceal: '◌', subvert: '⚑',
  infiltrate: '◐', recruit: '◆',
};

function opPoint(o: Order): Pt | null {
  const t = ACTION_DEFS[o.action]?.target;
  if (t === 'country' && o.target) return COUNTRY[o.target]?.label ?? null;
  const r = o.region ?? actionRegion(o.action, o.target);
  return r ? REGION_CENTROIDS[r] : null;
}

/** Spread several markers standing in the same region around its centroid. */
function slot(base: Pt, i: number, n: number, px: number): Pt {
  if (n <= 1) return [base[0], base[1] + 14 * px];
  const a = Math.PI / 2 + (i - (n - 1) / 2) * 0.62;
  const r = 20 * px;
  return [base[0] + Math.cos(a) * r * 1.5, base[1] + Math.sin(a) * r];
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export const LiveLayer = memo(function LiveLayer({ view, px, deploy, hover, layer, onTeam }: {
  view: View; px: number; deploy: Team | null; hover: string | null; layer?: Layer; onTeam: (t: Team) => void;
}) {
  const now = useNow(120);
  const t = gameNow(view, now);
  const personal = layer === 'personal';
  const me = view.you.org;
  const teams = (view.teams ?? []).filter((tm) => !personal || tm.mine);
  const ops = (view.ops ?? []).filter((o) => (!o.done || t - o.endAt < 1200) && (!personal || o.org === me));
  const fps = (view.flashpoints ?? []).filter((f) => (f.status === 'open' || (!personal && t - (f.resolvedAt ?? f.expiresAt) < 4000) || (personal && f.resolvedBy === me && t - (f.resolvedAt ?? f.expiresAt) < 4000)));

  // Resting teams per region, for spreading them out.
  const resting: Record<string, Team[]> = {};
  for (const tm of teams) if (!tm.dest) (resting[tm.region] ||= []).push(tm);
  for (const list of Object.values(resting)) list.sort((a, b) => (a.org + a.id).localeCompare(b.org + b.id));

  const teamXY = (tm: Team): Pt => {
    const pos = teamPosition(view, tm, now);
    if (!pos.moving) {
      const list = resting[tm.region] ?? [tm];
      return slot(REGION_CENTROIDS[tm.region], list.indexOf(tm), list.length, px);
    }
    return lerp(REGION_CENTROIDS[pos.from], REGION_CENTROIDS[pos.to], pos.t);
  };

  const R = 8 * px;
  const ring = (cx: number, cy: number, r: number, frac: number, color: string, w: number, key?: string) => {
    const c = 2 * Math.PI * r;
    return <circle key={key} cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={w} strokeDasharray={`${c * frac} ${c}`}
      transform={`rotate(-90 ${cx} ${cy})`} strokeLinecap="round" />;
  };

  // Deploy preview: path and travel time from the picked team to the hovered region.
  let preview: JSX.Element | null = null;
  if (deploy && hover) {
    const tm = teams.find((x) => x.id === deploy.id) ?? deploy;
    const pos = teamPosition(view, tm, now);
    const from = pos.moving ? (pos.t < 0.5 ? pos.from : pos.to) : tm.region;
    const path = pathBetween(from, hover);
    const pts = [teamXY(tm), ...path.slice(1).map((id) => REGION_CENTROIDS[id])];
    const end = pts[pts.length - 1];
    preview = (
      <g className="deploy-preview">
        <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#fff" strokeWidth={2 * px} strokeDasharray={`${6 * px} ${5 * px}`} className="march" style={{ ['--d' as string]: `${-22 * px}` }} />
        <circle cx={end[0]} cy={end[1]} r={12 * px} fill="none" stroke="#fff" strokeWidth={1.5 * px} className="target-pulse" />
        <text x={end[0]} y={end[1] - 16 * px} fontSize={12 * px} textAnchor="middle" className="map-label strong">{travelSeconds(view, from, hover, tm.kind)}s</text>
      </g>
    );
  }

  const regions = view.world?.regions ?? {};
  const missionRegions = new Map((view.missions ?? []).filter((m) => m.status === 'open' && m.region).map((m) => [m.region!, m]));
  return (
    <g className="live-layer">
      {/* What each region is worth, who holds it, puppet regimes and mission targets. */}
      <g pointerEvents="none" className="value-layer">
        {Object.values(regions).map((r) => {
          const c = REGION_CENTROIDS[r.id];
          if (!c) return null;
          const y = c[1] - 24 * px;
          const color = r.puppet ? orgColor(r.puppet) : r.controller ? orgColor(r.controller) : '#8da2bd';
          const ms = missionRegions.get(r.id);
          const holder = r.puppet ?? r.controller;
          const showBadge = !personal || holder === me || (me && (r.cells?.[me] ?? 0) > 0);
          return (
            <g key={r.id}>
              {ms && (
                <g className={`mission-ring ${ms.met ? 'met' : ''}`}>
                  <circle cx={c[0]} cy={c[1]} r={34 * px} fill="none" stroke={ms.met ? '#4bc69a' : '#ffd166'} strokeWidth={2 * px} strokeDasharray={`${7 * px} ${5 * px}`} className="spin" style={{ transformOrigin: `${c[0]}px ${c[1]}px` }} />
                  <text x={c[0]} y={c[1] + 48 * px} fontSize={10 * px} textAnchor="middle" className="map-label strong" fill={ms.met ? '#8ff0c8' : '#ffd98a'}>MISSION +{ms.points}</text>
                </g>
              )}
              {showBadge && (() => {
                const bw = (holder ? 40 : 30) * px;
                return (
                  <g>
                    <rect x={c[0] - bw / 2} y={y - 8.5 * px} width={bw} height={17 * px} rx={8.5 * px} fill="rgba(7,12,20,0.86)" stroke={color} strokeWidth={1.2 * px} />
                    {holder && <MapEmblem org={holder} x={c[0] - bw / 2 + 8.5 * px} y={y} r={7 * px} />}
                    <text x={c[0] + (holder ? 6 * px : 0)} y={y + 3.3 * px} fontSize={10 * px} textAnchor="middle" fill={color} fontWeight={800}>{r.puppet ? '♛' : '★'}{r.value}</text>
                  </g>
                );
              })()}
            </g>
          );
        })}
      </g>
      {/* Operations: a ring fills while the operation runs; it flashes when it lands. */}
      <g pointerEvents="none">
        {ops.map((o) => {
          const p = opPoint(o);
          if (!p) return null;
          const prog = opProgress(view, o, now);
          const color = orgColor(o.org);
          const landed = o.done || prog >= 1;
          const own = o.org === me;
          const r = (own ? 11 : 8) * px;
          return (
            <g key={o.id} className={`op-marker ${landed ? 'landed' : ''} ${o.action}`} opacity={own ? 1 : 0.75}>
              {o.action === 'investigate' && !landed && (
                <g className="sweep" style={{ transformOrigin: `${p[0]}px ${p[1]}px` }}>
                  <path d={`M${p[0]} ${p[1]} L${p[0] + 34 * px} ${p[1]} A${34 * px} ${34 * px} 0 0 0 ${p[0] + 34 * px * Math.cos(-0.7)} ${p[1] + 34 * px * Math.sin(-0.7)} Z`} fill={color} opacity="0.22" />
                </g>
              )}
              {(o.action === 'aid' || o.action === 'recover' || o.action === 'stabilise' || o.action === 'develop') && !landed && (
                <circle cx={p[0]} cy={p[1]} r={r * 2.2} fill="none" stroke={color} strokeWidth={px} className="breathe" />
              )}
              {(o.action === 'agitate' || o.action === 'subvert' || o.action === 'seed') && !landed && (
                <circle cx={p[0]} cy={p[1]} r={r * 1.9} fill="none" stroke={color} strokeWidth={1.2 * px} strokeDasharray={`${2 * px} ${3 * px}`} className="spin" style={{ transformOrigin: `${p[0]}px ${p[1]}px` }} />
              )}
              <circle cx={p[0]} cy={p[1]} r={r} fill="rgba(8,14,22,0.82)" stroke="rgba(255,255,255,0.18)" strokeWidth={px} />
              {ring(p[0], p[1], r, prog, color, 2.6 * px)}
              <text x={p[0]} y={p[1] + 4 * px} fontSize={11 * px} textAnchor="middle" fill={color} fontWeight={700}>{OP_GLYPH[o.action] ?? '•'}</text>
              {landed && <circle cx={p[0]} cy={p[1]} r={r} fill="none" stroke={color} strokeWidth={2 * px} className="land-burst" style={{ transformOrigin: `${p[0]}px ${p[1]}px` }} />}
            </g>
          );
        })}
      </g>

      {/* Flashpoints: a hazard marker with a countdown ring. */}
      <g>
        {fps.map((f: Flashpoint) => {
          const c = COUNTRY[f.country]?.label ?? REGION_CENTROIDS[f.region];
          const frac = Math.max(0, Math.min(1, (f.expiresAt - t) / Math.max(1, f.expiresAt - f.createdAt)));
          const left = Math.max(0, Math.ceil((f.expiresAt - t) / 1000));
          const open = f.status === 'open';
          const color = open ? (left <= 15 ? '#ff5a5a' : '#ffb547') : f.status === 'resolved' ? orgColor(f.resolvedBy) : '#8a96a6';
          const s = 13 * px;
          return (
            <g key={f.id} className={`flash-marker ${f.status} ${open && left <= 15 ? 'urgent' : ''}`} pointerEvents="none">
              {open && <circle cx={c[0]} cy={c[1]} r={s * 1.2} fill={color} opacity="0.18" className="flash-glow" style={{ transformOrigin: `${c[0]}px ${c[1]}px` }} />}
              {open && ring(c[0], c[1], s * 1.25, frac, color, 2.2 * px)}
              <path d={`M${c[0]} ${c[1] - s * 0.85} L${c[0] + s * 0.8} ${c[1] + s * 0.6} L${c[0] - s * 0.8} ${c[1] + s * 0.6} Z`} fill={color} stroke="#0b1320" strokeWidth={px} />
              <text x={c[0]} y={c[1] + s * 0.42} fontSize={11 * px} textAnchor="middle" fill="#0b1320" fontWeight={900}>!</text>
              {open && <text x={c[0]} y={c[1] - s * 1.55} fontSize={10.5 * px} textAnchor="middle" className="map-label strong">{left}s</text>}
              {f.status === 'resolved' && <text x={c[0]} y={c[1] - s * 1.5} fontSize={10.5 * px} textAnchor="middle" className="map-label strong">{nick(f.resolvedBy)} ✓</text>}
            </g>
          );
        })}
      </g>

      {/* Field teams: trails while travelling, glyph tokens that glide between regions. */}
      <g>
        {teams.filter((tm) => tm.dest && tm.path).map((tm) => {
          const pos = teamPosition(view, tm, now);
          const path = tm.path!;
          const i = path.indexOf(pos.to);
          const rest = [teamXY(tm), ...path.slice(Math.max(1, i)).map((id) => REGION_CENTROIDS[id])];
          const end = REGION_CENTROIDS[tm.dest!];
          return (
            <g key={`trail-${tm.id}`} pointerEvents="none" opacity={tm.mine ? 0.9 : 0.5}>
              <polyline points={rest.map((p) => p.join(',')).join(' ')} fill="none" stroke={orgColor(tm.org)} strokeWidth={1.6 * px}
                strokeDasharray={`${4 * px} ${4 * px}`} className="march" style={{ ['--d' as string]: `${-16 * px}` }} />
              <circle cx={end[0]} cy={end[1]} r={6 * px} fill="none" stroke={orgColor(tm.org)} strokeWidth={1.2 * px} className="target-pulse" />
              {tm.mine && <text x={end[0]} y={end[1] - 10 * px} fontSize={10 * px} textAnchor="middle" className="map-label">{pos.eta}s</text>}
            </g>
          );
        })}
        {teams.map((tm) => {
          const [x, y] = teamXY(tm);
          const color = orgColor(tm.org);
          const picked = deploy?.id === tm.id;
          const rival = !tm.mine && (tm.org === 'FTM' || tm.org === 'PLF');
          return (
            <g key={tm.id} className={`team-token ${tm.mine ? 'mine' : ''} ${picked ? 'picked' : ''} ${tm.dest ? 'moving' : ''}`}
              style={{ transform: `translate(${x}px, ${y}px)` }} onClick={(e) => { e.stopPropagation(); onTeam(tm); }}>
              <title>{`${tm.org} ${tm.label}${tm.dest ? ' (moving)' : ''}${tm.mine ? ' — click, then click a region to send it' : ''}`}</title>
              {picked && <circle r={R * 2} fill="none" stroke="#fff" strokeWidth={1.5 * px} className="picked-halo" />}
              <circle r={R * 1.5} fill="transparent" />
              <circle r={R} fill={rival ? '#1a0f14' : color} stroke={tm.mine ? '#fff' : rival ? color : 'rgba(10,16,26,0.9)'} strokeWidth={(tm.mine ? 1.8 : 1.2) * px} />
              <text y={3.8 * px} fontSize={10.5 * px} textAnchor="middle" fill={rival ? color : '#0b1320'} fontWeight={800} pointerEvents="none">{teamGlyph(tm)}</text>
            </g>
          );
        })}
      </g>
      {preview}
    </g>
  );
});
