// Canvas animation layer drawn over the SVG map, in the same coordinate space (viewBox, "meet" scaling).
// Everything here is derived from consecutive views: new infections ripple, flights arc between hubs,
// collapses send a shockwave, cures send a green wave, operations launch and land, flashpoints flare.
import { useEffect, useRef } from 'react';
import type { View } from '../types';
import { COUNTRY, REGION_CENTROIDS, ROUTES, orgColor } from '../data';
import { actionRegion } from '../live';
import { NICK } from '../Factions';
import { STRAIN_COLORS, ACTIONS } from '../../../shared/rules.js';

type Box = { x: number; y: number; w: number; h: number };
type Fx =
  | { kind: 'ripple'; x: number; y: number; color: string; t0: number; dur: number; size: number }
  | { kind: 'flight'; ax: number; ay: number; bx: number; by: number; color: string; t0: number; dur: number }
  | { kind: 'label'; x: number; y: number; text: string; color: string; t0: number; dur: number }
  | { kind: 'sparks'; x: number; y: number; color: string; t0: number; dur: number; n: number; speed: number; seed: number }
  | { kind: 'screen'; color: string; t0: number; dur: number }
  | { kind: 'streak'; ax: number; ay: number; bx: number; by: number; color: string; t0: number; dur: number; n: number };

const COLORS = STRAIN_COLORS as Record<string, string>;
const DEFS = ACTIONS as Record<string, { target: string }>;
const LANDED: Record<string, string> = {
  investigate: 'INTEL +', counterintel: 'SWEEP', stabilise: 'STABILITY +', develop: 'INFRA +', outreach: 'INFLUENCE +', aid: 'AID DELIVERED',
  research: 'RESEARCH +', quarantine: 'QUARANTINE', lift: 'LIFTED', recover: 'RECOVERY +', leak: 'LEAKED', seed: 'RELEASED',
  organise: 'CELL +', agitate: 'PRESSURE +', conceal: 'HIDDEN', subvert: 'SUBVERTED', infiltrate: 'INFILTRATED', recruit: 'RECRUITED',
};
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
    // Operations: launch effects when one starts, a burst and a label when it lands.
    const pointOf = (o: { action: string; target: string | null; region?: string | null }) => {
      const t = DEFS[o.action]?.target;
      if (t === 'country' && o.target) return COUNTRY[o.target]?.label ?? null;
      const r = o.region ?? actionRegion(o.action, o.target);
      return r ? REGION_CENTROIDS[r] : null;
    };
    const home = (org: string) => {
      const own = Object.values(v.world!.regions).filter((r) => r.controller === org).sort((a, b) => b.value - a.value)[0];
      return own ? REGION_CENTROIDS[own.id] : null;
    };
    const prevOps = new Map((p.ops ?? []).map((o) => [o.id, o]));
    for (const o of v.ops ?? []) {
      const before = prevOps.get(o.id);
      const pt = pointOf(o);
      if (!pt) continue;
      const color = orgColor(o.org);
      if (!before && !o.done) {
        const h = home(o.org);
        if (h && ['aid', 'recover', 'stabilise', 'develop', 'outreach', 'quarantine'].includes(o.action) && Math.hypot(h[0] - pt[0], h[1] - pt[1]) > 30) {
          fx.current.push({ kind: 'streak', ax: h[0], ay: h[1], bx: pt[0], by: pt[1], color, t0: now, dur: 1600, n: o.action === 'aid' ? 5 : 3 });
        } else {
          fx.current.push({ kind: 'ripple', x: pt[0], y: pt[1], color, t0: now, dur: 1200, size: 26 });
        }
        if (o.action === 'seed' || o.action === 'agitate') fx.current.push({ kind: 'sparks', x: pt[0], y: pt[1], color, t0: now, dur: 1400, n: 14, speed: 30, seed: Math.random() * 1000 });
      }
      if (o.done && (!before || !before.done) && !o.cancelled) {
        fx.current.push({ kind: 'ripple', x: pt[0], y: pt[1], color, t0: now, dur: 1500, size: 54 });
        fx.current.push({ kind: 'sparks', x: pt[0], y: pt[1], color, t0: now, dur: 1300, n: 16, speed: 36, seed: Math.random() * 1000 });
        const label = LANDED[o.action];
        if (label && (o.org === v.you.org || o.playerId === v.you.id)) fx.current.push({ kind: 'label', x: pt[0], y: pt[1] - 10, text: label, color, t0: now, dur: 2200 });
      }
    }
    // Flashpoints: alarm when one opens, a burst in the winner's colour when answered, a red pulse when missed.
    const prevFp = new Map((p.flashpoints ?? []).map((f) => [f.id, f]));
    for (const f of v.flashpoints ?? []) {
      const before = prevFp.get(f.id);
      const c = COUNTRY[f.country]?.label ?? REGION_CENTROIDS[f.region];
      if (!before) {
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#ffb547', t0: now, dur: 1800, size: 90 });
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#ffb547', t0: now + 300, dur: 1800, size: 60 });
        fx.current.push({ kind: 'label', x: c[0], y: c[1] - 26, text: 'FLASHPOINT', color: '#ffc770', t0: now, dur: 2600 });
      } else if (before.status === 'open' && f.status === 'resolved') {
        const col = orgColor(f.resolvedBy);
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: col, t0: now, dur: 2000, size: 80 });
        fx.current.push({ kind: 'sparks', x: c[0], y: c[1], color: col, t0: now, dur: 1600, n: 26, speed: 48, seed: Math.random() * 1000 });
        fx.current.push({ kind: 'label', x: c[0], y: c[1] - 26, text: `${(NICK[f.resolvedBy ?? ''] ?? f.resolvedBy ?? '').toUpperCase()} RESPONDED`, color: col, t0: now, dur: 2600 });
      } else if (before.status === 'open' && f.status === 'expired') {
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: '#ff5a5a', t0: now, dur: 2400, size: 100 });
        fx.current.push({ kind: 'label', x: c[0], y: c[1] - 26, text: 'UNANSWERED', color: '#ff7a7a', t0: now, dur: 2600 });
      }
    }
    // World events: a set piece on the map.
    const prevWe = new Set((p.worldEvents ?? []).map((e) => e.id));
    for (const e of v.worldEvents ?? []) {
      if (prevWe.has(e.id)) continue;
      const c = e.country ? COUNTRY[e.country]?.label : e.region ? REGION_CENTROIDS[e.region] : null;
      const burst = (color: string, n = 3, size = 120) => {
        if (!c) return;
        for (let i = 0; i < n; i++) fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color, t0: now + i * 260, dur: 2200, size: size - i * 25 });
      };
      if (e.art === 'blast') {
        fx.current.push({ kind: 'screen', color: '#ff6a3c', t0: now, dur: 700 });
        burst('#ff5a3c', 4, 160);
        if (c) for (let i = 0; i < 3; i++) fx.current.push({ kind: 'sparks', x: c[0], y: c[1], color: ['#ffd23c', '#ff5a3c', '#fff'][i], t0: now + i * 120, dur: 1800, n: 30, speed: 70 + i * 20, seed: Math.random() * 1000 });
      } else if (e.art === 'festival') {
        if (c) ['#ff5ad1', '#5ae0ff', '#ffe45a', '#7dff8a', '#b36bff'].forEach((col, i) => {
          fx.current.push({ kind: 'sparks', x: c[0], y: c[1], color: col, t0: now + i * 350, dur: 1600, n: 18, speed: 50, seed: Math.random() * 1000 });
          fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: col, t0: now + i * 350, dur: 1600, size: 70 });
        });
      } else if (e.art === 'coup') {
        fx.current.push({ kind: 'screen', color: '#7a3cff', t0: now, dur: 900 });
        burst('#b36bff', 5, 140);
      } else if (e.art === 'flare') {
        fx.current.push({ kind: 'screen', color: '#fff3c0', t0: now, dur: 1600 });
      } else if (e.art === 'crash') {
        fx.current.push({ kind: 'screen', color: '#ff3355', t0: now, dur: 1200 });
      } else {
        burst(e.art === 'migration' ? '#ff9a5a' : e.art === 'rumour' ? '#5ae0b8' : '#9fc4ff', 3, 110);
        if (!c) fx.current.push({ kind: 'screen', color: '#6fb3ff', t0: now, dur: 900 });
      }
      if (c) fx.current.push({ kind: 'label', x: c[0], y: c[1] - 30, text: e.title.toUpperCase(), color: '#fff', t0: now + 200, dur: 3400 });
    }
    // Teams arriving.
    const prevTeams = new Map((p.teams ?? []).map((t) => [t.id, t]));
    for (const t of v.teams ?? []) {
      const before = prevTeams.get(t.id);
      if (before?.dest && !t.dest) {
        const c = REGION_CENTROIDS[t.region];
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: orgColor(t.org), t0: now, dur: 1400, size: 40 });
      }
    }
    // A new cycle: a soft sweep from every region you hold.
    if (v.round !== p.round) {
      for (const [id, r] of Object.entries(v.world.regions)) {
        if (r.controller !== v.you.org) continue;
        const c = REGION_CENTROIDS[id];
        fx.current.push({ kind: 'ripple', x: c[0], y: c[1], color: orgColor(r.controller), t0: now + Math.random() * 500, dur: 1600, size: 36 });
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
        } else if (e.kind === 'screen') {
          ctx.globalAlpha = 0.38 * (1 - t) * (t < 0.08 ? t / 0.08 : 1);
          ctx.fillStyle = e.color;
          ctx.fillRect(0, 0, rect.width, rect.height);
        } else if (e.kind === 'sparks') {
          ctx.fillStyle = e.color;
          for (let i = 0; i < e.n; i++) {
            const a = (i / e.n) * Math.PI * 2 + e.seed;
            const sp = e.speed * (0.6 + 0.4 * Math.sin(e.seed + i * 7.1) ** 2);
            const d = sp * (1 - (1 - t) ** 2);
            ctx.globalAlpha = (1 - t) * 0.95;
            ctx.beginPath();
            ctx.arc(X(e.x) + Math.cos(a) * d, Y(e.y) + Math.sin(a) * d + 8 * t * t, 1.8 * (1 - t) + 0.6, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (e.kind === 'streak') {
          const mx = (e.ax + e.bx) / 2;
          const my = Math.min(e.ay, e.by) - Math.hypot(e.bx - e.ax, e.by - e.ay) * 0.3;
          const at = (u: number) => [(1 - u) * (1 - u) * e.ax + 2 * (1 - u) * u * mx + u * u * e.bx, (1 - u) * (1 - u) * e.ay + 2 * (1 - u) * u * my + u * u * e.by];
          ctx.strokeStyle = e.color;
          ctx.lineWidth = 1.2;
          ctx.globalAlpha = 0.35 * (1 - t);
          ctx.setLineDash([2, 5]);
          ctx.beginPath();
          ctx.moveTo(X(e.ax), Y(e.ay));
          ctx.quadraticCurveTo(X(mx), Y(my), X(e.bx), Y(e.by));
          ctx.stroke();
          ctx.setLineDash([]);
          for (let i = 0; i < e.n; i++) {
            const u = Math.max(0, Math.min(1, t * 1.25 - i * 0.06));
            if (u <= 0 || u >= 1) continue;
            const [x, y] = at(u);
            const [x2, y2] = at(Math.max(0, u - 0.05));
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = e.color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(X(x2), Y(y2));
            ctx.lineTo(X(x), Y(y));
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(X(x), Y(y), 1.9, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (e.kind === 'label') {
          ctx.globalAlpha = t < 0.15 ? t / 0.15 : 1 - Math.max(0, (t - 0.6) / 0.4);
          ctx.fillStyle = e.color;
          ctx.font = '800 11px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.strokeStyle = 'rgba(6,10,18,0.85)';
          ctx.lineWidth = 3;
          ctx.strokeText(e.text, X(e.x), Y(e.y) - 18 * t);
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
