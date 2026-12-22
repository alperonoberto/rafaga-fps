// Simulación de la partida. Funciona igual en solitario, como anfitrión y como invitado.
// - Cada equipo mueve a su propio jugador y decide a quién alcanzan sus disparos.
// - El anfitrión lleva la vida, las bajas, los objetos, el reloj y los bots.
import { WEAPONS, LADDER, LADDER_KILLS, rungOf, START_WEAPONS, RULES, PICKUPS, COLORS, BOT_NAMES, MOVE, DIFFICULTY, dirFrom, rng, clamp, lerp, wrapAngle } from './config.js';
import { World, newBody, stepBody, rayPlayer } from './world.js';
import { loadMap, MAP_IDS } from './maps.js';
import { Nav } from './nav.js';
import { Brain } from './bots.js';

const SEND = 1 / 30;
const DELAY = 0.1; // los rivales remotos se ven con este retardo para suavizar la red
const SLOW = 0.22; // por el repetidor llegan menos posiciones y hace falta más margen
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const num = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);
const eyeOf = (p) => p.body.y + p.body.h - 0.2;
export { eyeOf };

export class Player {
  constructor(info) {
    this.id = info.id;
    this.name = info.name;
    this.color = info.color;
    this.bot = !!info.bot;
    this.body = newBody();
    this.yaw = 0; this.pitch = 0;
    this.w = 1; this.lastW = 0;
    this.hp = 0; this.ar = 0;
    this.alive = false;
    this.kills = Math.max(0, info.kills || 0);
    this.deaths = info.deaths || 0;
    this.streak = 0;
    this.seq = 0; // cambia en cada aparición; invalida estados viejos
    this.ammo = WEAPONS.map(() => 0);
    this.own = new Set();
    this.cool = 0; this.bloom = 0; this.shots = 0;
    this.buf = [];
    this.respawnAt = 0; this.shield = 0;
    this.hitTimes = {};
    this.ping = 0;
  }
  info() {
    return { id: this.id, name: this.name, color: this.color, bot: this.bot, kills: this.kills, deaths: this.deaths };
  }
  equip() {
    this.own = new Set(START_WEAPONS);
    this.ammo = WEAPONS.map((w, i) => (START_WEAPONS.includes(i) ? w.ammo : 0));
    this.w = 1; this.lastW = 2; this.cool = 0; this.bloom = 0;
  }
}

export class Game {
  // opts: {host, mode, map, bots, difficulty, fragLimit, timeLimit, fillBots}
  constructor(opts, fx, link) {
    this.opts = { mode: 'todos', ...opts };
    this.ladder = this.opts.mode === 'armas';
    if (this.ladder) this.opts.fragLimit = LADDER_KILLS;
    this.host = opts.host;
    this.fx = fx;
    this.link = link || null; // {send(msg), broadcast(msg, except), fast(...)}
    this.players = new Map();
    this.projectiles = new Map();
    this.time = 0;
    this.nextId = 1;
    this.sendAcc = 0;
    this.offset = null;
    this.over = 0;
    this.kept = {}; // marcador heredado al cambiar de anfitrión
    this.setMap(opts.map);
    this.timeLeft = opts.timeLimit;
  }

  setMap(id) {
    this.mapId = id;
    this.map = loadMap(id);
    this.world = new World(this.map);
    this.items = this.map.pickups
      .filter((p) => !this.ladder || !(p.type === 'ammo' || PICKUPS[p.type].weapon))
      .map((p) => ({ ...p, at: 0 }));
    this.nav = this.host ? new Nav(this.world) : null;
    this.projectiles.clear();
    this.fx.map?.(this);
  }

  // ---------- Jugadores ----------
  freeColor() {
    const used = new Set([...this.players.values()].map((p) => p.color));
    return COLORS.find((c) => !used.has(c)) ?? COLORS[this.players.size % COLORS.length];
  }

  add(info) {
    const p = new Player(info);
    this.players.set(p.id, p);
    if (p.bot && this.host) p.brain = new Brain(p, this, DIFFICULTY[this.opts.difficulty]);
    this.fx.join?.(p);
    return p;
  }

  // Solo anfitrión
  join({ name, color, bot, local }) {
    const kept = this.kept[name] || {};
    delete this.kept[name];
    const taken = [...this.players.values()].some((p) => p.color === color);
    const p = this.add({ id: this.nextId++, name, bot, color: color && !taken ? color : this.freeColor(), ...kept });
    if (local) this.me = p;
    this.link?.broadcast({ e: 'join', p: p.info() }, p.id);
    this.spawn(p);
    return p;
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.fx.leave?.(p);
    if (this.host) {
      this.link?.broadcast({ e: 'leave', id });
      this.balance();
    }
  }

  // Ajusta el número de bots según los humanos que haya
  balance() {
    if (!this.host) return;
    const all = [...this.players.values()];
    const bots = all.filter((p) => p.bot);
    const humans = all.length - bots.length;
    const want = this.opts.fillBots ? Math.max(0, this.opts.bots + 1 - humans) : this.opts.bots;
    for (let i = bots.length; i < want; i++) {
      const used = new Set([...this.players.values()].map((p) => p.name));
      const names = BOT_NAMES.filter((n) => !used.has(n));
      this.join({ name: names[(Math.random() * names.length) | 0] || 'Viento ' + this.nextId, bot: true });
    }
    for (const b of bots.slice(want)) this.leave(b.id);
  }

  pickSpawn(p) {
    let best = null, score = -Infinity;
    for (const s of this.map.spawns) {
      let d = 60;
      for (const q of this.players.values()) {
        if (q === p || !q.alive) continue;
        const dist = Math.hypot(q.body.x - s.x, q.body.y - s.y, q.body.z - s.z);
        const seen = dist < 45 && this.world.sees(q.body.x, eyeOf(q), q.body.z, s.x, s.y + 1.4, s.z);
        d = Math.min(d, seen ? dist * 0.45 : dist);
      }
      d = Math.min(d, 26) + Math.random() * 5;
      if (d > score) { score = d; best = s; }
    }
    return best;
  }

  spawn(p) {
    const s = this.pickSpawn(p);
    this.emit({ e: 'spawn', id: p.id, p: [s.x, s.y, s.z], yaw: r3(s.yaw), seq: p.seq + 1 });
  }

  owns(p) {
    return p === this.me || (this.host && p.bot);
  }

  // ---------- Sucesos ----------
  emit(ev, except) {
    this.on(ev);
    this.link?.broadcast(ev, except);
  }

  on(ev) {
    const P = (id) => this.players.get(id);
    switch (ev.e) {
      case 'join': if (!P(ev.p.id)) this.add(ev.p); break;
      case 'leave': this.leave(ev.id); break;
      case 'spawn': {
        const p = P(ev.id);
        if (!p) break;
        const { shapeSeq } = p.body;
        p.body = newBody();
        p.body.shapeSeq = shapeSeq;
        [p.body.x, p.body.y, p.body.z] = ev.p;
        p.yaw = ev.yaw; p.pitch = 0;
        p.seq = ev.seq; p.buf = [];
        p.hp = RULES.hp; p.ar = 0; p.alive = true; p.shield = this.time + RULES.spawnShield;
        p.streak = 0;
        p.equip();
        if (this.ladder) this.climb(p);
        p.brain?.reset();
        this.fx.spawn?.(p);
        break;
      }
      case 'fire': {
        const p = P(ev.id);
        if (p && !this.owns(p)) this.showShot(p, ev.w, ev.o, ev.d, ev.s);
        break;
      }
      case 'boom': this.explode(ev.pid, ev.p, ev.w); break;
      case 'dmg': {
        const t = P(ev.t), a = P(ev.a);
        if (!t) break;
        t.hp = ev.hp; t.ar = ev.ar;
        // el impulso del propio cohete ya se aplicó en local
        if (this.owns(t) && ev.k && ev.a !== ev.t) this.push(t, ev.k);
        t.brain?.hurt(a);
        this.fx.damage?.(t, a, ev);
        break;
      }
      case 'kill': {
        const t = P(ev.t), a = P(ev.a);
        if (!t) break;
        t.alive = false; t.hp = 0; t.deaths = ev.td;
        t.respawnAt = this.time + RULES.respawn;
        if (a && a !== t) { a.kills = ev.ak; a.hp = ev.ah ?? a.hp; a.streak++; } else t.kills = ev.ak;
        this.fx.kill?.(t, a, ev);
        if (this.ladder && a && a !== t && rungOf(a.kills) !== rungOf(ev.ak - 1)) {
          if (this.owns(a) && a.alive) this.climb(a);
          if (a.kills < LADDER_KILLS) this.fx.rung?.(a, rungOf(a.kills));
        }
        break;
      }
      case 'pick': {
        const it = this.items[ev.i], p = P(ev.id);
        if (!it) break;
        it.at = this.time + PICKUPS[it.type].respawn;
        if (p) {
          if (ev.hp !== undefined) { p.hp = ev.hp; p.ar = ev.ar; }
          if (this.owns(p)) this.gain(p, it.type);
        }
        this.fx.pickup?.(it, p);
        break;
      }
      case 'item': if (this.items[ev.i]) { this.items[ev.i].at = 0; this.fx.itemUp?.(this.items[ev.i]); } break;
      case 'end': this.over = this.time + RULES.intermission; this.nextMap = ev.next; this.fx.end?.(this); break;
      case 'start':
        this.over = 0; this.timeLeft = ev.time;
        for (const p of this.players.values()) { p.kills = p.deaths = 0; p.alive = false; }
        this.setMap(ev.map);
        this.fx.start?.(this);
        break;
    }
  }

  // Juego de armas: deja al jugador solo con el arma que le toca, sin límite de munición
  climb(p) {
    const w = LADDER[rungOf(p.kills)];
    p.own = new Set([w]);
    p.ammo = WEAPONS.map((_, i) => (i === w ? Infinity : 0));
    if (p.w !== w) { p.w = p.lastW = w; p.cool = Math.max(p.cool, 0.3); p.bloom = 0; }
  }

  push(p, k) {
    p.body.vx += k[0]; p.body.vy += k[1]; p.body.vz += k[2];
    if (k[1] > 2) { p.body.grounded = false; p.body.stick = 0.15; }
  }

  gain(p, type) {
    const wid = PICKUPS[type].weapon;
    if (type === 'ammo') {
      for (const i of p.own) p.ammo[i] = Math.min(WEAPONS[i].max, p.ammo[i] + Math.ceil(WEAPONS[i].ammo * 0.6));
    } else if (wid) {
      const fresh = !p.own.has(wid);
      p.own.add(wid);
      p.ammo[wid] = Math.min(WEAPONS[wid].max, p.ammo[wid] + WEAPONS[wid].ammo);
      if (fresh && p === this.me && this.fx.autoSwitch?.()) this.select(p, wid);
    }
  }

  // ---------- Disparo ----------
  select(p, w) {
    if (w === p.w || !p.own.has(w)) return;
    p.lastW = p.w; p.w = w;
    p.cool = Math.max(Math.min(p.cool, 0.35), 0.16);
    p.bloom = 0;
    if (p === this.me) this.fx.select?.(w);
  }

  // Dispara si puede. `press` indica pulsación nueva (armas semiautomáticas)
  fire(p, press, zoomed) {
    const W = WEAPONS[p.w];
    if (!p.alive || p.cool > 0 || this.over || (!W.auto && !press)) return false;
    if (p.ammo[p.w] <= 0) {
      if (press && p === this.me) this.fx.dry?.();
      if (press || p.bot) {
        p.cool = 0.25;
        const next = [1, 2, 3, 0].find((i) => p.own.has(i) && p.ammo[i] > 0);
        this.select(p, next);
      }
      return false;
    }
    p.cool = W.rate;
    p.ammo[p.w]--;
    p.shots++;
    p.shield = 0;
    const o = [r2(p.body.x), r2(eyeOf(p)), r2(p.body.z)];
    const s = (p.id * 7919 + p.shots * 104729) | 0;
    let spread = W.spread + p.bloom;
    if (W.id === 5 && !zoomed) spread += 0.035;
    p.bloom = Math.min(p.bloom + (W.bloom || 0), 0.035);
    // la dispersión de base va en la dirección enviada; los perdigones salen de la semilla
    const R = rng(s);
    const a = R() * Math.PI * 2, q = W.pellets > 1 ? 0 : Math.sqrt(R()) * spread;
    const d = dirFrom(p.yaw + Math.cos(a) * q, clamp(p.pitch + Math.sin(a) * q, -1.56, 1.56)).map(r3);
    const msg = { e: 'fire', id: p.id, w: W.id, o, d, s };
    if (this.host) this.link?.broadcast(msg);
    else this.link?.send(msg);
    this.showShot(p, W.id, o, d, s);
    return true;
  }

  // Dibuja el disparo; si es de un jugador propio, además resuelve los impactos
  showShot(p, w, o, d, s) {
    const W = WEAPONS[w];
    if (!W) return;
    const mine = this.owns(p);
    if (W.kind === 'proj') {
      const l = Math.hypot(...d) || 1;
      const pid = p.id + ':' + s;
      this.projectiles.set(pid, { pid, owner: p.id, mine, w, x: o[0], y: o[1] - 0.08, z: o[2], vx: (d[0] / l) * W.speed, vy: (d[1] / l) * W.speed, vz: (d[2] / l) * W.speed, life: 4, age: 0 });
      this.fx.shot?.(p, W, null, o);
      return;
    }
    const R = rng(s ^ 0x5bd1);
    const hits = new Map();
    const ends = [];
    for (let i = 0; i < W.pellets; i++) {
      let [dx, dy, dz] = d;
      if (W.pellets > 1) {
        const a = R() * 6.283, q = Math.sqrt((i + R()) / W.pellets) * W.spread;
        const rl = Math.hypot(dx, dz) || 1;
        const rx = -dz / rl, rz = dx / rl;
        const ux = -rz * dy, uy = rz * dx - rx * dz, uz = rx * dy;
        const c = Math.cos(a) * q, e = Math.sin(a) * q;
        dx += rx * c + ux * e; dy += uy * e; dz += rz * c + uz * e;
      }
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const wall = this.world.ray(o[0], o[1], o[2], dx, dy, dz, 200);
      let t = wall ? wall.t : 120;
      let who = null, head = false;
      for (const q of this.players.values()) {
        if (q === p || !q.alive) continue;
        const h = rayPlayer(q.body, o[0], o[1], o[2], dx, dy, dz, t);
        if (h) { t = h.t; who = q; head = h.head; }
      }
      ends.push({ p: [o[0] + dx * t, o[1] + dy * t, o[2] + dz * t], n: who ? null : wall?.n, who });
      if (who && mine) {
        const e = hits.get(who.id) || { n: 0, hd: 0 };
        e.n++;
        if (head) e.hd++;
        hits.set(who.id, e);
      }
    }
    this.fx.shot?.(p, W, ends, o);
    for (const [t, h] of hits) this.claim(p, { t, w, n: h.n, hd: h.hd, k: d.map((v) => r2(v * W.push * h.n)) });
  }

  claim(p, hit) {
    const msg = { e: 'hit', id: p.id, ...hit };
    if (this.host) this.hit(p, msg);
    else this.link?.send(msg);
  }

  stepProjectiles(dt) {
    for (const pr of this.projectiles.values()) {
      const W = WEAPONS[pr.w];
      pr.life -= dt; pr.age += dt;
      if (pr.life <= 0) { this.projectiles.delete(pr.pid); continue; }
      if (pr.dead) continue;
      const l = W.speed * dt;
      const dx = pr.vx / W.speed, dy = pr.vy / W.speed, dz = pr.vz / W.speed;
      const wall = this.world.ray(pr.x, pr.y, pr.z, dx, dy, dz, l);
      let t = wall ? wall.t : l, who = null;
      for (const q of this.players.values()) {
        if (q.id === pr.owner || !q.alive) continue;
        const h = rayPlayer(q.body, pr.x, pr.y, pr.z, dx, dy, dz, t);
        if (h) { t = h.t; who = q; }
      }
      pr.x += dx * t; pr.y += dy * t; pr.z += dz * t;
      if (!wall && !who) continue;
      if (!pr.mine) { pr.dead = true; pr.life = 0.5; continue; } // espera el aviso del dueño
      const at = [r2(pr.x - dx * 0.1), r2(pr.y - dy * 0.1), r2(pr.z - dz * 0.1)];
      const owner = this.players.get(pr.owner);
      const msg = { e: 'boom', pid: pr.pid, p: at, w: pr.w };
      if (this.host) this.link?.broadcast(msg); else this.link?.send(msg);
      this.explode(pr.pid, at, pr.w);
      if (owner) this.splash(owner, W, at, who);
    }
  }

  splash(owner, W, at, direct) {
    for (const q of this.players.values()) {
      if (!q.alive) continue;
      const cy = clamp(at[1], q.body.y, q.body.y + q.body.h);
      let dx = q.body.x - at[0], dy = q.body.y + q.body.h * 0.55 - at[1], dz = q.body.z - at[2];
      const dist = Math.max(0, Math.hypot(dx, cy - at[1], dz) - MOVE.radius);
      if (q !== direct && dist > W.radius) continue;
      if (q !== direct && !this.world.sees(at[0], at[1], at[2], q.body.x, q.body.y + q.body.h * 0.6, q.body.z)) continue;
      if (q === owner && W.id === 3) continue;
      const f = q === direct ? 1 : 1 - (dist / W.radius) * 0.75;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy = Math.max(dy / l, 0.25); dz /= l;
      const k = [dx, dy, dz].map((v) => r2(v * W.push * f));
      if (q === owner) this.push(q, k);
      this.claim(owner, { t: q.id, w: W.id, n: 1, f: r2(f), dr: q === direct ? 1 : 0, k });
    }
  }

  explode(pid, p, w) {
    this.projectiles.delete(pid);
    this.fx.boom?.(p, WEAPONS[w]);
  }

  // ---------- Reglas (anfitrión) ----------
  hit(a, m) {
    const t = this.players.get(m.t), W = WEAPONS[m.w];
    if (!t || !W || !t.alive || this.over || this.time < t.shield && t !== a) return;
    if (!a.bot && a !== this.me) {
      // Comprobación básica: cadencia del arma
      const key = m.w + ':' + m.t;
      const last = a.hitTimes[key] ?? -9;
      if (this.time - last < W.rate * 0.5) return;
      a.hitTimes[key] = this.time;
    }
    // En la escalera solo valen el arma actual y la anterior (por los disparos aún en vuelo)
    if (this.ladder && !LADDER.slice(Math.max(0, rungOf(a.kills) - 1), rungOf(a.kills) + 1).includes(m.w)) return;
    let dmg;
    if (W.kind === 'proj') dmg = m.dr ? W.dmg : W.splash * num(m.f, 0, 1);
    else {
      const n = num(m.n, 0, W.pellets), hd = num(m.hd, 0, n);
      dmg = W.dmg * (n + hd * (W.head - 1));
    }
    if (a === t) dmg *= RULES.selfDamage;
    if (a.bot && !t.bot) dmg *= { facil: 0.6, normal: 0.8 }[this.opts.difficulty] ?? 1;
    const k = Array.isArray(m.k) ? [0, 1, 2].map((i) => num(m.k[i], -25, 25)) : null;
    this.damage(t, a, Math.round(dmg), m.w, m.hd > 0, k);
  }

  damage(t, a, dmg, w, head, k) {
    if (dmg <= 0) return;
    const abs = Math.min(t.ar, Math.round(dmg * RULES.armorAbsorb));
    const ar = t.ar - abs, hp = t.hp - (dmg - abs);
    this.emit({ e: 'dmg', t: t.id, a: a?.id ?? 0, n: dmg, hp: Math.max(0, hp), ar, h: head ? 1 : 0, w, k });
    if (hp <= 0) this.kill(t, a, w, head);
  }

  kill(t, a, w, head) {
    if (!t.alive) return;
    const suicide = !a || a === t;
    const k = suicide ? t : a;
    const ak = suicide ? Math.max(0, t.kills - 1) : a.kills + 1;
    const ah = suicide || !a.alive ? undefined : Math.max(a.hp, Math.min(RULES.hp, a.hp + RULES.killHeal));
    this.emit({ e: 'kill', t: t.id, a: k.id, w, h: head ? 1 : 0, ak, td: t.deaths + 1, ah });
    if (!suicide && a.kills >= this.opts.fragLimit) this.finish();
  }

  finish() {
    if (this.over) return;
    const next = this.opts.rotate ? MAP_IDS[(MAP_IDS.indexOf(this.mapId) + 1) % MAP_IDS.length] : this.mapId;
    this.emit({ e: 'end', next });
  }

  // Mensajes que llegan de un invitado
  fromClient(id, m) {
    const p = this.players.get(id);
    if (!p || !m) return;
    if (m.e === 's') this.readState(p, m.s, this.time);
    else if (m.e === 'fire') {
      const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
      if (!WEAPONS[m.w] || !vec(m.o) || !vec(m.d) || !p.alive) return;
      p.shield = 0;
      this.emit({ e: 'fire', id, w: m.w, o: m.o, d: m.d, s: m.s | 0 }, id);
    } else if (m.e === 'hit') this.hit(p, m);
    else if (m.e === 'boom') {
      if (Array.isArray(m.p) && m.p.length === 3 && m.p.every(Number.isFinite) && WEAPONS[m.w]) this.emit({ e: 'boom', pid: String(m.pid), p: m.p, w: m.w }, id);
    }
    else if (m.e === 'fell' && p.alive && m.seq === p.seq) this.kill(p, null, -1, false);
  }

  // ---------- Estado de red ----------
  state(p) {
    const b = p.body;
    return [p.id, r2(b.x), r2(b.y), r2(b.z), r3(p.yaw), r3(p.pitch), p.w, (b.crouch ? 1 : 0) | (b.grounded ? 2 : 0) | (b.sliding ? 4 : 0), p.seq, r2(b.vx), r2(b.vz)];
  }

  readState(p, s, t) {
    if (!Array.isArray(s) || s.length < 11 || !s.every(Number.isFinite) || s[8] !== p.seq) return;
    const last = p.buf[p.buf.length - 1];
    if (last && t <= last.t) t = last.t + 0.001;
    p.buf.push({ t, x: s[1], y: s[2], z: s[3], yaw: s[4], pitch: s[5], vx: s[9], vz: s[10], fl: s[7] });
    if (p.buf.length > 40) p.buf.shift();
    if (WEAPONS[s[6]]) p.w = s[6];
  }

  fromHost(m) {
    if (m.e !== 'snap') return this.on(m);
    // El reloj del anfitrión se estima con el paquete más rápido reciente
    const off = this.time - m.t;
    this.offset = this.offset === null ? off : off < this.offset ? off : this.offset + (off - this.offset) * 0.01;
    this.timeLeft = m.tl;
    for (const s of m.p) {
      const p = this.players.get(s[0]);
      if (p && p !== this.me) this.readState(p, s, m.t);
    }
    for (const [id, ping] of m.pg || []) { const p = this.players.get(id); if (p) p.ping = ping; }
  }

  interpolate(p, t) {
    const B = p.buf;
    if (!B.length) return;
    while (B.length > 2 && B[1].t <= t) B.shift();
    const a = B[0], b = B[1] || a;
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1.4) : 1;
    const q = p.body;
    q.x = lerp(a.x, b.x, k); q.y = lerp(a.y, b.y, k); q.z = lerp(a.z, b.z, k);
    q.vx = b.vx; q.vz = b.vz;
    p.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * Math.min(k, 1);
    p.pitch = lerp(a.pitch, b.pitch, Math.min(k, 1));
    q.crouch = !!(b.fl & 1); q.grounded = !!(b.fl & 2); q.sliding = !!(b.fl & 4);
    q.h = q.crouch ? MOVE.lowHeight : MOVE.height;
  }

  // ---------- Bucle ----------
  step(dt, input) {
    this.time += dt;
    const me = this.me;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (const p of this.players.values()) {
      p.cool -= dt;
      p.bloom = Math.max(0, p.bloom - dt * 0.09);
      if (p === me) {
        if (!p.alive || this.over) continue;
        p.yaw = input.yaw; p.pitch = input.pitch;
        for (let i = 0; i < n; i++) {
          const ev = stepBody(this.world, p.body, input, h);
          input.jumpPress = false; input.dash = false;
          for (const _ in ev) { this.fx.moved?.(p, ev); break; }
        }
        if (input.fire) this.fire(p, input.firePress, input.zoom);
        input.firePress = false;
      } else if (this.host && p.bot) {
        if (!p.alive || this.over) continue;
        const inp = p.brain.think(dt);
        for (let i = 0; i < n; i++) {
          const ev = stepBody(this.world, p.body, inp, h);
          inp.jumpPress = false; inp.dash = false;
          for (const _ in ev) { this.fx.moved?.(p, ev); break; }
        }
        if (inp.fire) this.fire(p, true, true);
      } else if (p.alive) this.interpolate(p, this.host ? this.time - (p.slow ? SLOW : DELAY) : this.time - (this.offset ?? 0) - (this.link?.slow ? SLOW : DELAY));

      if (this.owns(p) && p.alive && p.body.y < this.map.kill) {
        if (this.host) this.kill(p, null, -1, false);
        else if (p.fellSeq !== p.seq) { p.fellSeq = p.seq; this.link?.send({ e: 'fell', seq: p.seq }); }
      }
    }
    this.stepProjectiles(dt);
    if (this.host) this.referee(dt);
    this.sendAcc += dt;
    if (this.link && this.sendAcc >= SEND) {
      this.sendAcc %= SEND;
      if (this.host) {
        this.link.fast({ e: 'snap', t: r3(this.time), tl: r2(this.timeLeft), p: [...this.players.values()].filter((p) => p.alive).map((p) => this.state(p)), pg: this.link.pings?.() });
      } else if (me?.alive) this.link.fast({ e: 's', s: this.state(me) });
    }
  }

  referee(dt) {
    if (this.over) {
      if (this.time > this.over) {
        this.emit({ e: 'start', map: this.nextMap, time: this.opts.timeLimit });
        for (const p of this.players.values()) this.spawn(p);
      }
      return;
    }
    if (!this.opts.endless) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) { this.timeLeft = 0; this.finish(); return; }
    }
    for (const p of this.players.values()) if (!p.alive && this.time >= p.respawnAt) this.spawn(p);
    this.items.forEach((it, i) => {
      if (it.at) {
        if (this.time >= it.at) this.emit({ e: 'item', i });
        return;
      }
      for (const p of this.players.values()) {
        const b = p.body;
        if (!p.alive || Math.hypot(b.x - it.x, b.z - it.z) > 1.15 || Math.abs(b.y - it.y) > 1.6) continue;
        const ev = { e: 'pick', i, id: p.id };
        if (it.type === 'hp') {
          if (p.hp >= RULES.hp) continue;
          ev.hp = Math.min(RULES.hp, p.hp + 25); ev.ar = p.ar;
        } else if (it.type === 'mega') {
          if (p.hp >= RULES.hpMax) continue;
          ev.hp = Math.min(RULES.hpMax, p.hp + 100); ev.ar = p.ar;
        } else if (it.type === 'armor') {
          if (p.ar >= RULES.armorMax) continue;
          ev.hp = p.hp; ev.ar = Math.min(RULES.armorMax, p.ar + 50);
        }
        this.emit(ev);
        break;
      }
    });
  }

  ranking() {
    return [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }
}
