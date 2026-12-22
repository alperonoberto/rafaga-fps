// Geometría de colisión: cajas alineadas con los ejes y rampas. Sin dependencias.
import { MOVE, clamp } from './config.js';

const EPS = 0.001;

// Altura a la que un sólido sostiene un cuerpo de radio r centrado en (x, z).
// En una rampa manda el borde del cuerpo que mira cuesta arriba: así la altura sigue
// una línea continua al entrar y al salir, sin escalón contra el piso contiguo.
export function topAt(s, x, z, r = 0) {
  if (!s.ramp) return s.y1;
  let t;
  if (s.ramp === 'x+') t = (x + r - s.x0) / (s.x1 - s.x0);
  else if (s.ramp === 'x-') t = (s.x1 - x + r) / (s.x1 - s.x0);
  else if (s.ramp === 'z+') t = (z + r - s.z0) / (s.z1 - s.z0);
  else t = (s.z1 - z + r) / (s.z1 - s.z0);
  return s.y0 + (s.y1 - s.y0) * clamp(t, 0, 1);
}

// Plano inclinado de la rampa, n·p <= d dentro del sólido
function rampPlane(s) {
  if (s.plane) return s.plane;
  const h = s.y1 - s.y0;
  const alongX = s.ramp[0] === 'x';
  const len = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
  const up = s.ramp[1] === '+' ? 1 : -1;
  const l = Math.hypot(h, len);
  const n = alongX ? [(-up * h) / l, len / l, 0] : [0, len / l, (-up * h) / l];
  const low = alongX ? [up > 0 ? s.x0 : s.x1, s.y0, s.z0] : [s.x0, s.y0, up > 0 ? s.z0 : s.z1];
  s.plane = { n, d: n[0] * low[0] + n[1] * low[1] + n[2] * low[2] };
  return s.plane;
}

export class World {
  constructor(map) {
    this.map = map;
    this.solids = map.solids;
  }

  // ¿Cabe un jugador con los pies en y?
  free(x, y, z, h, r = MOVE.radius) {
    for (const s of this.solids) {
      if (x + r <= s.x0 || x - r >= s.x1 || z + r <= s.z0 || z - r >= s.z1) continue;
      if (y + h <= s.y0 || y >= s.y1) continue;
      if (topAt(s, x, z, r) > y + EPS) return false;
    }
    return true;
  }

  // Suelo más alto por debajo de y
  floor(x, y, z, r = MOVE.radius) {
    let best = -Infinity;
    let solid = null;
    for (const s of this.solids) {
      if (x + r <= s.x0 || x - r >= s.x1 || z + r <= s.z0 || z - r >= s.z1) continue;
      const t = topAt(s, x, z, r);
      if (t <= y + EPS && t > best) {
        best = t;
        solid = s;
      }
    }
    return { y: best, solid };
  }

  // Rayo contra el escenario. Devuelve {t, n} o null
  ray(ox, oy, oz, dx, dy, dz, max = 200) {
    let best = max;
    let n = null;
    for (const s of this.solids) {
      if (s.mat === 'none') continue;
      let t0 = 0;
      let t1 = best;
      let nx = 0, ny = 0, nz = 0;
      let ok = true;
      for (let a = 0; a < 3; a++) {
        const o = a === 0 ? ox : a === 1 ? oy : oz;
        const d = a === 0 ? dx : a === 1 ? dy : dz;
        const lo = a === 0 ? s.x0 : a === 1 ? s.y0 : s.z0;
        const hi = a === 0 ? s.x1 : a === 1 ? s.y1 : s.z1;
        if (Math.abs(d) < 1e-9) {
          if (o < lo || o > hi) { ok = false; break; }
          continue;
        }
        let ta = (lo - o) / d;
        let tb = (hi - o) / d;
        let sg = -1;
        if (ta > tb) { const q = ta; ta = tb; tb = q; sg = 1; }
        if (ta > t0) {
          t0 = ta;
          nx = a === 0 ? sg : 0; ny = a === 1 ? sg : 0; nz = a === 2 ? sg : 0;
        }
        if (tb < t1) t1 = tb;
        if (t0 > t1) { ok = false; break; }
      }
      if (!ok) continue;
      if (s.ramp) {
        const p = rampPlane(s);
        const dn = dx * p.n[0] + dy * p.n[1] + dz * p.n[2];
        const on = p.d - (ox * p.n[0] + oy * p.n[1] + oz * p.n[2]);
        if (Math.abs(dn) < 1e-9) {
          if (on < 0) continue;
        } else {
          const t = on / dn;
          if (dn < 0) {
            if (t > t0) { t0 = t; [nx, ny, nz] = p.n; }
          } else if (t < t1) t1 = t;
          if (t0 > t1) continue;
        }
      }
      if (t0 < best && (nx || ny || nz)) {
        best = t0;
        n = [nx, ny, nz];
      }
    }
    return n ? { t: best, n } : null;
  }

  sees(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz);
    if (l < 0.01) return true;
    return !this.ray(ax, ay, az, dx / l, dy / l, dz / l, l - 0.05);
  }
}

export function newBody() {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    h: MOVE.height, grounded: false, crouch: false, sliding: false,
    airJumps: 1, coyote: 0, slideCd: 0, dashCd: 0, dashT: 0, padCd: 0, padT: 0,
    wallT: 0, wnx: 0, wnz: 0, viewOff: 0, stick: 0, ground: null,
  };
}

// Mueve en un eje horizontal, subiendo escalones y rampas
function moveAxis(w, p, axis, d) {
  const r = MOVE.radius;
  const key = axis === 0 ? 'x' : 'z';
  const prev = p[key];
  p[key] += d;
  const touches = (s) => p.x + r > s.x0 && p.x - r < s.x1 && p.z + r > s.z0 && p.z - r < s.z1 && p.y + p.h > s.y0 + EPS;
  let blocked = false;

  // 1. Lo que sobresale más que un escalón es un muro
  for (const s of w.solids) {
    if (!touches(s) || topAt(s, p.x, p.z, r) - p.y <= MOVE.step) continue;
    blocked = true;
    const lo = axis === 0 ? s.x0 : s.z0;
    const hi = axis === 0 ? s.x1 : s.z1;
    // Si ya lo tocaba antes de moverse, basta con no avanzar; empujarlo hasta el extremo lo sacaría del mapa
    p[key] = prev + r > lo + EPS && prev - r < hi - EPS ? prev : d > 0 ? lo - r - EPS : hi + r + EPS;
  }

  // 2. Se sube a lo más alto de todo lo que pisa a la vez (rampa y piso contiguo).
  //    Mirarlos por separado haría que uno estorbase al otro.
  const highest = () => {
    let y = p.y;
    for (const s of w.solids) if (touches(s)) y = Math.max(y, topAt(s, p.x, p.z, r));
    return y;
  };
  let feet = highest();
  if (feet > p.y + EPS && !w.free(p.x, feet + EPS * 2, p.z, p.h)) {
    // no cabe de pie ahí arriba
    p[key] = prev;
    blocked = true;
    feet = p.y;
  }

  if (blocked) {
    p.wallT = 0.14;
    p.wnx = axis === 0 ? -Math.sign(d) : 0;
    p.wnz = axis === 1 ? -Math.sign(d) : 0;
    if (axis === 0) p.vx = 0; else p.vz = 0;
  }
  if (feet > p.y) {
    // En una rampa la subida ya es continua; solo se suavizan los escalones
    if (feet - p.y > Math.abs(d) * 0.8 + 0.02) p.viewOff -= feet - p.y;
    p.y = feet;
    if (p.vy < 0) p.vy = 0;
  }
}

function accelerate(p, wx, wz, wish, accel, dt) {
  const add = wish - (p.vx * wx + p.vz * wz);
  if (add <= 0) return;
  const a = Math.min(accel * wish * dt, add);
  p.vx += wx * a;
  p.vz += wz * a;
}

// Un paso de movimiento. `inp`: {wx, wz, fwd, jump, jumpPress, crouch, dash, yaw}
// Devuelve los sucesos del paso, para el sonido y la cámara.
export function stepBody(w, p, inp, dt) {
  const ev = {};
  const M = MOVE;
  p.slideCd -= dt; p.dashCd -= dt; p.dashT -= dt; p.padCd -= dt; p.padT -= dt;
  p.wallT -= dt; p.coyote -= dt; p.stick -= dt;
  const wishing = inp.wx !== 0 || inp.wz !== 0;
  let hs = Math.hypot(p.vx, p.vz);

  // Agacharse y deslizarse
  if (inp.crouch) {
    if (!p.crouch) {
      p.crouch = true;
      p.h = M.lowHeight;
    }
    if (p.grounded && !p.sliding && hs > 6) {
      p.sliding = true;
      if (p.slideCd <= 0) {
        const ns = Math.max(hs, Math.min(hs + M.slideBoost, M.slideMax));
        p.vx *= ns / hs; p.vz *= ns / hs; hs = ns;
        p.slideCd = 0.9;
        ev.slide = true;
      }
    }
  } else if (p.crouch && w.free(p.x, p.y + EPS, p.z, M.height)) {
    p.crouch = false;
    p.h = M.height;
  }
  if (p.sliding && (!p.crouch || hs < 4.6 || !p.grounded)) p.sliding = false;

  // Impulso
  if (inp.dash && p.dashCd <= 0) {
    const dx = wishing ? inp.wx : -Math.sin(inp.yaw);
    const dz = wishing ? inp.wz : -Math.cos(inp.yaw);
    const s = Math.max(M.dashSpeed, hs);
    p.vx = dx * s; p.vz = dz * s;
    p.vy = Math.max(p.vy, 0);
    p.dashT = M.dashTime; p.dashCd = M.dashCooldown;
    ev.dash = true;
  }

  // Saltos: suelo (mantener para encadenar), pared y doble salto
  if (p.grounded && inp.jump) {
    p.vy = M.jump; p.grounded = false; p.stick = 0.12; p.airJumps = 1; p.coyote = 0;
    ev.jump = true;
  } else if (!p.grounded && inp.jumpPress) {
    if (p.coyote > 0) {
      p.vy = M.jump; p.coyote = 0; p.stick = 0.12; ev.jump = true;
    } else if (p.wallT > 0) {
      p.vy = M.jump; p.wallT = 0;
      p.vx += p.wnx * 7.5; p.vz += p.wnz * 7.5;
      ev.jump = true;
    } else if (p.airJumps > 0) {
      p.airJumps--;
      p.vy = Math.max(p.vy, M.jump * 0.96);
      if (wishing) { p.vx += inp.wx * 2; p.vz += inp.wz * 2; }
      ev.jump = ev.air = true;
    }
  }

  if (p.grounded) {
    if (p.dashT <= 0) {
      hs = Math.hypot(p.vx, p.vz);
      if (hs > 0) {
        const f = p.sliding ? M.slideFriction : M.friction;
        const k = Math.max(0, hs - Math.max(hs, p.sliding ? 0 : 3) * f * dt) / hs;
        p.vx *= k; p.vz *= k;
      }
    }
    if (p.sliding) {
      if (wishing && hs > 0) {
        const k = 1.6 * dt;
        const nx = p.vx / hs + inp.wx * k, nz = p.vz / hs + inp.wz * k;
        const l = Math.hypot(nx, nz) || 1;
        hs = Math.hypot(p.vx, p.vz);
        p.vx = (nx / l) * hs; p.vz = (nz / l) * hs;
      }
      if (p.ground && p.ground.ramp) {
        const n = rampPlane(p.ground).n;
        p.vx += n[0] * 22 * dt; p.vz += n[2] * 22 * dt;
      }
    } else if (wishing) accelerate(p, inp.wx, inp.wz, p.crouch ? M.crouch : M.run, M.groundAccel, dt);
  } else if (wishing && p.dashT <= 0) {
    accelerate(p, inp.wx, inp.wz, M.run, M.airAccel, dt);
    hs = Math.hypot(p.vx, p.vz);
    if (inp.fwd && hs > 1) {
      const dot = (p.vx * inp.wx + p.vz * inp.wz) / hs;
      if (dot > 0) {
        const k = M.airControl * dot * dot * dt;
        const nx = p.vx / hs + inp.wx * k, nz = p.vz / hs + inp.wz * k;
        const l = Math.hypot(nx, nz);
        p.vx = (nx / l) * hs; p.vz = (nz / l) * hs;
      }
    }
  }
  hs = Math.hypot(p.vx, p.vz);
  if (hs > M.softCap) {
    const k = 1 - Math.min(1, ((hs - M.softCap) / hs) * 4 * dt);
    p.vx *= k; p.vz *= k;
  }
  if (!p.grounded) p.vy -= M.gravity * (p.dashT > 0 ? 0.15 : 1) * dt;
  if (p.vy < -45) p.vy = -45;

  if (p.vx) moveAxis(w, p, 0, p.vx * dt);
  if (p.vz) moveAxis(w, p, 1, p.vz * dt);

  // Vertical
  const was = p.grounded;
  const fallV = p.vy;
  if (p.vy > 0) {
    let ny = p.y + p.vy * dt;
    const r = M.radius;
    for (const s of w.solids) {
      if (p.x + r <= s.x0 || p.x - r >= s.x1 || p.z + r <= s.z0 || p.z - r >= s.z1) continue;
      if (s.y0 >= p.y + p.h - EPS * 3 && s.y0 < ny + p.h) {
        ny = s.y0 - p.h - EPS;
        p.vy = 0;
      }
    }
    p.y = Math.max(p.y, ny);
    p.grounded = false;
  } else {
    const ny = p.y + p.vy * dt;
    const f = w.floor(p.x, p.y + 0.01, p.z);
    // Pegado al suelo al bajar rampas y escalones
    const snap = was && p.stick <= 0 ? 0.45 : 0;
    if (ny <= f.y + snap && f.y > -Infinity) {
      if (p.y - f.y > Math.hypot(p.vx, p.vz) * dt * 0.8 + 0.02 && snap) p.viewOff += p.y - f.y;
      p.y = f.y;
      p.vy = 0;
      p.grounded = true;
      p.ground = f.solid;
      p.airJumps = 1;
      if (!was) ev.land = -fallV;
    } else {
      p.y = ny;
      if (was) p.coyote = 0.1;
      p.grounded = false;
    }
  }

  // Plataformas de salto
  if (p.padCd <= 0) {
    for (const pad of w.map.pads) {
      if (Math.abs(p.y - pad.y) < 0.5 && Math.hypot(p.x - pad.x, p.z - pad.z) < pad.r + 0.2) {
        launch(p, pad);
        ev.pad = true;
        break;
      }
    }
  }
  p.viewOff *= Math.exp(-14 * dt);
  return ev;
}

export function launch(p, pad) {
  const g = MOVE.gravity;
  const apex = Math.max(pad.to[1], pad.y) + (pad.over ?? 1.6);
  const vy = Math.sqrt(2 * g * (apex - pad.y));
  const t = vy / g + Math.sqrt((2 * (apex - pad.to[1])) / g);
  p.x = pad.x + (p.x - pad.x) * 0.3;
  p.z = pad.z + (p.z - pad.z) * 0.3;
  p.vx = (pad.to[0] - p.x) / t;
  p.vz = (pad.to[2] - p.z) / t;
  p.vy = vy;
  p.grounded = false; p.sliding = false; p.stick = 0.2; p.padCd = 0.4; p.padT = t; p.airJumps = 1; p.dashT = 0;
}

// Rayo contra el cuerpo de un jugador. {t, head} o null
export function rayPlayer(p, ox, oy, oz, dx, dy, dz, max) {
  const hy = p.y + p.h - 0.2;
  const R = 0.27;
  const lx = p.x - ox, ly = hy - oy, lz = p.z - oz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - R * R;
  const disc = b * b - c;
  let head = Infinity;
  if (disc > 0) {
    const t = b - Math.sqrt(disc);
    if (t > 0) head = t;
  }
  const r = 0.44;
  let t0 = 0, t1 = max;
  const lo = [p.x - r, p.y, p.z - r], hi = [p.x + r, p.y + p.h - 0.4, p.z + r];
  const o = [ox, oy, oz], d = [dx, dy, dz];
  let body = Infinity;
  let ok = true;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) { ok = false; break; } continue; }
    let ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a];
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) { ok = false; break; }
  }
  if (ok) body = t0;
  const t = Math.min(head, body);
  if (t > max) return null;
  // la cabeza manda si el rayo la toca aunque roce antes los hombros
  return { t, head: head < Infinity && head <= body + 0.25 };
}
