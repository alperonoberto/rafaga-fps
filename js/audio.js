// Sonidos sintetizados al vuelo: no hay archivos de audio.
let ctx, master, noise;
const ear = { x: 0, y: 0, z: 0, yaw: 0 };
let volume = 0.6;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
export function listen(p, yaw) { ear.x = p.x; ear.y = p.y; ear.z = p.z; ear.yaw = yaw; }

function out(gain, at) {
  const g = ctx.createGain();
  let vol = gain, pan = 0;
  if (at) {
    const dx = at[0] - ear.x, dy = at[1] - ear.y, dz = at[2] - ear.z, d = Math.hypot(dx, dy, dz);
    vol *= 1 / (1 + d * d * 0.006);
    pan = d > 0.5 ? ((Math.cos(ear.yaw) * dx - Math.sin(ear.yaw) * dz) / d) * 0.8 : 0;
  }
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  g.connect(p).connect(master);
  g.vol = vol;
  return g;
}
const ready = () => ctx && ctx.state === 'running' && volume > 0;

function hiss(gain, dur, type, f0, f1, at, q = 0.8) {
  const g = out(gain, at);
  if (g.vol < 0.004) return;
  const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(g.vol, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  s.connect(f).connect(g);
  s.start(t, Math.random() * 0.5, dur + 0.02);
}
function tone(gain, dur, type, f0, f1, at, delay = 0) {
  const g = out(gain, at);
  if (g.vol < 0.004) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(g.vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(g);
  o.start(t); o.stop(t + dur + 0.02);
}

const SHOTS = [
  (a) => { hiss(0.5, 0.11, 'lowpass', 5200, 700, a); tone(0.4, 0.09, 'square', 320, 90, a); },
  (a) => { hiss(0.42, 0.09, 'lowpass', 4200, 500, a); tone(0.3, 0.07, 'sawtooth', 210, 70, a); },
  (a) => { hiss(0.95, 0.28, 'lowpass', 3600, 180, a); tone(0.7, 0.2, 'triangle', 170, 42, a); },
  (a) => { tone(0.28, 0.12, 'sawtooth', 1150, 260, a); hiss(0.12, 0.08, 'highpass', 3000, 5000, a); },
  (a) => { hiss(0.6, 0.4, 'bandpass', 500, 1700, a, 0.6); tone(0.6, 0.22, 'triangle', 130, 45, a); },
  (a) => { hiss(0.85, 0.35, 'lowpass', 8000, 300, a); tone(0.45, 0.4, 'sawtooth', 1500, 60, a); },
];

export const sfx = {
  shot: (w, at) => ready() && SHOTS[w](at),
  boom: (w, at) => {
    if (!ready()) return;
    if (w === 4) { hiss(1.3, 0.65, 'lowpass', 1700, 60, at); tone(1, 0.5, 'sine', 120, 28, at); } else hiss(0.22, 0.1, 'bandpass', 2400, 700, at);
  },
  hit: (head) => ready() && tone(0.3, 0.07, 'square', head ? 1750 : 1050, head ? 1900 : 900),
  kill: () => { if (ready()) [660, 880, 1320].forEach((f, i) => tone(0.28, 0.14, 'triangle', f, f, null, i * 0.06)); },
  hurt: () => { if (ready()) { hiss(0.4, 0.12, 'lowpass', 900, 200); tone(0.35, 0.12, 'sawtooth', 150, 70); } },
  die: () => ready() && tone(0.5, 0.7, 'sawtooth', 300, 40),
  jump: (at) => ready() && hiss(0.13, 0.1, 'bandpass', 600, 1300, at),
  land: (v, at) => { if (ready()) hiss(Math.min(v / 45, 0.4), 0.1, 'lowpass', 500, 120, at); },
  slide: (at) => ready() && hiss(0.25, 0.45, 'bandpass', 1500, 500, at),
  dash: (at) => ready() && hiss(0.45, 0.28, 'bandpass', 700, 3400, at, 1.4),
  pad: (at) => { if (ready()) { tone(0.4, 0.35, 'sine', 220, 900, at); hiss(0.2, 0.3, 'bandpass', 600, 2600, at); } },
  item: (big) => { if (ready()) { tone(0.26, 0.1, 'triangle', 620, 760); tone(0.26, 0.16, 'triangle', big ? 1100 : 930, big ? 1400 : 930, null, 0.07); } },
  dry: () => ready() && tone(0.2, 0.04, 'square', 240, 200),
  swap: () => ready() && hiss(0.12, 0.05, 'bandpass', 2400, 1400),
  end: () => { if (ready()) [523, 659, 784, 1047].forEach((f, i) => tone(0.25, 0.3, 'triangle', f, f, null, i * 0.12)); },
};
