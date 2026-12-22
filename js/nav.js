// Malla de navegación para los bots. Se calcula sola a partir del escenario,
// así que un mapa nuevo no necesita marcar puntos a mano.
import { MOVE } from './config.js';
import { topAt } from './world.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Nav {
  constructor(world) {
    this.w = world;
    const n = (this.half = Math.ceil(world.map.size) + 1);
    this.side = n * 2 + 1;
    this.cols = new Array(this.side * this.side);
    this.nodes = [];
    for (let ix = 0; ix < this.side; ix++) {
      for (let iz = 0; iz < this.side; iz++) {
        const x = ix - n, z = iz - n;
        const col = [];
        const tops = new Set();
        for (const s of world.solids) {
          if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
          tops.add(+topAt(s, x, z).toFixed(3));
        }
        for (const y of tops) {
          if (y < world.map.kill || !world.free(x, y + 0.56, z, MOVE.height - 0.5)) continue;
          const f = world.floor(x, y + 0.56, z);
          if (f.y > y + 0.56 || !world.free(x, Math.max(y, f.y) + 0.002, z, MOVE.height)) continue;
          if (col.some((i) => Math.abs(this.nodes[i].y - y) < 0.3)) continue;
          col.push(this.nodes.length);
          this.nodes.push({ i: this.nodes.length, x, y, z, ix, iz, links: [], edge: 0, comp: -1 });
        }
        this.cols[ix * this.side + iz] = col;
      }
    }
    this.link();
    this.prune();
    const N = this.nodes.length;
    this.g = new Float32Array(N);
    this.from = new Int32Array(N);
    this.stamp = new Uint32Array(N);
    this.done = new Uint32Array(N);
    this.run = 0;
  }

  colAt(ix, iz) {
    if (ix < 0 || iz < 0 || ix >= this.side || iz >= this.side) return [];
    return this.cols[ix * this.side + iz];
  }

  level(ix, iz, y, tol = 0.75) {
    for (const j of this.colAt(ix, iz)) if (Math.abs(this.nodes[j].y - y) <= tol) return this.nodes[j];
    return null;
  }

  link() {
    const w = this.w;
    for (const a of this.nodes) {
      for (const [dx, dz] of DIRS) {
        const diag = dx && dz;
        const len = diag ? 1.414 : 1;
        if (!this.level(a.ix + dx, a.iz + dz, a.y)) a.edge++;
        if (diag && (!this.level(a.ix + dx, a.iz, a.y) || !this.level(a.ix, a.iz + dz, a.y))) continue;
        for (const j of this.colAt(a.ix + dx, a.iz + dz)) {
          const b = this.nodes[j];
          const dy = b.y - a.y;
          if (dy > 2.4 || dy < -9) continue;
          if (diag && Math.abs(dy) > 0.6) continue;
          const hi = Math.max(a.y, b.y) + 0.05;
          if (Math.abs(dy) > 0.75) {
            // salto o caída: hace falta aire libre en la columna más baja
            const low = dy > 0 ? a : b;
            if (!w.free(low.x, hi, low.z, MOVE.height)) continue;
            if (!w.free((a.x + b.x) / 2, hi, (a.z + b.z) / 2, MOVE.height)) continue;
            a.links.push({ to: j, cost: dy > 0 ? 3 + dy * 2 : 1.5 - dy * 0.25, kind: dy > 0 ? 'jump' : 'drop' });
          } else {
            if (!w.free((a.x + b.x) / 2, hi + 0.35, (a.z + b.z) / 2, MOVE.height - 0.4)) continue;
            a.links.push({ to: j, cost: len + Math.abs(dy), kind: 'walk' });
          }
        }
      }
    }
    for (const a of this.nodes) for (const l of a.links) l.cost += this.nodes[l.to].edge * 0.18;
    for (const pad of w.map.pads) {
      const land = this.nearest(pad.to[0], pad.to[1], pad.to[2]);
      if (!land) continue;
      for (const a of this.nodes) {
        if (Math.abs(a.y - pad.y) < 0.5 && Math.hypot(a.x - pad.x, a.z - pad.z) < 1.2) {
          a.links = [{ to: land.i, cost: 6, kind: 'pad' }];
          a.pad = true;
        }
      }
    }
  }

  // Descarta las zonas a las que no se llega o de las que no se sale
  prune() {
    const N = this.nodes.length;
    const back = Array.from({ length: N }, () => []);
    for (const a of this.nodes) for (const l of a.links) back[l.to].push(a.i);
    const s = this.w.map.spawns[0];
    const start = this.nearest(s.x, s.y, s.z).i;
    const flood = (next) => {
      const seen = new Uint8Array(N);
      const q = [start];
      seen[start] = 1;
      while (q.length) for (const j of next(q.pop())) if (!seen[j]) { seen[j] = 1; q.push(j); }
      return seen;
    };
    const f = flood((i) => this.nodes[i].links.map((l) => l.to));
    const b = flood((i) => back[i]);
    this.good = this.nodes.filter((n) => f[n.i] && b[n.i]).map((n) => n.i);
    const ok = new Set(this.good);
    for (const a of this.nodes) {
      a.ok = ok.has(a.i);
      a.links = a.links.filter((l) => ok.has(l.to));
    }
  }

  nearest(x, y, z) {
    const cx = Math.round(x) + this.half, cz = Math.round(z) + this.half;
    let best = null, bd = Infinity;
    for (let r = 0; r <= 4; r++) {
      for (let ix = cx - r; ix <= cx + r; ix++) for (let iz = cz - r; iz <= cz + r; iz++) {
        if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== r) continue;
        for (const j of this.colAt(ix, iz)) {
          const n = this.nodes[j];
          if (n.ok === false) continue;
          const dy = n.y - y;
          const d = Math.hypot(n.x - x, n.z - z) + (dy > 0.7 ? dy * 4 : Math.abs(dy) * 1.2);
          if (d < bd) { bd = d; best = n; }
        }
      }
      if (best && bd < r + 1) break;
    }
    return best;
  }

  random() {
    return this.nodes[this.good[(Math.random() * this.good.length) | 0]];
  }

  // Suelo seguro alrededor de un punto
  safe(x, y, z) {
    const n = this.level(Math.round(x) + this.half, Math.round(z) + this.half, y, 1.1);
    return !!n && !n.pad;
  }

  // ¿Hay suelo pisable debajo, hasta 5 m?
  nearFloor(x, y, z) {
    for (const j of this.colAt(Math.round(x) + this.half, Math.round(z) + this.half)) {
      const d = y - this.nodes[j].y;
      if (d > -1 && d < 5) return true;
    }
    return false;
  }

  clearLine(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.ceil(d * 2);
    let y = a.y;
    for (let i = 1; i < k; i++) {
      const x = a.x + ((b.x - a.x) * i) / k, z = a.z + ((b.z - a.z) * i) / k;
      const n = this.level(Math.round(x) + this.half, Math.round(z) + this.half, y, 0.6);
      if (!n || (n.pad && !b.pad)) return false;
      y = n.y;
    }
    return Math.abs(y - b.y) < 0.8;
  }

  path(a, b) {
    if (!a || !b) return null;
    const { nodes, g, from, stamp, done } = this;
    const run = ++this.run;
    const h = (n) => Math.hypot(n.x - b.x, n.z - b.z) * 0.9 + Math.abs(n.y - b.y) * 0.3;
    const heap = [[h(a), a.i]];
    const push = (e) => {
      let i = heap.push(e) - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let c = i * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[i][0] <= heap[c][0]) break;
          [heap[c], heap[i]] = [heap[i], heap[c]];
          i = c;
        }
      }
      return top;
    };
    g[a.i] = 0; from[a.i] = -1; stamp[a.i] = run;
    while (heap.length) {
      const i = pop()[1];
      if (done[i] === run) continue;
      done[i] = run;
      if (i === b.i) {
        const out = [];
        for (let k = i; k !== -1; k = from[k]) out.push(nodes[k]);
        return out.reverse();
      }
      for (const l of nodes[i].links) {
        const c = g[i] + l.cost;
        if (stamp[l.to] === run && c >= g[l.to]) continue;
        stamp[l.to] = run; g[l.to] = c; from[l.to] = i;
        push([c + h(nodes[l.to]), l.to]);
      }
    }
    return null;
  }
}
