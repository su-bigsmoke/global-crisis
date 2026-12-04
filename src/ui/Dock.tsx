// Command dock: labelled buttons with unread badges that open floating, draggable windows over the map
// (desktop) or the bottom sheet (phones and narrow tablets). Window positions are remembered per browser.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icons';
import { sfx } from './sound';

export type Win = 'outbreak' | 'diplomacy' | 'intelligence' | 'operations' | 'objectives' | 'factions' | 'sos';
export const WINDOWS: { id: Win; label: string; icon: string; key: string }[] = [
  { id: 'operations', label: 'Operations', icon: 'target', key: '1' },
  { id: 'outbreak', label: 'Outbreak', icon: 'pulse', key: '2' },
  { id: 'diplomacy', label: 'Diplomacy', icon: 'handshake', key: '3' },
  { id: 'intelligence', label: 'Intel', icon: 'eye', key: '4' },
  { id: 'objectives', label: 'Objectives', icon: 'flag', key: '5' },
  { id: 'factions', label: 'Factions', icon: 'users', key: '6' },
  { id: 'sos', label: 'SOS', icon: 'alert', key: '7' },
];

export function useIsDesktop() {
  const q = '(min-width: 961px)';
  const [ok, setOk] = useState(() => typeof window === 'undefined' || window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setOk(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return ok;
}

type Pos = { x: number; y: number };
const load = (): Record<string, Pos> => { try { return JSON.parse(localStorage.getItem('gc-windows') ?? '{}'); } catch { return {}; } };
const save = (p: Record<string, Pos>) => { try { localStorage.setItem('gc-windows', JSON.stringify(p)); } catch { /* ignore */ } };

/** Open/close/front-most state for the floating windows. */
export function useWindows() {
  const [open, setOpen] = useState<Win[]>([]);
  const toggle = useCallback((w: Win) => setOpen((o) => (o.includes(w) ? o.filter((x) => x !== w) : [...o, w])), []);
  const show = useCallback((w: Win) => setOpen((o) => [...o.filter((x) => x !== w), w]), []);
  const close = useCallback((w: Win) => setOpen((o) => o.filter((x) => x !== w)), []);
  const front = useCallback((w: Win) => setOpen((o) => (o[o.length - 1] === w ? o : [...o.filter((x) => x !== w), w])), []);
  return { open, toggle, show, close, front };
}

export function Dock({ open, onToggle, badges, active, guideOn = false }: {
  open: Win[]; onToggle: (w: Win) => void; badges: Partial<Record<Win, number | boolean>>; active?: Win | null; guideOn?: boolean;
}) {
  const list = guideOn ? WINDOWS : WINDOWS.filter((w) => w.id !== 'sos');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const w = list.find((x) => x.key === e.key);
      if (w) { e.preventDefault(); onToggle(w.id); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [list, onToggle]);
  return (
    <nav className="dock" aria-label="Command windows">
      {list.map((w) => {
        const b = badges[w.id];
        const on = open.includes(w.id) || active === w.id;
        return (
          <button key={w.id} className={`dock-btn ${w.id === 'sos' ? 'sos' : ''} ${on ? 'on' : ''} ${b ? 'attn' : ''}`} data-guide={`tab-${w.id}`}
            onClick={() => { sfx('click'); onToggle(w.id); }} title={`${w.label} (${w.key})`} aria-pressed={on}>
            <Icon name={w.icon} />
            <span>{w.label}</span>
            {b ? <i className="badge">{typeof b === 'number' ? b : '!'}</i> : null}
          </button>
        );
      })}
    </nav>
  );
}

/** A floating window dragged by its title bar and kept inside its container. */
export function FloatWindow({ id, title, icon, index, z, onClose, onFront, children }: {
  id: Win; title: string; icon: string; index: number; z: number; onClose: () => void; onFront: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos | null>(() => load()[id] ?? null);
  const [min, setMin] = useState(false);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const clampPos = (p: Pos) => {
    const parent = ref.current?.parentElement;
    if (!parent || !ref.current) return p;
    const W = parent.clientWidth; const H = parent.clientHeight;
    return { x: Math.max(0, Math.min(W - 120, p.x)), y: Math.max(0, Math.min(H - 40, p.y)) };
  };
  // First time: open beside the dock, cascading; afterwards: where the player left it.
  useLayoutEffect(() => {
    const W = ref.current?.parentElement?.clientWidth ?? 1000;
    setPos((p) => clampPos(p ?? { x: W - 460 - index * 28, y: 54 + index * 28 }));
  }, []);
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || !pos) return;
    onFront();
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setPos(clampPos({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    if (pos) save({ ...load(), [id]: pos });
  };
  return (
    <div ref={ref} className={`float-win ${min ? 'min' : ''}`} style={{ left: pos?.x ?? 0, top: pos?.y ?? 0, zIndex: 10 + z, visibility: pos ? 'visible' : 'hidden',
        maxHeight: Math.max(160, (ref.current?.parentElement?.clientHeight ?? 800) - (pos?.y ?? 0) - 64) }} onPointerDown={onFront}>
      <header onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => setMin((m) => !m)}>
        <Icon name={icon} /> <b>{title}</b>
        <span className="grip" aria-hidden>⋮⋮</span>
        <button onClick={() => setMin((m) => !m)} aria-label={min ? 'Expand' : 'Minimise'}><Icon name={min ? 'plus' : 'minus'} size={13} /></button>
        <button onClick={onClose} aria-label="Close"><Icon name="x" size={13} /></button>
      </header>
      {!min && <div className="float-body">{children}</div>}
    </div>
  );
}
