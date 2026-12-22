// Todo lo que se dibuja: escenario, jugadores, arma en mano y efectos.
import * as T from '../vendor/three.module.min.js';
import { WEAPONS, clamp, lerp } from './config.js';
import { topAt } from './world.js';
import * as TX from './textures.js';
import { weapon, character, pickup, box } from './models.js';

const V = new T.Vector3(), M4 = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(), C = new T.Color();
const UP = new T.Vector3(0, 1, 0), FWD = new T.Vector3(0, 0, 1), HIDE = new T.Matrix4().makeScale(0, 0, 0);

const tex = (c, repeat) => {
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData = { repeat };
  return t;
};

// Conjunto de piezas iguales con vida propia (partículas, trazadoras, marcas)
class Pool {
  constructor(scene, geo, mat, n) {
    this.mesh = new T.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.items = Array.from({ length: n }, () => ({ life: 0 }));
    for (let i = 0; i < n; i++) { this.mesh.setMatrixAt(i, HIDE); this.mesh.setColorAt(i, C.set(0xffffff)); }
    this.next = 0;
    scene.add(this.mesh);
  }
  add(color, props) {
    const i = this.next;
    this.next = (i + 1) % this.items.length;
    this.mesh.setColorAt(i, C.set(color));
    this.mesh.instanceColor.needsUpdate = true;
    return Object.assign(this.items[i], { life: 1, max: 1 }, props);
  }
  update(fn) {
    this.items.forEach((p, i) => {
      if (p.life === 0) return;
      const on = fn(p);
      if (!on) { p.life = 0; this.mesh.setMatrixAt(i, HIDE); } else this.mesh.setMatrixAt(i, on);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.items.forEach((p, i) => { p.life = 0; this.mesh.setMatrixAt(i, HIDE); }); this.mesh.instanceMatrix.needsUpdate = true; }
}

export class View {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = T.PCFShadowMap;
    this.r.autoClear = false;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(95, 1, 0.05, 500);
    this.cam.rotation.order = 'YXZ';
    this.scene.add(this.cam);
    this.hands = new T.Scene();
    this.handCam = new T.PerspectiveCamera(60, 1, 0.01, 10);
    this.hands.add(new T.HemisphereLight(0xffffff, 0x8090b0, 2.4));
    const hl = new T.DirectionalLight(0xffffff, 1.6);
    hl.position.set(-0.6, 1, 0.5);
    this.hands.add(hl);

    this.hemi = new T.HemisphereLight(0xffffff, 0x888888, 2);
    this.sun = new T.DirectionalLight(0xffffff, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.r.shadowMap.autoUpdate = false;

    this.tex = { plaster: tex(TX.plaster(), 4), paving: tex(TX.paving(), 4), tile: tex(TX.azulejo(), 1.5), planks: tex(TX.planks(), 2) };
    this.world = new T.Group();
    this.scene.add(this.world);

    const cube = new T.BoxGeometry(1, 1, 1);
    this.parts = new Pool(this.scene, cube, new T.MeshBasicMaterial(), 420);
    this.trails = new Pool(this.scene, cube, new T.MeshBasicMaterial({ transparent: true, opacity: 0.85 }), 90);
    this.marks = new Pool(this.scene, new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 120);
    this.blobs = new Pool(this.scene, new T.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x0b1d4d, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), 16);
    this.booms = Array.from({ length: 14 }, () => {
      const m = new T.Mesh(new T.IcosahedronGeometry(1, 2), new T.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.avatars = new Map();
    this.shots = new Map();
    this.shotGeo = { 3: new T.IcosahedronGeometry(0.15, 1), 4: new T.CylinderGeometry(0.07, 0.11, 0.5, 8).rotateX(Math.PI / 2) };

    // Arma en mano
    this.rig = new T.Group();
    this.rig.scale.setScalar(0.74);
    this.hands.add(this.rig);
    this.guns = WEAPONS.map((w) => {
      const g = new T.Group();
      g.add(weapon(w.id));
      box(g, 0xf4f7fb, 0.09, 0.09, 0.13, 0.01, -0.13, 0.06);
      box(g, 0x1c48a8, 0.11, 0.11, 0.6, 0.06, -0.19, 0.4).rotation.x = -0.15;
      if (w.id) {
        const z = w.id === 5 ? -0.24 : -0.3;
        box(g, 0xf4f7fb, 0.09, 0.08, 0.11, -0.03, -0.09, z);
        box(g, 0x1c48a8, 0.1, 0.1, 0.7, -0.03, -0.3, z + 0.34).rotation.set(0.55, 0.05, 0);
      }
      g.visible = false;
      this.rig.add(g);
      return g;
    });
    this.flash = new T.Mesh(new T.OctahedronGeometry(0.09, 0), new T.MeshBasicMaterial({ color: 0xffe9a0 }));
    this.flash.visible = false;
    this.rig.add(this.flash);
    this.kick = 0; this.bob = 0; this.swayX = 0; this.swayY = 0; this.drop = 0; this.shake = 0; this.fovK = 0; this.land = 0; this.tilt = 0; this.eye = 1.6;
    this.shown = -1; this.time = 0;
    this.scale = 1; this.quality = 1; this.slow = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    this.quality = q; // 0 baja, 1 normal, 2 alta
    this.scale = 1;
    this.r.shadowMap.enabled = q > 0;
    this.sun.castShadow = q > 0;
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.r.shadowMap.needsUpdate = true;
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const cap = [0.8, 1.25, 2][this.quality];
    this.r.setPixelRatio(Math.min(devicePixelRatio, cap) * this.scale);
    this.r.setSize(w, h, false);
    this.cam.aspect = this.handCam.aspect = w / h;
    this.handCam.updateProjectionMatrix();
  }

  // Baja la resolución si el equipo no llega a los fotogramas
  adapt(dt) {
    this.slow = lerp(this.slow || dt, dt, 0.03);
    this.adaptT = (this.adaptT || 0) + dt;
    if (this.adaptT < 2) return;
    this.adaptT = 0;
    if (this.slow > 1 / 50 && this.scale > 0.55) { this.scale -= 0.12; this.drops = (this.drops || 0) + 1; this.resize(); } else if (this.slow < 1 / 58 && this.scale < 1 && (this.drops || 0) < 6) { this.scale = Math.min(1, this.scale + 0.06); this.resize(); }
  }

  // ---------- Escenario ----------
  loadMap(game) {
    const m = game.map;
    this.world.traverse((o) => { o.geometry?.dispose(); });
    this.world.clear();
    for (const id of [...this.avatars.keys()]) this.dropAvatar(id);
    for (const s of this.shots.values()) this.scene.remove(s);
    this.shots.clear();
    for (const p of [this.parts, this.trails, this.marks, this.blobs]) p.clear();

    const K = { wall: 'plaster', floor: 'paving', floor2: 'paving', roof: 'plaster', pool: 'tile', tile: 'tile', wood: 'planks' };
    const groups = {};
    for (const s of m.solids) if (s.mat !== 'none') (groups[s.mat] ??= []).push(s);
    for (const [name, list] of Object.entries(groups)) {
      const t = this.tex[K[name]];
      const mesh = new T.Mesh(solidsGeometry(list, t.userData.repeat), new T.MeshLambertMaterial({ map: t, color: m.colors[name] ?? 0xffffff }));
      mesh.castShadow = name !== 'roof';
      mesh.receiveShadow = true;
      this.world.add(mesh);
    }

    this.scene.fog = new T.Fog(...m.fog);
    this.hemi.color.set(m.ambient); this.hemi.groundColor.set(m.ground); this.hemi.intensity = 2.1 * m.light;
    this.sun.color.set(m.sunColor); this.sun.intensity = 2.7;
    const L = m.size * 1.5;
    this.sun.position.set(...m.sun).multiplyScalar(70);
    Object.assign(this.sun.shadow.camera, { left: -L, right: L, top: L, bottom: -L, near: 1, far: 160 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.r.shadowMap.needsUpdate = true;
    this.world.add(sky(m), ...backdrop(m));

    this.pads = m.pads.map((p) => {
      const g = new T.Group();
      g.position.set(p.x, p.y + 0.02, p.z);
      const base = new T.Mesh(new T.CylinderGeometry(p.r, p.r + 0.1, 0.12, 20), new T.MeshLambertMaterial({ color: 0x1c48a8 }));
      const rings = [0, 1, 2].map(() => {
        const r = new T.Mesh(new T.TorusGeometry(p.r * 0.75, 0.05, 6, 24).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffd21f, transparent: true }));
        g.add(r);
        return r;
      });
      g.add(base);
      this.world.add(g);
      return rings;
    });
    this.items = game.items.map((it) => {
      const g = pickup(it.type);
      g.position.set(it.x, it.y + 0.8, it.z);
      const disc = new T.Mesh(new T.CylinderGeometry(0.55, 0.62, 0.08, 16), new T.MeshLambertMaterial({ color: 0xf4f7fb }));
      disc.position.set(it.x, it.y + 0.04, it.z);
      this.world.add(g, disc);
      return g;
    });
  }

  // ---------- Jugadores ----------
  avatar(p) {
    let a = this.avatars.get(p.id);
    if (!a) {
      a = character(p.color);
      a.w = -1; a.walk = 0; a.h = 1.8; a.blob = this.blobs.add(0xffffff, {});
      this.scene.add(a.root);
      this.avatars.set(p.id, a);
    }
    return a;
  }
  dropAvatar(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    this.scene.remove(a.root);
    a.blob.life = 0; a.blob.gone = true;
    this.avatars.delete(id);
  }

  drawPlayers(game, dt, hideId) {
    let n = 0;
    for (const p of game.players.values()) {
      const a = this.avatar(p);
      const on = p.alive && p.id !== hideId;
      a.root.visible = on;
      if (!on) continue;
      const b = p.body;
      if (a.w !== p.w) { a.w = p.w; a.hold.clear(); const g = weapon(p.w); g.scale.setScalar(1.35); a.hold.add(g); }
      a.h = lerp(a.h, b.h, 1 - Math.exp(-16 * dt));
      const low = (1.8 - a.h) / 0.7;
      const hs = Math.hypot(b.vx, b.vz);
      // En las rampas el cuerpo se apoya en su borde; el dibujo se baja para que pise la pendiente
      const under = b.grounded ? game.world.floor(b.x, b.y + 0.05, b.z, 0.02) : null;
      const sink = under?.solid?.ramp && b.y - under.y < 0.45 ? b.y - under.y : 0;
      a.sink = lerp(a.sink || 0, sink, 1 - Math.exp(-20 * dt));
      a.root.position.set(b.x, b.y - a.sink, b.z);
      a.root.rotation.y = p.yaw;
      a.walk += hs * dt * 1.5;
      const amp = b.grounded && !b.sliding ? Math.min(hs / 9, 1) * 0.85 : 0.35;
      const fwd = hs > 0.5 ? (-Math.sin(p.yaw) * b.vx - Math.cos(p.yaw) * b.vz) / hs : 1;
      a.legs.forEach((l, i) => {
        const sg = i ? 1 : -1;
        l.rotation.x = b.sliding ? 1.35 : b.grounded ? Math.sin(a.walk) * amp * sg * (fwd < -0.3 ? -1 : 1) : sg * 0.5;
        l.position.y = 0.78 - low * 0.55;
        l.scale.y = 1 - low * 0.35;
      });
      a.up.position.y = 0.76 - low * 0.66;
      a.up.rotation.x = b.sliding ? 0.25 : -Math.min(hs, 14) * 0.014 * fwd;
      a.head.rotation.x = p.pitch * 0.7;
      a.arms.rotation.x = p.pitch - a.up.rotation.x;
      const lift = clamp(hs / 14, 0, 1);
      a.flag.rotation.x = 1.4 - lift * 1.3 + Math.sin(this.time * 14 + p.id) * 0.12 * lift;
      a.tail.rotation.x = 0.1 + Math.sin(this.time * 14 + p.id - 1) * 0.35 * lift;
      // Parpadeo mientras dura la protección de aparición
      if (game.time < p.shield) a.root.visible = Math.sin(this.time * 40) > -0.4;
      const f = game.world.floor(b.x, b.y + 0.1, b.z);
      a.blob.y = f.y + 0.03; a.blob.x = b.x; a.blob.z = b.z; a.blob.s = f.y > -50 ? clamp(0.62 - (b.y - f.y) * 0.06, 0.15, 0.62) : 0; a.blob.life = 1; a.blob.seen = this.time;
      n++;
    }
    this.blobs.update((o) => o.seen === this.time ? M4.compose(V.set(o.x, o.y, o.z), Q.identity(), S.set(o.s, 1, o.s)) : HIDE);
    return n;
  }

  // ---------- Efectos ----------
  puff(p, n, color, speed, size, life = 0.5, dir) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, u = Math.random() * 2 - 1, q = Math.sqrt(1 - u * u), s = speed * (0.3 + Math.random() * 0.7);
      const l = life * (0.5 + Math.random() * 0.7);
      this.parts.add(Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color, {
        x: p[0], y: p[1], z: p[2],
        vx: Math.cos(a) * q * s + (dir ? dir[0] * speed : 0), vy: u * s + (dir ? dir[1] * speed : speed * 0.3), vz: Math.sin(a) * q * s + (dir ? dir[2] * speed : 0),
        life: l, max: l, s: size * (0.5 + Math.random()), spin: Math.random() * 9,
      });
    }
  }

  trail(a, b, color, width, life) {
    const o = this.trails.add(color, { life, max: life, w: width });
    o.a = [...a]; o.b = [...b];
  }

  muzzle(p, game) {
    if (p === game.me && !this.third) {
      const W = p.w;
      this.rig.updateMatrixWorld();
      V.set(0, 0.02, this.guns[W].children[0].userData.muzzle).applyMatrix4(this.guns[W].matrixWorld);
      // de la cámara de las manos a la del mundo
      const k = Math.tan((this.cam.fov * Math.PI) / 360) / Math.tan((this.handCam.fov * Math.PI) / 360);
      V.x *= k; V.y *= k;
      V.applyMatrix4(this.cam.matrixWorld);
      return [V.x, V.y, V.z];
    }
    const a = this.avatars.get(p.id);
    if (a && a.hold.children[0]) {
      V.set(0, 0.02, a.hold.children[0].userData.muzzle);
      a.hold.children[0].localToWorld(V);
      return [V.x, V.y, V.z];
    }
    return null;
  }

  shot(p, W, ends, o, game) {
    const from = this.muzzle(p, game) || o;
    if (p === game.me) { this.kick = Math.min(this.kick + W.kick, 2.2); this.flashT = 0.045; } else this.puff(from, 1, 0xffe9a0, 0.5, 0.22, 0.07);
    if (!ends) return;
    ends.forEach((e, i) => {
      if (W.id === 5) this.trail(from, e.p, W.color, 0.07, 0.5);
      else if (W.pellets === 1 || i % 2 === 0) this.trail(from, e.p, W.color, 0.028, 0.07);
      if (e.n) {
        this.puff(e.p, W.pellets > 1 ? 2 : 4, [0xffffff, 0xd8dde8, W.color], 3, 0.07, 0.35, e.n);
        const m = this.marks.add(0x25304f, { life: 12, max: 12, s: W.id === 5 ? 0.28 : 0.13 });
        m.p = e.p.map((v, k) => v + e.n[k] * 0.012); m.n = e.n;
      } else if (e.who) this.puff(e.p, 5, e.who.color, 3.5, 0.1, 0.4);
    });
  }

  boom(p, W) {
    const big = W.id === 4;
    const m = this.booms.find((b) => !b.visible) || this.booms[0];
    m.visible = true; m.position.set(...p); m.material.color.set(big ? 0xffb03a : W.color);
    m.userData = { t: 0, d: big ? 0.32 : 0.16, r: big ? 3.4 : 0.9 };
    this.puff(p, big ? 34 : 7, big ? [0xffd21f, 0xff7a2f, 0xffffff, 0x5a6480] : [W.color, 0xffffff], big ? 11 : 5, big ? 0.24 : 0.1, big ? 0.75 : 0.35);
    if (big) {
      const d = this.cam.position.distanceTo(m.position);
      this.shake = Math.max(this.shake, clamp(1.1 - d / 18, 0, 1));
    }
  }

  burst(p) {
    const b = p.body;
    this.puff([b.x, b.y + 1, b.z], 34, [p.color, p.color, 0xffffff, 0xffd21f], 8, 0.2, 0.9);
  }

  updateFx(dt, game) {
    this.parts.update((p) => {
      p.life -= dt;
      if (p.life <= 0) return null;
      p.vy -= 16 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.s * Math.min(1, (p.life / p.max) * 1.6);
      Q.setFromAxisAngle(UP, p.spin + p.life * 6);
      return M4.compose(V.set(p.x, p.y, p.z), Q, S.set(s, s, s));
    });
    this.trails.update((p) => {
      p.life -= dt;
      if (p.life <= 0) return null;
      const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1], dz = p.b[2] - p.a[2], l = Math.hypot(dx, dy, dz) || 1;
      Q.setFromUnitVectors(FWD, V.set(dx / l, dy / l, dz / l));
      const k = (p.life / p.max) * p.w;
      return M4.compose(V.set(p.a[0] + dx / 2, p.a[1] + dy / 2, p.a[2] + dz / 2), Q, S.set(k, k, l));
    });
    this.marks.update((p) => {
      p.life -= dt;
      if (p.life <= 0) return null;
      Q.setFromUnitVectors(FWD, V.set(...p.n));
      const s = p.s * Math.min(1, p.life);
      return M4.compose(V.set(...p.p), Q, S.set(s, s, s));
    });
    for (const m of this.booms) {
      if (!m.visible) continue;
      const u = m.userData;
      u.t += dt;
      const k = u.t / u.d;
      if (k >= 1) { m.visible = false; continue; }
      m.scale.setScalar(u.r * (1 - (1 - k) ** 3));
      m.material.opacity = 0.75 * (1 - k);
    }
    // Proyectiles
    for (const [pid, m] of this.shots) if (!game.projectiles.has(pid)) { this.scene.remove(m); this.shots.delete(pid); }
    for (const pr of game.projectiles.values()) {
      let m = this.shots.get(pr.pid);
      if (!m) {
        m = new T.Mesh(this.shotGeo[pr.w], new T.MeshBasicMaterial({ color: pr.w === 4 ? 0xf4f7fb : WEAPONS[pr.w].color }));
        m.lookAt(pr.vx, pr.vy, pr.vz);
        const o = game.players.get(pr.owner), f = o && this.muzzle(o, game);
        m.userData.off = f ? [f[0] - pr.x, f[1] - pr.y, f[2] - pr.z] : [0, 0, 0];
        this.scene.add(m);
        this.shots.set(pr.pid, m);
      }
      m.visible = !pr.dead;
      const k = Math.max(0, 1 - pr.age * 4), f = m.userData.off;
      m.position.set(pr.x + f[0] * k, pr.y + f[1] * k, pr.z + f[2] * k);
      if (pr.w === 4 && !pr.dead) { m.userData.s = (m.userData.s || 0) + dt; if (m.userData.s > 0.022) { m.userData.s = 0; this.puff([m.position.x, m.position.y, m.position.z], 1, [0xffffff, 0xd5dbe8, 0xffb03a], 0.6, 0.2, 0.5); } }
    }
    this.pads?.forEach((rings) => rings.forEach((r, i) => {
      const k = (this.time * 0.9 + i / 3) % 1;
      r.position.y = 0.1 + k * 1.5; r.material.opacity = 1 - k; r.scale.setScalar(1 - k * 0.3);
    }));
    this.items?.forEach((g, i) => {
      const it = game.items[i];
      if (!it) return;
      g.visible = !it.at;
      g.rotation.y = this.time * 1.6 + i;
      g.position.y = it.y + 0.85 + Math.sin(this.time * 2.4 + i) * 0.1;
    });
    }

  // ---------- Cámara ----------
  moved(ev) {
    if (ev.land > 5) this.land = Math.min(ev.land / 26, 0.6);
    if (ev.dash) this.fovK = 1;
    if (ev.slide) this.fovK = Math.max(this.fovK, 0.5);
  }

  firstPerson(p, input, set, dt) {
    const b = p.body, c = this.cam;
    this.third = false;
    this.eye = lerp(this.eye, b.h - 0.2, 1 - Math.exp(-18 * dt));
    const hs = Math.hypot(b.vx, b.vz);
    this.land *= Math.exp(-9 * dt);
    this.shake *= Math.exp(-5 * dt);
    this.fovK *= Math.exp(-5 * dt);
    this.kick *= Math.exp(-13 * dt);
    if (b.grounded && !b.sliding) this.bob += hs * dt * 0.95;
    const sh = this.shake * this.shake * 0.06;
    const side = (Math.cos(p.yaw) * b.vx - Math.sin(p.yaw) * b.vz) / 10;
    this.tilt = lerp(this.tilt, (b.sliding ? 0.055 : 0) - side * 0.018, 1 - Math.exp(-10 * dt));
    c.position.set(b.x, b.y + this.eye + b.viewOff - this.land * 0.7, b.z);
    c.rotation.set(
      clamp(input.pitch + this.kick * 0.012, -1.565, 1.565) + (Math.random() - 0.5) * sh,
      input.yaw + (Math.random() - 0.5) * sh,
      this.tilt + (Math.random() - 0.5) * sh,
    );
    const W = WEAPONS[p.w];
    this.zoom = lerp(this.zoom ?? 0, input.zoom && W.zoom ? 1 : 0, 1 - Math.exp(-22 * dt));
    const speed = clamp((hs - 10) / 14, 0, 1);
    const wide = set.fov + (speed * 9 + this.fovK * 10) * (set.motion ? 1 : 0);
    // set.fov es horizontal en 16:9
    const vf = (f) => (2 * Math.atan(Math.tan((f * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI;
    c.fov = lerp(vf(wide), vf(set.fov) / (W.zoom || 1), this.zoom);
    c.updateProjectionMatrix();

    // Arma: balanceo, retroceso, cambio
    if (this.shown !== p.w) { this.shown = p.w; this.drop = 1; }
    this.guns.forEach((g, i) => { g.visible = i === p.w; });
    this.drop *= Math.exp(-13 * dt);
    this.swayX = lerp(this.swayX, clamp(-input.dx * 0.0009, -0.05, 0.05), 1 - Math.exp(-12 * dt));
    this.swayY = lerp(this.swayY, clamp(input.dy * 0.0009, -0.05, 0.05), 1 - Math.exp(-12 * dt));
    const amp = Math.min(hs / 10, 1) * (b.grounded && !b.sliding ? 1 : 0.15);
    const air = clamp(b.vy * 0.004, -0.05, 0.05);
    this.rig.position.set(
      0.24 + this.swayX + Math.cos(this.bob) * 0.012 * amp,
      -0.2 + this.swayY - this.drop * 0.3 - air - this.land * 0.12 + Math.abs(Math.sin(this.bob)) * 0.014 * amp,
      -0.46 + this.kick * 0.05,
    );
    this.rig.rotation.set(this.kick * 0.09 - this.drop * 0.7, 0.03 + this.swayX, b.sliding ? 0.28 : 0);
    this.flashT = (this.flashT || 0) - dt;
    this.flash.visible = this.flashT > 0 && p.w !== 3;
    if (this.flash.visible) {
      this.flash.position.set(0, 0.02, this.guns[p.w].children[0].userData.muzzle - 0.05);
      this.flash.rotation.z = Math.random() * 6;
      this.flash.scale.setScalar(p.w === 2 || p.w === 4 ? 1.7 : 1);
    }
    this.showHands = this.zoom < 0.5;
  }

  orbit(t, r, h, cy = 2) {
    const c = this.cam;
    this.third = true; this.showHands = false;
    c.position.set(Math.sin(t) * r, h, Math.cos(t) * r);
    c.lookAt(0, cy, 0);
    c.fov = 50;
    c.updateProjectionMatrix();
  }

  // Al morir: mira hacia quien te eliminó desde donde caíste
  deathCam(body, killer, input, dt, world) {
    this.third = true; this.showHands = false;
    const c = this.cam;
    const t = killer?.alive ? killer.body : body;
    let yaw = t === body ? input.yaw : Math.atan2(body.x - t.x, body.z - t.z);
    const back = [Math.sin(yaw) * 0.86, 0.5, Math.cos(yaw) * 0.86];
    const hit = world.ray(body.x, body.y + 1.2, body.z, ...back, 4);
    const d = Math.max(0.2, (hit ? hit.t : 4) - 0.25);
    V.set(body.x + back[0] * d, Math.max(body.y, world.map.kill + 12) + 1.2 + back[1] * d, body.z + back[2] * d);
    c.position.lerp(V, 1 - Math.exp(-7 * dt));
    const from = Q.clone().copy(c.quaternion);
    c.lookAt(t.x, t.y + 1, t.z);
    const to = c.quaternion.clone();
    c.quaternion.copy(from.slerp(to, 1 - Math.exp(-9 * dt)));
  }

  render(game, dt, hideId) {
    this.time += dt;
    this.cam.updateMatrixWorld();
    this.drawPlayers(game, dt, hideId);
    this.updateFx(dt, game);
    this.r.clear();
    this.r.render(this.scene, this.cam);
    if (this.showHands) {
      this.r.clearDepth();
      this.r.render(this.hands, this.handCam);
    }
  }
}

function solidsGeometry(list, repeat) {
  const pos = [], nor = [], uv = [], idx = [];
  const quad = (a, b, c, d) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], e3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let n = x(e1, e3);
    if (Math.hypot(...n) < 1e-6) n = x(e3, e2);
    const l = Math.hypot(...n);
    if (l < 1e-6) return;
    n = n.map((v) => v / l);
    const k = pos.length / 3;
    for (const p of [a, b, c, d]) {
      pos.push(...p); nor.push(...n);
      if (Math.abs(n[1]) > 0.5) uv.push(p[0] / repeat, -p[2] / repeat);
      else if (Math.abs(n[0]) > 0.5) uv.push((p[2] * -Math.sign(n[0])) / repeat, p[1] / repeat);
      else uv.push((p[0] * Math.sign(n[2])) / repeat, p[1] / repeat);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (const s of list) {
    const { x0, x1, y0, z0, z1 } = s;
    const h = (x, z) => topAt(s, x, z);
    const a = h(x0, z0), b = h(x1, z0), c = h(x1, z1), d = h(x0, z1);
    quad([x0, a, z0], [x0, d, z1], [x1, c, z1], [x1, b, z0]);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    quad([x1, y0, z1], [x1, y0, z0], [x1, b, z0], [x1, c, z1]);
    quad([x0, y0, z0], [x0, y0, z1], [x0, d, z1], [x0, a, z0]);
    quad([x0, y0, z1], [x1, y0, z1], [x1, c, z1], [x0, d, z1]);
    quad([x1, y0, z0], [x0, y0, z0], [x0, a, z0], [x1, b, z0]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function sky(m) {
  const s = new T.Mesh(new T.SphereGeometry(400, 24, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new T.Color(m.sky[0]) }, b: { value: new T.Color(m.sky[1]) }, d: { value: new T.Vector3(...m.sun).normalize() }, c: { value: new T.Color(m.sunColor) } },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 a, b, d, c; varying vec3 v;
      void main(){ vec3 n = normalize(v); float h = clamp(n.y * 1.5 + .04, 0., 1.);
        vec3 k = mix(b, a, pow(h, .7)); float s = dot(n, d);
        k = mix(k, c, smoothstep(.9965, .998, s)); k += c * pow(max(s, 0.), 24.) * .22;
        gl_FragColor = vec4(k, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  s.renderOrder = -1;
  return s;
}

// Decorado lejano, sin colisión
function backdrop(m) {
  const out = [];
  const add = (geo, color, x, y, z) => {
    const o = new T.Mesh(geo, new T.MeshLambertMaterial({ color }));
    o.position.set(x, y, z);
    out.push(o);
    return o;
  };
  if (m.id === 'patio') {
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * 6.283, r = 40 + (i % 4) * 5, h = 9 + ((i * 7) % 5) * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (i % 3) add(new T.ConeGeometry(1.7, h + 5, 7), 0x2c6e4f, x, (h + 5) / 2, z);
      else {
        add(new T.BoxGeometry(11, h + 2, 9), 0xf3f6fa, x, (h + 2) / 2, z);
        const roof = add(new T.ConeGeometry(8.6, 3, 4), 0xc9613c, x, h + 3.5, z);
        roof.rotation.y = Math.PI / 4;
      }
    }
    add(new T.CylinderGeometry(120, 120, 1, 32), 0xd6b48a, 0, -1.6, 0);
  }
  if (m.id === 'terrazas') {
    add(new T.CircleGeometry(420, 40).rotateX(-Math.PI / 2), 0x3c6fb5, 0, m.sea, 0);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, r = 95 + ((i * 37) % 60), s = 10 + ((i * 13) % 14);
      add(new T.ConeGeometry(s, s * 1.1, 6), [0xb9788a, 0xa56a8b, 0xc98a86][i % 3], Math.cos(a) * r, m.sea + s * 0.45, Math.sin(a) * r);
    }
    // Soportes bajo las terrazas
    for (const [x, z, y, r] of [[0, 0, -3, 6], [0, 25, -1, 4.5], [0, -25, -1, 4.5], [24.5, 0, -4, 4], [-24.5, 0, -4, 4]]) add(new T.CylinderGeometry(r, r * 0.55, y - m.sea + 2, 8), 0xcaa094, x, (y + m.sea - 2) / 2, z);
  }
  return out;
}
