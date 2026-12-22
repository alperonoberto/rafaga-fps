// Texturas dibujadas por código: revoco, baldosa, azulejo y madera.
import { rng } from './config.js';

function canvas(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  return c;
}

export const plaster = () => canvas(256, (g, s) => {
  const R = rng(7);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(40,60,110,${0.008 + R() * 0.012})`;
    g.fillRect(R() * s, R() * s, 20 + R() * 70, 4 + R() * 18);
  }
  g.fillStyle = 'rgba(30,50,110,.13)';
  g.fillRect(0, s - 3, s, 3);
  g.fillRect(s - 2, 0, 2, s);
});

export const paving = () => canvas(256, (g, s) => {
  const R = rng(21), n = 4, u = s / n;
  g.fillStyle = '#c9c9cf';
  g.fillRect(0, 0, s, s);
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    const v = 238 + R() * 17;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x * u + 1.5, y * u + 1.5, u - 3, u - 3);
  }
});

export const planks = () => canvas(256, (g, s) => {
  const R = rng(3), n = 4, u = s / n;
  g.fillStyle = '#6f6f6f';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const v = 215 + R() * 40;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, i * u + 2, s, u - 4);
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.fillRect(8, i * u + u / 2 - 3, 6, 6);
    g.fillRect(s - 14, i * u + u / 2 - 3, 6, 6);
  }
});

// Azulejo geométrico propio: rombo, cuartos de círculo y estrella
export const azulejo = (size = 256) => canvas(size, (g, s) => {
  const u = s / 2;
  const blue = '#1c48a8', sky = '#6fb1ea', lemon = '#ffd21f';
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) {
    g.save();
    g.translate(x * u + u / 2, y * u + u / 2);
    g.fillStyle = '#f7fafc';
    g.fillRect(-u / 2, -u / 2, u, u);
    const q = u / 2;
    for (let k = 0; k < 4; k++) {
      g.rotate(Math.PI / 2);
      g.fillStyle = blue;
      g.beginPath(); g.moveTo(-q, -q); g.arc(-q, -q, q * 0.62, 0, Math.PI / 2); g.fill();
      g.fillStyle = '#f7fafc';
      g.beginPath(); g.moveTo(-q, -q); g.arc(-q, -q, q * 0.4, 0, Math.PI / 2); g.fill();
      g.fillStyle = (x + y) % 2 ? sky : lemon;
      g.beginPath(); g.moveTo(-q, -q); g.arc(-q, -q, q * 0.22, 0, Math.PI / 2); g.fill();
      g.fillStyle = sky;
      g.beginPath(); g.moveTo(0, -q * 0.92); g.lineTo(q * 0.2, -q * 0.52); g.lineTo(-q * 0.2, -q * 0.52); g.fill();
    }
    g.fillStyle = blue;
    g.beginPath();
    for (let k = 0; k < 16; k++) {
      const r = k % 2 ? q * 0.22 : q * 0.5, a = (k * Math.PI) / 8;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill();
    g.fillStyle = '#f7fafc';
    g.beginPath(); g.arc(0, 0, q * 0.13, 0, 7); g.fill();
    g.strokeStyle = 'rgba(20,40,90,.35)';
    g.lineWidth = s / 170;
    g.strokeRect(-u / 2, -u / 2, u, u);
    g.restore();
  }
});
