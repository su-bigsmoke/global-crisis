import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Layer, OrgId, Selection, Team, View, WorldGeo } from '../types';
import { COUNTRIES, COUNTRY, REGION, REGIONS, REGION_BBOX, REGION_CENTROIDS, ROUTES, NEUTRAL, NONPLAYABLE, ORG, orgColor } from '../data';
import membership from '../../../shared/membership.json';
import { Icon } from '../Icons';
import { MapFx } from './MapFx';
import { LiveLayer } from './LiveLayer';
import { Emblem, nick } from '../Factions';
import { STRAIN_COLORS } from '../../../shared/rules.js';

const STRAIN_COLOR = STRAIN_COLORS as Record<string, string>;

const ALLIANCES: OrgId[] = ['WATO', 'EAC', 'SCC', 'CEC'];
const BG = '#0c1520';

// ------------------------------------------------------------------ colour helpers
function hex(c: string) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  const f = (x: number, y: number) => Math.round(x + (y - x) * Math.max(0, Math.min(1, t))).toString(16).padStart(2, '0');
  return `#${f(r1, r2)}${f(g1, g2)}${f(b1, b2)}`;
}
const scale = (lo: string, hi: string) => (v: number) => mix(lo, hi, v / 100);
const threatScale = scale('#24303d', '#e2525c');
const intelScale = scale('#202a36', '#4f8df7');
const infraScale = scale('#202a36', '#58b8c8');

/** Starting alignment from the membership table (used before a match starts). */
const START_ALIGN: Record<string, { alliance: OrgId | null; contested: boolean; between?: OrgId[] }> = (() => {
  const out: Record<string, { alliance: OrgId | null; contested: boolean; between?: OrgId[] }> = {};
  const m = membership as { members: Record<string, Record<string, string[]>>; contested: { country: string; alliances: OrgId[] }[] };
  for (const [a, tiers] of Object.entries(m.members)) for (const ids of Object.values(tiers)) for (const id of ids) out[id] = { alliance: a as OrgId, contested: false };
  for (const c of m.contested) out[c.country] = { alliance: null, contested: true, between: c.alliances };
  return out;
})();

const pairId = (a: string, b: string) => `stripe-${[a, b].sort().join('-')}`;

export const LAYERS: { id: Layer; label: string }[] = [
  { id: 'outbreak', label: 'Outbreak' },
  { id: 'personal', label: 'Personal' },
  { id: 'political', label: 'Political control' },
  { id: 'regions', label: 'Strategic regions' },
  { id: 'diplomacy', label: 'Diplomatic relations' },
  { id: 'trade', label: 'Trade routes' },
  { id: 'threat', label: 'Threat pressure' },
  { id: 'intel', label: 'Intelligence' },
  { id: 'infra', label: 'Infrastructure' },
];

interface Props {
  geo: WorldGeo | null;
  view: View | null;
  layer: Layer;
  selection: Selection;
  onSelect: (s: Selection) => void;
  focus: { region: string; n: number } | null;
  deploy?: Team | null;
  onTeam?: (t: Team) => void;
}

type Box = { x: number; y: number; w: number; h: number };

export function WorldMap({ geo, view, layer, selection, onSelect, focus, deploy = null, onTeam }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const deployRef = useRef(deploy);
  deployRef.current = deploy;
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const W = geo?.width ?? 2000;
  const H = geo?.height ?? 973.4;
  const full = useMemo<Box>(() => ({ x: 0, y: 0, w: W, h: H }), [W, H]);
  const [vb, setVb] = useState<Box>(full);
  const [px, setPx] = useState(1); // map units per screen pixel
  const drag = useRef<{ pointers: Map<number, { x: number; y: number }>; moved: boolean; last?: { x: number; y: number }; dist?: number }>({ pointers: new Map(), moved: false });

  useEffect(() => setVb(full), [full]);

  // Track map units per pixel for constant-size strokes, markers and labels.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setPx(Math.max(vb.w / r.width, vb.h / r.height));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [vb.w, vb.h]);

  const clampBox = useCallback((b: Box): Box => {
    const w = Math.max(90, Math.min(W, b.w));
    const h = (w * H) / W;
    const x = Math.max(-w * 0.25, Math.min(W - w * 0.75, b.x));
    const y = Math.max(-h * 0.25, Math.min(H - h * 0.75, b.y));
    return { x, y, w, h };
  }, [W, H]);

  const toMap = (cx: number, cy: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setVb((b) => {
      const p = cx == null || cy == null ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : toMap(cx, cy);
      const w = Math.max(90, Math.min(W, b.w * factor));
      const k = w / b.w;
      return clampBox({ x: p.x - (p.x - b.x) * k, y: p.y - (p.y - b.y) * k, w, h: b.h * k });
    });
  };

  // Zoom to a region when asked.
  useEffect(() => {
    if (!focus) return;
    const bb = REGION_BBOX[focus.region];
    if (!bb) return;
    const pad = 40;
    let w = Math.max(bb[2] - bb[0] + pad * 2, ((bb[3] - bb[1] + pad * 2) * W) / H, 240);
    w = Math.min(W, w);
    const h = (w * H) / W;
    setVb(clampBox({ x: (bb[0] + bb[2]) / 2 - w / 2, y: (bb[1] + bb[3]) / 2 - h / 2, w, h }));
  }, [focus, W, H, clampBox]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const onPointerDown = (e: React.PointerEvent) => {
    const d = drag.current;
    d.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    d.moved = false;
    d.last = { x: e.clientX, y: e.clientY };
    if (d.pointers.size === 2) {
      const [a, b] = [...d.pointers.values()];
      d.dist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d.pointers.has(e.pointerId)) return;
    d.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (d.pointers.size === 2 && d.dist) {
      const [a, b] = [...d.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(d.dist / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
      d.dist = dist;
      d.moved = true;
      return;
    }
    if (!d.last) return;
    const dx = e.clientX - d.last.x;
    const dy = e.clientY - d.last.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) svgRef.current?.setPointerCapture(e.pointerId);
    d.moved = true;
    d.last = { x: e.clientX, y: e.clientY };
    setVb((b) => clampBox({ ...b, x: b.x - dx * px, y: b.y - dy * px }));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    d.pointers.delete(e.pointerId);
    if (d.pointers.size < 2) d.dist = undefined;
    if (d.pointers.size === 0) d.last = undefined;
  };
  // Read through refs: the memoised country layer keeps the first closure.
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const layerRef = useRef(layer);
  layerRef.current = layer;
  const click = (id: string) => {
    if (drag.current.moved) return;
    const c = COUNTRY[id];
    if (!c) return;
    if (layerRef.current === 'regions' && c.region) selectRef.current({ type: 'region', id: c.region });
    else selectRef.current({ type: 'country', id });
  };

  // ------------------------------------------------------------------ fills per layer
  const w = view?.world;
  const me = view?.you.org ?? null;
  const isNet = me === 'FTM' || me === 'PLF';
  const fills = useMemo(() => {
    const out: Record<string, string> = {};
    const align = w?.alignment ?? START_ALIGN;
    const ob = w?.outbreak;
    const myStrainIdx = isNet && ob && me ? ob.columns.indexOf(me) : -1;
    for (const c of COUNTRIES) {
      const r = c.region ? w?.regions[c.region] : undefined;
      let f = NONPLAYABLE;
      if (layer === 'personal') {
        if (c.playable && me) {
          if (isNet) {
            const inf = myStrainIdx >= 0 ? (ob?.infection[c.id]?.[myStrainIdx] ?? 0) : 0;
            const cells = r?.cells?.[me] ?? 0;
            if (r?.puppet === me) f = mix(BG, orgColor(me), 0.85);
            else if (inf >= 0.5) f = mix('#1c1824', orgColor(me), Math.min(1, 0.35 + inf / 50));
            else if (cells > 0) f = mix('#161c28', orgColor(me), 0.22 + 0.1 * cells);
            else f = '#16202c';
          } else {
            const a = align[c.id];
            const share = r?.controlShare?.[me] ?? 0;
            if (a?.alliance === me) {
              const inf = w?.influence[c.id]?.[me] ?? 60;
              f = mix(BG, orgColor(me), 0.52 + 0.43 * Math.min(1, (inf - 30) / 50));
            } else if (a?.contested && a.between?.includes(me)) {
              f = mix('#2b2414', orgColor(me), 0.45);
            } else if (share >= 15) {
              f = mix(BG, orgColor(me), 0.24);
            } else {
              f = '#16202c';
            }
          }
        } else if (!c.playable) {
          f = '#111923';
        }
      } else if (layer === 'outbreak') {
        if (c.playable) {
          const vals = ob?.infection[c.id];
          let best = 0;
          let col = '';
          let total = 0;
          vals?.forEach((v, i) => { if (v != null) { total += v; if (v > best) { best = v; col = STRAIN_COLOR[ob!.columns[i]]; } } });
          f = total >= 0.5 ? mix('#2a1c22', col, Math.min(1, 0.32 + total / 55)) : '#26303b';
        }
      } else if (layer === 'political' || layer === 'diplomacy') {
        if (c.playable) {
          const a = align[c.id];
          if (a?.alliance) {
            const inf = w?.influence[c.id]?.[a.alliance] ?? 60;
            f = mix(BG, orgColor(a.alliance), 0.5 + 0.45 * Math.min(1, (inf - 30) / 50));
          } else if (a?.contested && a.between) f = `url(#${pairId(a.between[0], a.between[1])})`;
          else f = NEUTRAL;
          if (layer === 'diplomacy' && !f.startsWith('url')) f = mix(BG, f, 0.45);
        }
      } else if (c.region) {
        if (layer === 'regions') {
          if (r?.controller) f = mix(BG, orgColor(r.controller), 0.72);
          else if (r?.contested) {
            const top = Object.entries(r.controlShare).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => k);
            f = `url(#${pairId(top[0], top[1])})`;
          } else if (!w) f = mix(BG, '#5a6b80', 0.35 + 0.05 * (REGIONS.findIndex((x) => x.id === c.region) % 6));
          else f = NEUTRAL;
        } else if (layer === 'trade') f = ROUTES.some((rt) => rt.regions.includes(c.region!)) ? '#33475d' : '#222c38';
        else if (layer === 'threat') f = threatScale(r?.pressure ?? 0);
        else if (layer === 'intel') f = intelScale(r?.intel ?? 0);
        else if (layer === 'infra') f = infraScale(r?.infra ?? 0);
        if (!c.playable) f = mix(f.startsWith('url') ? NEUTRAL : f, BG, 0.5);
      }
      out[c.id] = f;
    }
    return out;
  }, [w, layer, me, isNet]);

  const selectedRegion = selection?.type === 'region' ? selection.id : selection ? COUNTRY[selection.id]?.region : null;
  const selectedCountry = selection?.type === 'country' ? selection.id : null;
  const collapsed = w ? Object.values(w.regions).filter((r) => r.collapsed).map((r) => r.id) : [];

  const countryLayer = useMemo(() => {
    if (!geo) return null;
    return COUNTRIES.map((c) => (
      <path key={c.id} d={geo.countries[c.id]} fill={fills[c.id]} className={`country${c.playable ? '' : ' np'}`}
        onClick={() => click(c.id)} onMouseEnter={() => { if (deployRef.current && c.region) setHover(c.region); }}>
        <title>{`${c.name}${c.region ? ` — ${REGION[c.region]?.name}` : ''}${c.playable ? '' : ` (${c.status.replace('_', ' ')})`}${(() => {
          const vals = w?.outbreak.infection[c.id];
          if (!vals) return '';
          return vals.map((v, i) => (v != null && v >= 0.1 ? `\n${w!.outbreak.strains[w!.outbreak.columns[i]]?.name}: ${v.toFixed(1)}%` : '')).join('');
        })()}`}</title>
      </path>
    ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, fills, layer, w?.outbreak.infection]);

  const seats = useMemo(() => {
    const s: Record<string, [number, number]> = {};
    if (!w) return s;
    for (const a of ALLIANCES) {
      const own = Object.values(w.regions).filter((r) => r.controller === a).sort((x, y) => y.value - x.value)[0];
      if (own) s[a] = REGION_CENTROIDS[own.id];
    }
    for (const n of ['FTM', 'PLF'] as OrgId[]) {
      const known = Object.values(w.regions).filter((r) => (r.cells?.[n] ?? 0) > 0).sort((x, y) => (y.cells![n]! - x.cells![n]!))[0];
      if (known) s[n] = REGION_CENTROIDS[known.id];
    }
    return s;
  }, [w]);

  const curve = (a: [number, number], b: [number, number], bend = 0.18) => {
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    return `M${a[0]} ${a[1]}Q${mx - dy * bend} ${my + dx * bend} ${b[0]} ${b[1]}`;
  };

  const relationColor: Record<string, string> = {
    'non-aggression': '#9aa7b6', 'intel-sharing': '#6fa8ff', 'resource-exchange': '#6cc59a',
    'joint-operation': '#b48cf0', accord: '#e3c26b', hostile: '#e2525c',
  };

  const fs = 11 * px;
  const showCountryLabels = vb.w < 700;

  return (
    <div className="map-shell" ref={wrapRef}>
      <svg ref={svgRef} className={`world-map${deploy ? ' deploying' : ''}`} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet"
        role="img" aria-label="Interactive world map" style={{ ['--lw' as string]: `${2.6 * px}px` }} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onDoubleClick={(e) => zoomAt(0.5, e.clientX, e.clientY)}>
        <defs>
          {ALLIANCES.flatMap((a, i) => ALLIANCES.slice(i + 1).map((b) => (
            <pattern key={pairId(a, b)} id={pairId(a, b)} patternUnits="userSpaceOnUse" width={8 * px} height={8 * px}
              patternTransform="rotate(45)">
              <rect width={8 * px} height={8 * px} fill={mix(BG, orgColor(a), 0.7)} />
              <rect width={4 * px} height={8 * px} fill={mix(BG, orgColor(b), 0.7)} />
            </pattern>
          )))}
          <pattern id="collapsed" patternUnits="userSpaceOnUse" width={6 * px} height={6 * px} patternTransform="rotate(-45)">
            <rect width={1.6 * px} height={6 * px} fill="#ff6b6b" opacity="0.55" />
          </pattern>
        </defs>
        {geo && <path d={geo.sphere} fill={BG} stroke="#22344a" strokeWidth={px} />}
        {geo && <path d={geo.graticule} fill="none" stroke="#17263a" strokeWidth={0.8 * px} />}
        {!geo && <text x={W / 2} y={H / 2} textAnchor="middle" fill="#7c8da3" fontSize={24}>Loading world map…</text>}
        <g style={{ strokeWidth: 0.5 * px }}>{countryLayer}</g>

        {geo && collapsed.map((id) => (
          <g key={`c-${id}`} pointerEvents="none">
            {REGION[id].members.map((m) => <path key={m} d={geo.countries[m]} fill="url(#collapsed)" />)}
          </g>
        ))}

        {geo && (
          <g fill="none" pointerEvents="none">
            {REGIONS.map((r) => (
              <path key={r.id} d={geo.regionOutlines[r.id]} stroke={r.id === selectedRegion ? '#ffffff' : 'rgba(205,220,240,0.28)'}
                strokeWidth={(r.id === selectedRegion ? 2.2 : 0.9) * px} />
            ))}
          </g>
        )}

        {geo && w && (
          <g fill="none" pointerEvents="none">
            {Object.entries(w.outbreak.quarantine).filter(([, q]) => q).map(([id, q]) => (
              <path key={`q-${id}`} d={geo.regionOutlines[id]} className="quarantine-line" stroke={orgColor(q)}
                strokeWidth={2.4 * px} strokeDasharray={`${6 * px} ${4 * px}`} />
            ))}
          </g>
        )}

        {geo && selectedCountry && (
          <path d={geo.countries[selectedCountry]} fill="rgba(255,255,255,0.12)" stroke="#fff" strokeWidth={1.6 * px} pointerEvents="none" />
        )}

        {/* Microstates and small islands get a clickable marker. */}
        {geo && COUNTRIES.filter((c) => c.tiny && c.playable).map((c) => (
          <circle key={`t-${c.id}`} cx={c.label[0]} cy={c.label[1]} r={Math.min(4 * px, 6)} className="tiny-marker"
            fill={fills[c.id].startsWith('url') ? NEUTRAL : fills[c.id]} stroke={c.id === selectedCountry ? '#fff' : 'rgba(255,255,255,0.55)'}
            strokeWidth={0.8 * px} onClick={() => click(c.id)}>
            <title>{c.name}</title>
          </circle>
        ))}

        {layer === 'trade' && (
          <g fill="none" pointerEvents="none">
            {ROUTES.map((rt) => {
              const pts = rt.regions.map((id) => REGION_CENTROIDS[id]);
              const d = pts.slice(1).map((p, i) => curve(pts[i], p, 0.12)).join('');
              return <path key={rt.id} d={d} stroke={rt.kind === 'sea' ? '#e3c26b' : '#9cc0e0'} strokeWidth={2 * px}
                strokeDasharray={rt.kind === 'land' ? `${5 * px} ${4 * px}` : undefined} opacity="0.85" />;
            })}
          </g>
        )}

        {layer === 'diplomacy' && w && (
          <g fill="none" pointerEvents="none">
            {[...w.relations, ...(view?.treaties ?? []).filter((t) => t.status === 'active' && t.visibility === 'secret')
              .map((t) => ({ a: t.parties[0], b: t.parties[1], kind: t.kind, secret: true }))]
              .map((rel, i) => {
                const a = seats[rel.a];
                const b = seats[rel.b];
                if (!a || !b) return null;
                const secret = 'secret' in rel;
                return <path key={i} d={curve(a, b, 0.2 + (i % 3) * 0.05)} stroke={relationColor[rel.kind] ?? '#aaa'}
                  strokeWidth={(secret ? 1.6 : 2.4) * px}
                  strokeDasharray={rel.kind === 'hostile' ? `${6 * px} ${4 * px}` : secret ? `${2 * px} ${3 * px}` : undefined} />;
              })}
            {Object.entries(seats).map(([o, p]) => (
              <g key={o}>
                <circle cx={p[0]} cy={p[1]} r={7 * px} fill={orgColor(o)} stroke="#fff" strokeWidth={1.2 * px} />
                <text x={p[0]} y={p[1] - 11 * px} fontSize={fs} textAnchor="middle" className="map-label strong">{o}</text>
              </g>
            ))}
          </g>
        )}

        {(layer === 'intel' || layer === 'threat') && w && (
          <g pointerEvents="none">
            {Object.values(w.regions).map((r) => {
              const c = REGION_CENTROIDS[r.id];
              const cells = r.cells ? (Object.entries(r.cells) as [OrgId, number][]).filter(([, n]) => n > 0) : [];
              return (
                <g key={r.id}>
                  {layer === 'threat' && <text x={c[0]} y={c[1] + fs * 1.6} fontSize={fs} textAnchor="middle" className="map-label">{r.pressure}</text>}
                  {layer === 'intel' && cells.map(([n, k], i) => (
                    <g key={n}>
                      <circle cx={c[0] + (i - (cells.length - 1) / 2) * 16 * px} cy={c[1] + 16 * px} r={6 * px} fill={orgColor(n)} stroke="#0b1320" strokeWidth={px} />
                      <text x={c[0] + (i - (cells.length - 1) / 2) * 16 * px} y={c[1] + 16 * px + 3.5 * px} fontSize={9 * px} textAnchor="middle" fill="#fff" fontWeight={700}>{k}</text>
                    </g>
                  ))}
                </g>
              );
            })}
          </g>
        )}

        {layer === 'personal' && w && me && (
          <g pointerEvents="none">
            {Object.values(w.regions).map((r) => {
              const c = REGION_CENTROIDS[r.id];
              if (!c) return null;
              if (isNet) {
                const k = r.cells?.[me] ?? 0;
                if (!k) return null;
                return (
                  <g key={r.id}>
                    <circle cx={c[0]} cy={c[1] + 15 * px} r={6.5 * px} fill={orgColor(me)} stroke="#0b1320" strokeWidth={px} />
                    <text x={c[0]} y={c[1] + 18.5 * px} fontSize={9.5 * px} textAnchor="middle" fill="#fff" fontWeight={800}>{k}</text>
                  </g>
                );
              }
              const share = Math.round(r.controlShare?.[me] ?? 0);
              if (share < 15) return null;
              return <text key={r.id} x={c[0]} y={c[1] + fs * 1.4} fontSize={10 * px} textAnchor="middle" className="map-label" fill="#dbeaff">{share}%</text>;
            })}
            {(() => {
              const obj = view?.you.objective;
              const pt = obj?.country ? COUNTRY[obj.country]?.label : obj?.region ? REGION_CENTROIDS[obj.region] : null;
              if (!pt) return null;
              return (
                <g>
                  <circle cx={pt[0]} cy={pt[1]} r={20 * px} fill="none" stroke="#ffd166" strokeWidth={1.8 * px} strokeDasharray={`${4 * px} ${3 * px}`} />
                  <text x={pt[0]} y={pt[1] - 24 * px} fontSize={9.5 * px} textAnchor="middle" className="map-label strong" fill="#ffd166">GOAL</text>
                </g>
              );
            })()}
          </g>
        )}

        {(layer === 'regions' || layer === 'personal' || layer === 'threat' || layer === 'intel' || layer === 'infra' || layer === 'trade' || vb.w > 1200) && layer !== 'diplomacy' && (
          <g pointerEvents="none">
            {REGIONS.map((r) => {
              const c = REGION_CENTROIDS[r.id];
              const bb = REGION_BBOX[r.id];
              // Only label regions wide enough on screen to hold their name (avoids clutter in Europe).
              const fits = (bb[2] - bb[0]) / px > r.name.length * 6.2 * 0.9 || r.id === selectedRegion;
              if (!fits) return null;
              return <text key={r.id} x={c[0]} y={c[1]} fontSize={fs} textAnchor="middle" className={`map-label${r.id === selectedRegion ? ' strong' : ''}`}>{r.name}</text>;
            })}
          </g>
        )}

        {geo && view?.world && view.phase !== 'lobby' && (
          <LiveLayer view={view} px={px} deploy={deploy} hover={deploy ? hover : null} layer={layer} onTeam={(t) => { if (!drag.current.moved) onTeam?.(t); }} />
        )}
        {deploy && hover && geo && (
          <path d={geo.regionOutlines[hover]} fill="rgba(255,255,255,0.08)" stroke="#fff" strokeWidth={2 * px} pointerEvents="none" className="deploy-target" />
        )}

        {showCountryLabels && (
          <g pointerEvents="none">
            {COUNTRIES.filter((c) => c.playable && (c.mainBbox[2] - c.mainBbox[0]) > 55 * px).map((c) => (
              <text key={c.id} x={c.label[0]} y={c.label[1]} fontSize={10 * px} textAnchor="middle" className="map-label country-label">{c.name}</text>
            ))}
          </g>
        )}
      </svg>

      <MapFx view={view} vb={vb} enabled={!!view?.world} />
      <div className="map-controls">
        <button onClick={() => zoomAt(0.7)} aria-label="Zoom in"><Icon name="plus" /></button>
        <button onClick={() => zoomAt(1.4)} aria-label="Zoom out"><Icon name="minus" /></button>
        <button onClick={() => setVb(full)} aria-label="Reset view"><Icon name="reset" /></button>
      </div>
      <Legend layer={layer} hasWorld={!!w} me={me} isNet={isNet} names={Object.fromEntries((w ? w.outbreak.columns : []).map((n) => [n, w!.outbreak.strains[n].hidden ? `Unknown ${nick(n)} strain` : `${w!.outbreak.strains[n].name} (${nick(n)})`]))} />
    </div>
  );
}

const Legend = memo(function Legend({ layer, hasWorld, me, isNet, names }: { layer: Layer; hasWorld: boolean; me: OrgId | null; isNet: boolean; names: Record<string, string> }) {
  const sw = (bg: string, label: string, extra?: string) => (
    <span className="legend-item" key={label}><i style={{ background: bg }} className={extra} />{label}</span>
  );
  const fac = (o: string, suffix = '') => (
    <span className="legend-item faction" key={o + suffix}><Emblem org={o} size={14} />{nick(o)}{suffix}</span>
  );
  let items: JSX.Element[] = [];
  let title = LAYERS.find((l) => l.id === layer)?.label ?? '';
  if (layer === 'personal') {
    if (me && isNet) {
      items = [fac(me, ' cells / puppet'), sw(`linear-gradient(90deg,#1c1824,${STRAIN_COLOR[me] ?? orgColor(me)})`, 'Your strain', 'wide'),
        sw('repeating-linear-gradient(90deg,#ffd166 0 4px,transparent 4px 7px)', 'Secret goal', 'line'), sw('#16202c', 'Unreached')];
    } else if (me) {
      items = [fac(me), sw(mix('#2b2414', orgColor(me), 0.45), 'Contested / your stake'),
        sw('repeating-linear-gradient(90deg,#ffd166 0 4px,transparent 4px 7px)', 'Secret goal', 'line'), sw('#16202c', 'Other territory')];
    }
    title += ' — your faction, goals, ops and teams';
  } else if (layer === 'outbreak') {
    items = [sw(`linear-gradient(90deg,#3a2028,${STRAIN_COLOR.FTM})`, names.FTM ?? 'FTM strain', 'wide'), sw(`linear-gradient(90deg,#3a2030,${STRAIN_COLOR.PLF})`, names.PLF ?? 'PLF strain', 'wide'),
      sw('#26303b', 'No known cases'), sw('repeating-linear-gradient(90deg,#9fb3cc 0 5px,transparent 5px 8px)', 'Quarantine', 'line'),
      sw('radial-gradient(circle,#ff7a7a,transparent 70%)', 'Hotspot')];
    title += ' — strains you know about';
  } else if (layer === 'political' || layer === 'diplomacy') {
    items = [...ALLIANCES.map((a) => fac(a)), sw(NEUTRAL, 'Neutral'), sw('repeating-linear-gradient(45deg,#4f8df7 0 4px,#d5a33b 4px 8px)', 'Contested'), sw(NONPLAYABLE, 'Disputed / dependency')];
    if (layer === 'diplomacy') {
      items.push(sw('#e3c26b', 'Accord', 'line'), sw('#9aa7b6', 'Non-aggression', 'line'), sw('#6fa8ff', 'Intel sharing', 'line'),
        sw('#6cc59a', 'Resources', 'line'), sw('#b48cf0', 'Joint operation', 'line'), sw('#e2525c', 'Hostile', 'line dashed'));
    }
    if (!hasWorld) title += ' — starting alignment';
  } else if (layer === 'regions') {
    items = [...ALLIANCES.map((a) => fac(a)), sw(NEUTRAL, 'Uncontrolled'), sw('repeating-linear-gradient(45deg,#4f8df7 0 4px,#22a58b 4px 8px)', 'Contested'),
      sw('repeating-linear-gradient(-45deg,#ff6b6b 0 2px,transparent 2px 6px)', 'Collapsed')];
  } else if (layer === 'trade') {
    items = [sw('#e3c26b', 'Sea route', 'line'), sw('#9cc0e0', 'Land corridor', 'line dashed'), sw('#33475d', 'Region on a route')];
  } else if (layer === 'threat') {
    items = [sw('linear-gradient(90deg,#24303d,#e2525c)', 'Abstract pressure 0 → 100', 'wide'), sw('repeating-linear-gradient(-45deg,#ff6b6b 0 2px,transparent 2px 6px)', 'Collapsed')];
  } else if (layer === 'intel') {
    items = [sw('linear-gradient(90deg,#202a36,#4f8df7)', 'Your coverage 0 → 100', 'wide'), fac('FTM', ' cells'), fac('PLF', ' cells')];
  } else if (layer === 'infra') {
    items = [sw('linear-gradient(90deg,#202a36,#58b8c8)', 'Infrastructure 0 → 100', 'wide')];
  }
  return <div className="map-legend"><b>{title}</b><div>{items}</div></div>;
});
