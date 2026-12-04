// Client-side real-time clock. The server is authoritative; the client interpolates between views using
// the server's timestamp, and freezes everything while a ceasefire or pause holds time still.
import { useEffect, useState } from 'react';
import type { Order, Team, View } from './types';

let offset = 0; // server time minus local time
let lastServerNow = 0;

/** Call with every view received. */
export function syncClock(view: View | null) {
  if (!view || view.serverNow === lastServerNow) return;
  lastServerNow = view.serverNow;
  offset = view.serverNow - Date.now();
}

export const serverNow = () => Date.now() + offset;

/** "Game time": the server time, held still while operations are frozen. */
export function gameNow(view: View | null, now = serverNow()) {
  const f = view?.clock?.frozenAt;
  return f ? Math.min(now, f) : now;
}

/** Re-render every `ms` milliseconds with the current server time. */
export function useNow(ms = 250) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Command points right now (interpolated from the last view). */
export function cpNow(view: View, now = serverNow()) {
  const y = view.you;
  if (view.phase !== 'live' || view.paused) return Math.min(y.cpMax, y.cp);
  const dt = Math.max(0, (now - view.serverNow) / 1000);
  return Math.min(y.cpMax, y.cp + (dt * y.cpRate) / y.cpSeconds);
}

/** Seconds until the next command point (null when full). */
export function nextCpIn(view: View, now = serverNow()) {
  const cp = cpNow(view, now);
  if (cp >= view.you.cpMax) return null;
  return Math.ceil(((1 - (cp % 1)) * view.you.cpSeconds) / view.you.cpRate);
}

/** 0..1 progress of an operation. */
export function opProgress(view: View | null, op: Order, now = serverNow()) {
  if (op.done) return 1;
  const t = gameNow(view, now);
  return Math.max(0, Math.min(1, (t - op.startAt) / Math.max(1, op.endAt - op.startAt)));
}

export function opSecondsLeft(view: View | null, op: Order, now = serverNow()) {
  return Math.max(0, Math.ceil((op.endAt - gameNow(view, now)) / 1000));
}

/** Seconds until the cycle (or ceasefire) ends. */
export function cycleLeft(view: View, now = serverNow()) {
  const c = view.clock;
  if (!c) return null;
  if (view.phase === 'ceasefire' && c.ceasefireEndsAt) {
    const t = view.paused && c.pausedAt ? c.pausedAt : now;
    return Math.max(0, Math.ceil((c.ceasefireEndsAt - t) / 1000));
  }
  if (!c.cycleEndsAt) return null;
  return Math.max(0, Math.ceil((c.cycleEndsAt - gameNow(view, now)) / 1000));
}

/** Where a team is now: the region it stands in (or last left), the next region, and 0..1 along that hop. */
export function teamPosition(view: View | null, team: Team, now = serverNow()) {
  if (!team.dest || !team.path || team.path.length < 2 || !team.departAt || !team.arriveAt) {
    return { from: team.region, to: team.region, t: 0, moving: false, eta: 0 };
  }
  const t = gameNow(view, now);
  const hops = team.path.length - 1;
  const u = Math.max(0, Math.min(0.9999, (t - team.departAt) / Math.max(1, team.arriveAt - team.departAt))) * hops;
  const i = Math.floor(u);
  return { from: team.path[i], to: team.path[i + 1], t: u - i, moving: true, eta: Math.max(0, Math.ceil((team.arriveAt - t) / 1000)) };
}

/** Region the team is currently in (nearest hop while travelling). */
export function teamCurrentRegion(view: View | null, team: Team, now = serverNow()) {
  const pos = teamPosition(view, team, now);
  return pos.moving ? (pos.t < 0.5 ? pos.from : pos.to) : team.region;
}

export const fmt = (secs: number | null) => (secs == null ? '--:--' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`);
