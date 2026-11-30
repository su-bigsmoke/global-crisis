import { io, Socket } from 'socket.io-client';
import type { View } from './types';

const KEY = 'gc.session.v2';

export interface Session { code: string; token: string }

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && typeof s.code === 'string' && typeof s.token === 'string' ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: reconnection falls back to rejoining */
  }
}

export const socket: Socket = io({ autoConnect: true, transports: ['websocket', 'polling'] });

export type Reply = { ok?: boolean; error?: string; [k: string]: unknown };

export function call(event: string, payload: Record<string, unknown> = {}): Promise<Reply> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ error: 'Not connected to the server.' });
      return;
    }
    const timer = setTimeout(() => resolve({ error: 'The server did not respond.' }), 8000);
    socket.emit(event, payload, (r: Reply) => {
      clearTimeout(timer);
      resolve(r || { ok: true });
    });
  });
}

export function onView(fn: (v: View) => void) {
  socket.on('view', fn);
  return () => { socket.off('view', fn); };
}
