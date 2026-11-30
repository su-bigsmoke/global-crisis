import { useCallback, useEffect, useState } from 'react';
import type { View, WorldGeo } from './types';
import { call, loadSession, onView, saveSession, socket } from './net';
import { syncClock } from './clock';
import { Landing } from './Landing';
import { Lobby } from './Lobby';
import { Game } from './Game';
import { ACTIONS } from '../../shared/rules.js';

const LABELS = ACTIONS as Record<string, { label: string }>;

export default function App() {
  const [view, setView] = useState<View | null>(null);
  const [geo, setGeo] = useState<WorldGeo | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [notice, setNotice] = useState('');
  const [ok, setOk] = useState('');
  const [resuming, setResuming] = useState(!!loadSession());

  useEffect(() => {
    fetch('/geo/world.json').then((r) => r.json()).then(setGeo).catch(() => setNotice('Could not load the world map data.'));
  }, []);

  useEffect(() => {
    const off = onView((v: View) => { syncClock(v); setView(v); });
    const resume = async () => {
      setConnected(true);
      const s = loadSession();
      if (!s) { setResuming(false); return; }
      const r = await call('resume', { code: s.code, token: s.token });
      if (r.error) { saveSession(null); setView(null); }
      setResuming(false);
    };
    const down = () => setConnected(false);
    socket.on('connect', resume);
    socket.on('disconnect', down);
    if (socket.connected) resume();
    return () => { off(); socket.off('connect', resume); socket.off('disconnect', down); };
  }, []);

  const toast = useCallback((msg: string) => {
    setNotice(msg);
    window.clearTimeout((toast as unknown as { t?: number }).t);
    (toast as unknown as { t?: number }).t = window.setTimeout(() => setNotice(''), 5000);
  }, []);

  /** Send an intent; show the server's error if it refuses. */
  const act = useCallback(async (event: string, payload: Record<string, unknown> = {}) => {
    const r = await call(event, payload);
    if (r.error) toast(r.error);
    else if (event === 'order' || event === 'move') {
      setOk(event === 'move' ? 'Team deployed' : `Started: ${LABELS[String(payload.action)]?.label ?? 'operation'}`);
      window.clearTimeout((setOk as unknown as { t?: number }).t);
      (setOk as unknown as { t?: number }).t = window.setTimeout(() => setOk(''), 2200);
    } else if (event === 'evolve') {
      setOk('Strain evolved');
      window.setTimeout(() => setOk(''), 2200);
    }
    return r;
  }, [toast]);

  const leave = useCallback(async () => {
    await call('leave');
    saveSession(null);
    setView(null);
  }, []);

  let screen;
  if (resuming) screen = <div className="splash">Reconnecting to your command room…</div>;
  else if (!view) screen = <Landing act={act} onSession={(s) => saveSession(s)} />;
  else if (view.phase === 'lobby') screen = <Lobby view={view} geo={geo} act={act} leave={leave} />;
  else screen = <Game view={view} geo={geo} act={act} leave={leave} />;

  return (
    <>
      {screen}
      {!connected && <div className="conn-banner">Connection lost — reconnecting…</div>}
      {ok && !notice && <div className="toast ok" role="status">{ok}</div>}
      {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
    </>
  );
}

export type Act = (event: string, payload?: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string; [k: string]: unknown }>;
