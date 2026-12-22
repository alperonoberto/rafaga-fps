// Cerebro de los bots: percibir, elegir objetivo, moverse por la malla y apuntar.
// Producen la misma entrada que un jugador, así que respetan las mismas reglas de movimiento.
import { WEAPONS, MOVE, clamp, wrapAngle } from './config.js';

const rand = (a, b) => a + Math.random() * (b - a);
const RANGE = [12, 14, 4.5, 11, 12, 26]; // distancia preferida por arma

export class Brain {
  constructor(p, game, diff) {
    this.p = p; this.g = game; this.d = diff;
    this.inp = { wx: 0, wz: 0, fwd: false, jump: false, jumpPress: false, crouch: false, dash: false, yaw: 0, fire: false };
    this.reset();
  }

  reset() {
    this.target = null; this.seen = 0; this.lastSeen = -9; this.lastPos = null;
    this.path = null; this.k = 0; this.goalT = 0; this.scanT = rand(0, 0.2);
    this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = 0;
    this.ex = 0; this.ey = 0; this.burst = 0; this.stuckT = 0; this.sx = 0; this.sz = 0; this.stuck = 0;
    this.slideT = 0; this.weaponT = 0;
  }

  hurt(by) {
    if (!by || by === this.p || !by.alive) return;
    if (!this.target || Math.random() < 0.35) {
      this.lastPos = { x: by.body.x, y: by.body.y, z: by.body.z };
      if (!this.target) this.look = Math.atan2(this.p.body.x - by.body.x, this.p.body.z - by.body.z);
    }
  }

  scan() {
    const { p, g, d } = this;
    const b = p.body, ey = b.y + b.h - 0.2;
    let best = null, bs = Infinity;
    for (const q of g.players.values()) {
      if (q === p || !q.alive || g.time < q.shield) continue;
      const dx = q.body.x - b.x, dy = q.body.y - b.y, dz = q.body.z - b.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > d.view) continue;
      const off = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - p.yaw));
      if (off > 1.15 && dist > 6 && q !== this.target) continue;
      let score = dist + off * 6 - (q === this.target ? 7 : 0) + q.hp * 0.03;
      if (score >= bs) continue;
      if (!g.world.sees(b.x, ey, b.z, q.body.x, q.body.y + q.body.h * 0.75, q.body.z)) continue;
      bs = score; best = q;
    }
    if (best) {
      if (best !== this.target) this.seen = g.time;
      this.lastSeen = g.time;
      this.lastPos = { x: best.body.x, y: best.body.y, z: best.body.z };
      this.target = best;
    } else if (this.target && (!this.target.alive || g.time - this.lastSeen > 0.35)) this.target = null;
  }

  chooseWeapon(dist) {
    const { p } = this;
    const score = (i) => {
      if (!p.own.has(i) || p.ammo[i] <= 0) return -1;
      switch (i) {
        case 2: return dist < 6 ? 9 : dist < 10 ? 5 : 0.5;
        case 3: return dist < 20 ? 6.5 : 3;
        case 4: return dist < 4 ? 1 : dist < 24 ? 7.5 : 2.5;
        case 5: return dist > 18 ? 8 : dist > 10 ? 3 : 1;
        case 1: return 5;
        default: return 1.5;
      }
    };
    let best = p.w, bs = score(p.w) + 1;
    for (let i = 0; i < WEAPONS.length; i++) { const s = score(i); if (s > bs) { bs = s; best = i; } }
    this.g.select(p, best);
  }

  // Elige a dónde ir: objetos que necesita, último enemigo visto o patrulla
  plan() {
    const { p, g } = this;
    const b = p.body;
    const from = g.nav.nearest(b.x, b.y, b.z);
    if (!from) return;
    const opts = [];
    for (const it of g.items) {
      if (it.at && it.at - g.time > 3) continue;
      const dist = Math.hypot(it.x - b.x, (it.y - b.y) * 1.5, it.z - b.z);
      let v = 0;
      if (it.type === 'hp') v = p.hp < 100 ? (100 - p.hp) * 0.9 : 0;
      else if (it.type === 'mega') v = p.hp < 150 ? 60 + (100 - p.hp) * 0.5 : 0;
      else if (it.type === 'armor') v = p.ar < 60 ? 38 : 0;
      else if (it.type === 'ammo') v = p.ammo[1] < 50 ? 40 : 0;
      else { const w = +it.type[1]; v = !p.own.has(w) ? 55 : p.ammo[w] < 3 ? 25 : 0; }
      if (v) opts.push([v / (6 + dist) + Math.random() * 0.8, it]);
    }
    opts.sort((a, z) => z[0] - a[0]);
    let goal = null;
    if (opts[0] && opts[0][0] > 1.6) goal = opts[0][1];
    else if (this.lastPos && p.hp > 30) { goal = this.lastPos; this.lastPos = null; }
    else if (opts[0] && opts[0][0] > 0.9) goal = opts[0][1];
    let to = goal && g.nav.nearest(goal.x, goal.y, goal.z);
    if (!to || to === from) {
      // sin nada mejor, hacia un rival cualquiera para que haya acción
      const foes = [...g.players.values()].filter((q) => q !== p && q.alive);
      const q = foes[(Math.random() * foes.length) | 0];
      to = q && Math.random() < 0.7 ? g.nav.nearest(q.body.x, q.body.y, q.body.z) : g.nav.random();
    }
    this.path = g.nav.path(from, to);
    this.k = 1;
    this.goalT = g.time + rand(4, 8);
  }

  follow(inp) {
    const { p, g } = this;
    const b = p.body, path = this.path;
    if (!path || this.k >= path.length) { this.path = null; return false; }
    if (b.padT > 0.05) return true; // en vuelo desde una plataforma
    let n = path[this.k];
    while (Math.hypot(n.x - b.x, n.z - b.z) < 0.75 && Math.abs(n.y - b.y) < 1.1) {
      if (++this.k >= path.length) { this.path = null; return false; }
      n = path[this.k];
    }
    // Atajo: el punto más lejano al que se llega en línea recta
    let far = this.k;
    if (b.grounded) {
      const here = { x: b.x, y: b.y, z: b.z };
      for (let i = Math.min(this.k + 7, path.length - 1); i > this.k; i--) {
        if (g.nav.clearLine(here, path[i])) { far = i; break; }
      }
    }
    this.k = far;
    n = path[far];
    const dx = n.x - b.x, dz = n.z - b.z, l = Math.hypot(dx, dz) || 1;
    inp.wx = dx / l; inp.wz = dz / l; inp.fwd = true;
    const up = n.y - b.y;
    if (up > 0.56 && l < 2.2) {
      if (b.grounded) inp.jump = true;
      else if (up > 0.1 && b.vy < 1.5 && b.airJumps > 0) inp.jumpPress = true;
    }
    // En rectas largas y seguras se desliza y encadena saltos
    const straight = far - (this.k0 ?? far);
    this.k0 = far;
    if (b.grounded && l > 5 && Math.abs(up) < 0.3) {
      if (g.time > this.slideT) { this.slideT = g.time + rand(1.4, 3.2); this.slideEnd = g.time + 0.5; }
      if (this.d.dodge > 0.4 && l > 6.5 && b.dashCd < 0 && Math.random() < 0.01) inp.dash = true;
    }
    if (g.time < (this.slideEnd || 0) && (l > 2 || straight > 2)) inp.crouch = true;
    return true;
  }

  fight(inp, dist) {
    const { p, g, d } = this;
    const b = p.body, t = this.target.body;
    if (g.time > this.strafeT) {
      this.strafeT = g.time + rand(0.35, 1.1);
      if (Math.random() < 0.65) this.strafe *= -1;
    }
    const fx = (t.x - b.x) / (Math.hypot(t.x - b.x, t.z - b.z) || 1), fz = (t.z - b.z) / (Math.hypot(t.x - b.x, t.z - b.z) || 1);
    const want = RANGE[p.w];
    const adv = clamp((dist - want) / 4, -0.8, 1);
    const tryDir = (s, a) => {
      let x = -fz * s + fx * a, z = fx * s + fz * a;
      const l = Math.hypot(x, z) || 1;
      x /= l; z /= l;
      const ok = g.nav.safe(b.x + x * 1.2, b.y, b.z + z * 1.2) && g.nav.safe(b.x + x * 2.6, b.y, b.z + z * 2.6);
      return ok ? [x, z] : null;
    };
    let v = tryDir(this.strafe * d.dodge, adv);
    if (!v) { this.strafe *= -1; v = tryDir(this.strafe * d.dodge, adv) || tryDir(0, 1) || tryDir(0, -1); }
    if (!v) return false;
    [inp.wx, inp.wz] = v;
    if (b.grounded && Math.random() < 0.02 * d.dodge && g.nav.safe(b.x + v[0] * 5, b.y, b.z + v[1] * 5)) inp.jump = true;
    if (d.dodge > 0.8 && b.dashCd < 0 && Math.random() < 0.012 && g.nav.safe(b.x + v[0] * 5, b.y, b.z + v[1] * 5)) inp.dash = true;
    return true;
  }

  aim(inp, dt) {
    const { p, g, d } = this;
    const b = p.body;
    let ty, tp = 0, tol = 0;
    if (this.target) {
      const t = this.target.body, W = WEAPONS[p.w];
      let x = t.x, y = t.y + t.h * (this.headshot ? 0.9 : 0.62), z = t.z;
      const dist = Math.hypot(x - b.x, y - b.y, z - b.z);
      if (W.kind === 'proj') {
        const time = dist / W.speed;
        const lead = d.err < 0.05 ? 1 : 0.75;
        x += t.vx * time * lead; z += t.vz * time * lead;
        if (W.id === 4 && t.grounded && t.y <= b.y + 1) y = t.y + 0.15;
      }
      // Error que va y viene, mayor si el blanco corre
      const fast = 0.6 + Math.hypot(t.vx, t.vz) * 0.045;
      const k = Math.exp(-dt * 2.2), s = Math.sqrt(1 - k * k) * d.err * fast;
      this.ex = this.ex * k + rand(-1, 1) * 1.7 * s;
      this.ey = this.ey * k + rand(-1, 1) * 1.1 * s;
      const ey = b.y + b.h - 0.2;
      ty = Math.atan2(b.x - x, b.z - z) + this.ex;
      tp = Math.atan2(y - ey, Math.hypot(x - b.x, z - b.z)) + this.ey;
      tol = clamp(0.55 / dist, 0.02, 0.2) + (W.id === 2 ? 0.05 : W.id === 4 ? 0.05 : 0.02);
    } else if (this.look !== undefined && this.look !== null) {
      ty = this.look;
      if (Math.abs(wrapAngle(ty - p.yaw)) < 0.2) this.look = null;
    } else if (inp.wx || inp.wz) ty = Math.atan2(-inp.wx, -inp.wz);
    else ty = p.yaw;
    const dy = wrapAngle(ty - p.yaw), dp = tp - p.pitch;
    const lim = d.turn * dt;
    const gain = 1 - Math.exp(-d.turn * 2.2 * dt);
    p.yaw = wrapAngle(p.yaw + clamp(dy * gain, -lim, lim));
    p.pitch = clamp(p.pitch + clamp(dp * gain, -lim, lim), -1.5, 1.5);
    inp.yaw = p.yaw;
    if (!this.target || g.time - this.seen < d.react) return;
    if (Math.abs(dy) < tol && Math.abs(dp) < tol) {
      if (this.burst <= 0) { this.burst = rand(0.4, 1.1); this.pause = rand(0.05, 0.4) * (1.2 - d.dodge); this.headshot = Math.random() < d.head; }
      inp.fire = true;
    }
    if (inp.fire) {
      this.burst -= dt;
      if (this.burst <= 0 && this.pause > 0) { this.pause -= dt; this.burst = 0.0001; inp.fire = false; }
    }
  }

  // En mapas con vacío: frena antes del borde y corrige en el aire
  balance(inp) {
    const { p, g } = this;
    const b = p.body;
    const ground = (t) => g.nav.nearFloor(b.x + b.vx * t, b.y, b.z + b.vz * t);
    if (b.grounded) {
      if (ground(0.12) && ground(0.3) && (!b.sliding || ground(0.6))) return;
      const n = g.nav.nearest(b.x, b.y, b.z);
      const hs = Math.hypot(b.vx, b.vz) || 1;
      let x = -b.vx / hs, z = -b.vz / hs;
      if (n) { x += (n.x - b.x) * 0.8; z += (n.z - b.z) * 0.8; }
      const l = Math.hypot(x, z) || 1;
      inp.wx = x / l; inp.wz = z / l;
      inp.crouch = inp.jump = inp.dash = false;
      return;
    }
    if (b.padT > 0.05 || (ground(0) && ground(0.3))) return;
    const n = g.nav.nearest(b.x, b.y, b.z);
    if (!n) return;
    const x = n.x - b.x - b.vx * 0.25, z = n.z - b.z - b.vz * 0.25, l = Math.hypot(x, z) || 1;
    inp.wx = x / l; inp.wz = z / l; inp.fwd = false; inp.crouch = false;
    if (b.vy < -1 && b.y < n.y + 0.3) {
      if (b.airJumps > 0) inp.jumpPress = true;
      else if (b.dashCd <= 0) inp.dash = true;
    }
  }

  think(dt) {
    const { p, g, inp } = this;
    const b = p.body;
    inp.wx = inp.wz = 0;
    inp.fwd = inp.jump = inp.jumpPress = inp.crouch = inp.dash = inp.fire = false;
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = 0.1; this.scan(); }
    const t = this.target;
    const dist = t ? Math.hypot(t.body.x - b.x, t.body.y - b.y, t.body.z - b.z) : 15;
    this.weaponT -= dt;
    if (this.weaponT <= 0) { this.weaponT = rand(0.6, 1.4); this.chooseWeapon(dist); }

    // Con poca vida prefiere seguir hacia un objeto aunque vea al rival
    const flee = p.hp < 35 && this.path;
    let moved = false;
    if (t && !flee && b.grounded) moved = this.fight(inp, dist);
    if (!moved) {
      if (!this.path || g.time > this.goalT) { if (b.grounded) this.plan(); }
      this.follow(inp);
    }

    // Si no avanza, salta y busca otra ruta
    this.stuckT += dt;
    if (this.stuckT > 0.8) {
      if ((inp.wx || inp.wz) && Math.hypot(b.x - this.sx, b.z - this.sz) < 0.5) {
        this.stuck++;
        this.path = null;
        inp.jump = true;
        if (this.stuck > 2) { this.path = g.nav.path(g.nav.nearest(b.x, b.y, b.z), g.nav.random()); this.k = 1; this.stuck = 0; }
      } else this.stuck = 0;
      this.stuckT = 0; this.sx = b.x; this.sz = b.z;
    }
    if (g.map.sea !== undefined) this.balance(inp);
    this.aim(inp, dt);
    return inp;
  }
}
