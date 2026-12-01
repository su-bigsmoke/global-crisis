// Tiny synthesised sound effects (Web Audio, no files). Muted state is remembered per browser.
type Sfx = 'breaking' | 'alarm' | 'land' | 'start' | 'cycle' | 'event' | 'click' | 'tick' | 'blast' | 'win' | 'fail';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = (() => { try { return localStorage.getItem('gc-muted') === '1'; } catch { return false; } })();
const listeners = new Set<(m: boolean) => void>();
let lastAt: Record<string, number> = {};

function audio() {
  if (ctx) return ctx;
  const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.32;
  master.connect(ctx.destination);
  return ctx;
}

// Browsers only allow audio after a user gesture: unlock on the first click or key press.
if (typeof window !== 'undefined') {
  const unlock = () => { const a = audio(); if (a?.state === 'suspended') void a.resume(); };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem('gc-muted', m ? '1' : '0'); } catch { /* ignore */ }
  listeners.forEach((f) => f(m));
}
export function onMute(f: (m: boolean) => void) { listeners.add(f); return () => { listeners.delete(f); }; }

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.5, slideTo?: number) {
  const a = ctx!;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime + start);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + start + dur);
  g.gain.setValueAtTime(0.0001, a.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, a.currentTime + start + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + start + dur);
  o.connect(g).connect(master!);
  o.start(a.currentTime + start);
  o.stop(a.currentTime + start + dur + 0.05);
}

function noise(start: number, dur: number, gain = 0.5, lowpass = 900) {
  const a = ctx!;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master!);
  src.start(a.currentTime + start);
}

export function sfx(kind: Sfx) {
  if (muted) return;
  const a = audio();
  if (!a || a.state !== 'running') return;
  // Avoid machine-gunning the same sound when many things happen at once.
  const now = performance.now();
  if (now - (lastAt[kind] ?? 0) < (kind === 'tick' ? 400 : 250)) return;
  lastAt[kind] = now;
  switch (kind) {
    case 'breaking': // news sting: three rising stabs
      tone(523, 0, 0.16, 'sawtooth', 0.22); tone(659, 0.12, 0.16, 'sawtooth', 0.22); tone(784, 0.24, 0.45, 'sawtooth', 0.25);
      tone(196, 0, 0.7, 'triangle', 0.3);
      break;
    case 'alarm': // two-tone klaxon
      for (let i = 0; i < 3; i++) { tone(880, i * 0.28, 0.13, 'square', 0.12); tone(660, i * 0.28 + 0.14, 0.13, 'square', 0.12); }
      break;
    case 'land': tone(392, 0, 0.12, 'triangle', 0.35); tone(784, 0.07, 0.22, 'sine', 0.3); break;
    case 'start': tone(330, 0, 0.09, 'triangle', 0.25, 520); break;
    case 'cycle': tone(262, 0, 0.5, 'sine', 0.3); tone(392, 0.1, 0.6, 'sine', 0.25); tone(523, 0.2, 0.8, 'sine', 0.2); break;
    case 'event': // ominous swell
      tone(110, 0, 1.4, 'sawtooth', 0.18, 82); tone(165, 0.05, 1.3, 'triangle', 0.2); noise(0, 0.9, 0.18, 400);
      break;
    case 'blast': noise(0, 1.2, 0.9, 700); tone(70, 0, 0.9, 'sine', 0.6, 35); break;
    case 'click': tone(1200, 0, 0.04, 'square', 0.06); break;
    case 'tick': tone(1600, 0, 0.03, 'square', 0.05); break;
    case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.4, 'triangle', 0.25)); break;
    case 'fail': tone(330, 0, 0.3, 'sawtooth', 0.15, 220); tone(247, 0.25, 0.5, 'sawtooth', 0.15, 160); break;
  }
}
