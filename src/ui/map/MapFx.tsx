// Canvas animation layer drawn over the SVG map, in the same coordinate space (viewBox, "meet" scaling).
// Everything here is derived from consecutive views: new infections ripple, flights arc between hubs,
// collapses send a shockwave, cures send a green wave, and resolved orders pulse where they landed.
import { useEffect, useRef } from 'react';
import type { View } from '../types';
import { COUNTRY, REGION_CENTROIDS, ROUTES, orgColor } from '../data';
import { STRAIN_COLORS, ACTIONS } from '../../../shared/rules.js';

type Box = { x: number; y: number; w: number; h: number };
type Fx =
  | { kind: 'ripple'; x: number; y: number; color: string; t0: number; dur: number; size: number }
  | { kind: 'flight'; ax: number; ay: number; bx: number; by: number; color: string; t0: number; dur: number }
  | { kind: 'label'; x: number; y: number; text: string; color: string; t0: number; dur: number };

const COLORS = STRAIN_COLORS as Record<string, string>;
const DEFS = ACTIONS as Record<string, { target: string }>;
const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function MapFx({ view, vb, enabled }: { view: View | null; vb: Box; enabled: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fx = useRef<Fx[]>([]);
  const vbRef = useRef(vb);
  const viewRef = useRef(view);
  const prev = useRef<View | null>(null);
  const tints = useRef<Record<string, string>>({});
  vbRef.current = vb;
  viewRef.current = view;

  // Route tint: a route carries the colour of a strain present at 5%+ in any of its regions.
  useEffect(() => {
    const ob = view?.world?.outbreak;
    const out: Record<string, string> = {};
    if (ob) {
      const hot: Record<string, string> = {};
      for (const [cid, vals] of Object.entries(ob.infection)) {
        vals.forEach((val, i) => { if ((val ?? 0) >= 5 && COUNTRY[cid].region) hot[COUNTRY[cid].region!] ||= COLORS[ob.columns[i]]; });
      }
      for (const r of ROUTES) { const h = r.regions.find((id) => hot[id]); if (h) out[r.id] = hot[h]; }
    }
    tints.current = out;
  }, [view]);

  // Derive one-off effects from the difference between consecutive views.
  useEffect(() => {
    const v = view;
    const p = prev.current;
    prev.current = v;
    if (!v?.world || !p?.world || reduced) return;
    const now = performance.now();
    const ob = v.world.outbreak;
    const pob = p.world.outbreak;
    const cols = ob.columns;
    for (const [id, vals] of Object.entries(ob.infection)) {
      const before = pob.infection[id] ?? [];
      vals.forEach((val, i) => {
        if (val != null && val >= 0.5 && (before[i] ?? 0) < 0.5) {
          const c = COUNTRY[id];
          fx.current.push({ kind: 'ripple', x: c.label[0], y: c.label[1], color: COLORS[cols[i]], t0: now, dur: 2200, size: 34 });
        }
      });
    }
    const seen = new Set(pob.flights.map((f) => `${f.from}${f.to}${f.at}`));
    for (const f of ob.flights) {
      if (seen.has(`${f.from}${f.to}${f.at}`)) continue;
      const a = COUNTRY[f.from].label;
      const b = COUNTRY[f.to].label;
      fx.current.push({ kind: 'flight', ax: a[0], ay: a[1], bx: b[0], by: b[1], color: COLORS[f.strain], t0: now, dur: 2600 });
    }
    for (const [id, r] of Object.entries(v.world.regions)) {
      if (r.collapsed && !p.world.regions[id]?.collapsed) {
        const c = REGION_CENTROIDS[id];
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#ff5a5a', t0: now, dur: 3200, size: 140 });
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#ff5a5a', t0: now + 350, dur: 3200, size: 100 });
        fx.current.push({ kind: 'label', x: c[0], y: c[1] - 14, text: 'COLLAPSE', color: '#ff7a7a', t0: now, dur: 3500 });
      }
      if (!r.collapsed && p.world.regions[id]?.collapsed) {
        const c = REGION_CENTROIDS[id];
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#4bc69a', t0: now, dur: 2800, size: 110 });
        fx.current.push({ kind: 'label', x: c[0], y: c[1] - 14, text: 'RECOVERED', color: '#7be0b8', t0: now, dur: 3200 });
      }
    }
    for (const [n, s] of Object.entries(ob.strains)) {
      if (s.cured && !pob.strains[n]?.cured) {
        for (const [id, vals] of Object.entries(ob.infection)) {
          const val = vals[cols.indexOf(n as never)];
          if (val != null && val >= 1) {
            const c = COUNTRY[id];
            fx.current.push({ kind: 'ripple', x: c.label[0], y: c.label[1], color: '#4bc69a', t0: now + Math.random() * 1500, dur: 2000, size: 30 });
          }
        }
      }
    }
    // A round resolved: pulse where this organisation's orders landed.
    if (v.round !== p.round) {
      for (const o of p.orders ?? []) {
        const t = DEFS[o.action]?.target;
        const pt = t === 'region' && o.target ? REGION_CENTROIDS[o.target] : t === 'country' && o.target ? COUNTRY[o.target]?.label : null;
        if (pt) fx.current.push({ kind: 'ripple', x: pt[0], y: pt[1], color: orgColor(o.org), t0: now + Math.random() * 600, dur: 1800, size: 46 });
      }
    }
    if (fx.current.length > 300) fx.current.splice(0, fx.current.length - 300);
  }, [view]);

  // Animation loop.
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const cv = canvas.current;
      if (!cv) return;
      const rect = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(rect.width * dpr) || cv.height !== Math.round(rect.height * dpr)) {
        cv.width = Math.round(rect.width * dpr);
        cv.height = Math.round(rect.height * dpr);
      }
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const b = vbRef.current;
      const k = Math.min(rect.width / b.w, rect.height / b.h);
      const ox = (rect.width - b.w * k) / 2 - b.x * k;
      const oy = (rect.height - b.h * k) / 2 - b.y * k;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const X = (x: number) => ox + x * k;
      const Y = (y: number) => oy + y * k;
      const v = viewRef.current;
      const ob = v?.world?.outbreak;

      if (!reduced && v?.world) {
        // Trade-route traffic: dots travelling between region centroids, tinted when the route carries infection.
        for (const route of ROUTES) {
          const pts = route.regions.map((id) => REGION_CENTROIDS[id]);
          const tint = tints.current[route.id] ?? 'rgba(210,225,245,0.55)';
          for (let s = 0; s < pts.length - 1; s++) {
            const [ax, ay] = pts[s];
            const [bx, by] = pts[s + 1];
            const mx = (ax + bx) / 2 - (by - ay) * 0.12;
            const my = (ay + by) / 2 + (bx - ax) * 0.12;
            for (let d = 0; d < 2; d++) {
              const t = ((now / 7000 + d / 2 + s * 0.17 + route.id.length * 0.05) % 1);
              const x = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * mx + t * t * bx;
              const y = (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * my + t * t * by;
              ctx.fillStyle = tint;
              ctx.globalAlpha = 0.25 + 0.5 * Math.sin(Math.PI * t);
              ctx.beginPath();
              ctx.arc(X(x), Y(y), 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      // Hotspots: pulsing glow on heavily affected countries.
      if (ob) {
        let drawn = 0;
        for (const [id, vals] of Object.entries(ob.infection)) {
          let best = 0;
          let col = '';
          vals.forEach((val, i) => { if (val != null && val > best) { best = val; col = COLORS[ob.columns[i]]; } });
          if (best < 12 || drawn > 90) continue;
          drawn++;
          const c = COUNTRY[id];
          const phase = reduced ? 0.5 : (Math.sin(now / 520 + c.label[0] * 0.05) + 1) / 2;
          const r = (3 + Math.min(10, best / 8)) * (0.85 + 0.35 * phase);
          const g = ctx.createRadialGradient(X(c.label[0]), Y(c.label[1]), 0, X(c.label[0]), Y(c.label[1]), r * 2.4);
          g.addColorStop(0, col);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 0.35 + 0.35 * phase;
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(X(c.label[0]), Y(c.label[1]), r * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // One-off effects.
      fx.current = fx.current.filter((e) => now - e.t0 < e.dur);
      for (const e of fx.current) {
        const t = (now - e.t0) / e.dur;
        if (t < 0) continue;
        if (e.kind === 'ripple') {
          ctx.strokeStyle = e.color;
          ctx.globalAlpha = (1 - t) * 0.9;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(X(e.x), Y(e.y), 4 + e.size * t, 0, Math.PI * 2);
          ctx.stroke();
        } else if (e.kind === 'flight') {
          const mx = (e.ax + e.bx) / 2;
          const my = Math.min(e.ay, e.by) - Math.hypot(e.bx - e.ax, e.by - e.ay) * 0.25;
          ctx.strokeStyle = e.color;
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = 0.5 * (1 - Math.max(0, t - 0.7) / 0.3);
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(X(e.ax), Y(e.ay));
          ctx.quadraticCurveTo(X(mx), Y(my), X(e.bx), Y(e.by));
          ctx.stroke();
          ctx.setLineDash([]);
          const u = Math.min(1, t / 0.75);
          const x = (1 - u) * (1 - u) * e.ax + 2 * (1 - u) * u * mx + u * u * e.bx;
          const y = (1 - u) * (1 - u) * e.ay + 2 * (1 - u) * u * my + u * u * e.by;
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(X(x), Y(y), 2.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (e.kind === 'label') {
          ctx.globalAlpha = t < 0.15 ? t / 0.15 : 1 - Math.max(0, (t - 0.6) / 0.4);
          ctx.fillStyle = e.color;
          ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(e.text, X(e.x), Y(e.y) - 18 * t);
        }
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [enabled]);

  return <canvas ref={canvas} className="map-fx" aria-hidden="true" />;
}
