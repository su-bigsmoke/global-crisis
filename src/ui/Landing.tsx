import { useEffect, useState } from 'react';
import type { Act } from './App';
import type { Session } from './net';
import { Icon } from './Icons';
import { ORGS } from './data';

export function Landing({ act, onSession }: { act: Act; onSession: (s: Session) => void }) {
  const params = new URLSearchParams(window.location.search);
  const invite = (params.get('join') || '').toUpperCase();
  const [name, setName] = useState(() => localStorage.getItem('gc.name') || '');
  const [code, setCode] = useState(invite);
  const [joinPassword, setJoinPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [seconds, setSeconds] = useState(180);
  const [aiFill, setAiFill] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!invite) return;
    act('peek', { code: invite }).then((r) => {
      const m = r.match as { hasPassword?: boolean } | undefined;
      if (m) setNeedsPassword(!!m.hasPassword);
    });
  }, [invite, act]);

  const remember = () => { try { localStorage.setItem('gc.name', name.trim()); } catch { /* ignore */ } };

  const create = async (solo = false) => {
    setBusy(true);
    remember();
    const r = await act('create', { name, password: password || undefined, orderSeconds: seconds, aiFill: solo ? true : aiFill, mode: solo ? 'skirmish' : undefined });
    if (r.ok) onSession({ code: r.code as string, token: r.token as string });
    setBusy(false);
  };
  const join = async () => {
    setBusy(true);
    remember();
    const r = await act('join', { code, name, password: joinPassword || undefined });
    if (r.ok) {
      onSession({ code: r.code as string, token: r.token as string });
      if (invite) window.history.replaceState(null, '', window.location.pathname);
    }
    setBusy(false);
  };

  return (
    <div className="landing">
      <header className="brand">
        <div className="brandmark"><Icon name="globe" size={28} /></div>
        <div>
          <div className="eyebrow">Multiplayer geopolitical strategy</div>
          <h1>GLOBAL <span>CRISIS</span></h1>
        </div>
      </header>
      <p className="intro">Four rival alliances. Two shadow networks. One real world on the edge. Negotiate, deceive and hold your regions through twelve rounds of crisis.</p>
      <div className="org-strip">
        {ORGS.map((o) => <span key={o.id} className="org-chip"><i style={{ background: o.color }} />{o.short}</span>)}
      </div>
      <div className="field wide-field">
        <label htmlFor="callsign">Your callsign</label>
        <input id="callsign" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="e.g. Commander Vale" autoComplete="nickname" />
      </div>
      <div className="entry-grid">
        <section className="panel entry">
          <div className="eyebrow">New private match</div>
          <h2>Open a command room</h2>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pw">Password (optional)</label>
              <input id="pw" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={64} type="password" autoComplete="new-password" />
            </div>
            <div className="field">
              <label htmlFor="secs">Round timer</label>
              <select id="secs" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
                {[120, 180, 240, 300].map((s) => <option key={s} value={s}>{s / 60} min</option>)}
              </select>
            </div>
          </div>
          <label className="check"><input type="checkbox" checked={aiFill} onChange={(e) => setAiFill(e.target.checked)} /> AI delegates fill empty organisations</label>
          <button className="primary wide" disabled={busy || !name.trim()} onClick={() => create()}>Create match <Icon name="chevron" /></button>
          <button className="secondary wide solo-btn" disabled={busy || !name.trim()} onClick={() => create(true)}>Play solo against AI rivals · skirmish <Icon name="chevron" /></button>
        </section>
        <section className="panel entry">
          <div className="eyebrow">Join existing match</div>
          <h2>Enter a command room</h2>
          <div className="field">
            <label htmlFor="code">Match code</label>
            <input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. 8F3K2A" maxLength={8} autoCapitalize="characters" />
          </div>
          {(needsPassword || !invite) && (
            <div className="field">
              <label htmlFor="jpw">Password{needsPassword ? '' : ' (if any)'}</label>
              <input id="jpw" value={joinPassword} onChange={(e) => setJoinPassword(e.target.value)} type="password" maxLength={64} />
            </div>
          )}
          <button className="secondary wide" disabled={busy || !code.trim() || !name.trim()} onClick={join}>Join match <Icon name="chevron" /></button>
        </section>
      </div>
      <footer className="landing-foot">
        <span>Real-world map: Natural Earth (public domain), Equal Earth projection.</span>
        <span>All organisations and threat mechanics are fictional.</span>
      </footer>
    </div>
  );
}
