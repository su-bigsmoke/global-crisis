import { Emblem, nick } from './Factions';
import { useState } from 'react';
import type { Act } from './App';
import type { Selection, View, WorldGeo } from './types';
import { ORGS, STRAINS } from './data';
import { WorldMap } from './map/WorldMap';
import { Icon } from './Icons';

export function Lobby({ view, geo, act, leave }: { view: View; geo: WorldGeo | null; act: Act; leave: () => void }) {
  const [sel, setSel] = useState<Selection>(null);
  const [copied, setCopied] = useState(false);
  const me = view.players.find((p) => p.id === view.you.id);
  const isHost = view.hostId === view.you.id;
  const humans = view.players.filter((p) => !p.isAI);
  const link = `${window.location.origin}/?join=${view.code}`;
  const myChoice = view.you.preferred;

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };

  return (
    <div className="lobby">
      <header className="topbar">
        <div className="brand compact"><div className="brandmark"><Icon name="globe" /></div><b>GLOBAL <span>CRISIS</span></b></div>
        <div className="top-status"><span className="live-dot" />Lobby · Room <b>{view.code}</b> · {humans.length}/10 delegates</div>
        <button className="ghost" onClick={leave}>Leave</button>
      </header>
      <div className="lobby-grid">
        <section className="panel lobby-side">
          <div className="eyebrow">Choose your delegation</div>
          <p className="muted small">Pick an organisation or leave it open: on launch, empty organisations are filled first, then extra delegates join alliances. Two delegates at most per organisation.</p>
          <div className="org-cards">
            {ORGS.map((o) => {
              const who = humans.filter((p) => p.preferred === o.id);
              return (
                <button key={o.id} className={`org-card ${myChoice === o.id ? 'chosen' : ''}`} style={{ ['--c' as string]: o.color }}
                  onClick={() => act('chooseOrg', { org: myChoice === o.id ? null : o.id })}>
                  <span className="org-card-head"><Emblem org={o.id} size={30} /><b>{nick(o.id)}</b><small>{o.kind === 'network' ? 'Network' : 'Alliance'}</small></span>
                  <span className="org-card-name">{o.name}</span>
                  <span className="org-card-text">{o.tagline}</span>
                  <span className="org-card-bonus">{o.bonus.effect}</span>
                  <span className="org-card-who">{who.length ? who.map((p) => p.name).join(', ') : 'Open'}{who.length >= 2 ? ' · full' : ''}</span>
                </button>
              );
            })}
          </div>
          {(myChoice === 'FTM' || myChoice === 'PLF') && (
            <>
              <div className="eyebrow">Choose your strain</div>
              <p className="muted small">Satirical takes on famous outbreaks. Fictional, abstract, and each with one quirk. If you do not choose, you get a random one.</p>
              <div className="strain-picks">
                {STRAINS.map((s) => {
                  const mine = view.strainChoice?.[myChoice] === s.id;
                  const other = Object.entries(view.strainChoice ?? {}).find(([n, k]) => n !== myChoice && k === s.id)?.[0];
                  return (
                    <button key={s.id} className={`strain-pick ${mine ? 'chosen' : ''}`} disabled={!!other}
                      onClick={() => act('chooseStrain', { kind: s.id })} title={s.blurb}>
                      <b>{s.name}</b>
                      <small>after {s.parodyOf}, {s.era}</small>
                      <span>{s.quirk}</span>
                      {other && <em>taken by {other}</em>}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="eyebrow">Delegates</div>
          <ul className="roster">
            {humans.map((p) => (
              <li key={p.id}><i className={p.connected ? 'on' : ''} />{p.name}{p.isHost && <em>host</em>}<span>{p.preferred ?? 'auto'}</span></li>
            ))}
          </ul>
        </section>
        <main className="lobby-map">
          <WorldMap geo={geo} view={null} layer="political" selection={sel} onSelect={setSel} focus={null} />
        </main>
        <section className="panel lobby-side">
          <div className="eyebrow">Invite</div>
          <div className="invite"><code>{view.code}</code><button className="ghost" onClick={copy}><Icon name="copy" /> {copied ? 'Copied' : 'Copy link'}</button></div>
          <p className="muted small">{view.settings.hasPassword ? 'Password protected. Share the password separately.' : 'Anyone with the code can join.'}</p>
          <div className="eyebrow">Match settings</div>
          <div className="field">
            <label htmlFor="lm">Mode</label>
            <select id="lm" disabled={!isHost} value={view.settings.mode ?? 'full'} onChange={(e) => act('settings', { mode: e.target.value })}>
              <option value="full">Full campaign · 12 cycles</option>
              <option value="skirmish">Skirmish · 8 cycles, best for 1–3 players</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ld">AI rivals</label>
            <select id="ld" disabled={!isHost} value={view.settings.difficulty ?? 'normal'} onChange={(e) => act('settings', { difficulty: e.target.value })}>
              <option value="easy">Easy · slower, gentler rivals</option>
              <option value="normal">Normal</option>
              <option value="hard">Hard · faster, more ruthless rivals</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ls">Game speed</label>
            <select id="ls" disabled={!isHost} value={view.settings.speed ?? 'normal'} onChange={(e) => act('settings', { speed: e.target.value })}>
              <option value="normal">Standard · 2½-minute cycles (about 35 min)</option>
              <option value="fast">Blitz · 90-second cycles (about 20 min)</option>
            </select>
          </div>
          <label className="check"><input type="checkbox" disabled={!isHost} checked={view.settings.aiFill} onChange={(e) => act('settings', { aiFill: e.target.checked })} /> AI delegates for empty organisations</label>
          <div className="rules-brief">
            <b>Match format</b>
            <span>{(view.settings.mode ?? 'full') === 'skirmish' ? 'Skirmish · 8 cycles' : 'Full campaign · 12 cycles'} · empty seats go to AI rivals with their own leaders, who chat, bargain and betray (so you can play solo) · command points refill continuously · operations take time and show on the map · field teams to move · flashpoints to answer · 60-second ceasefires before cycles {(view.settings.ceasefires ?? [4, 7, 10]).join(', ')} · the host can pause.</span>
          </div>
          {isHost ? (
            <button className="primary wide" disabled={!view.settings.aiFill && humans.length < 6} onClick={() => act('start')}>
              Launch match <Icon name="chevron" />
            </button>
          ) : <p className="muted">Waiting for the host to launch…</p>}
          {!view.settings.aiFill && humans.length < 6 && <p className="muted small">Six delegates are needed without AI delegates.</p>}
          {me && <p className="muted small">You are <b>{me.name}</b>{myChoice ? <> — requesting <b>{myChoice}</b></> : ' — any organisation'}.</p>}
        </section>
      </div>
    </div>
  );
}
