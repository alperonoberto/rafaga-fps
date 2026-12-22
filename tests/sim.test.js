// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMap, MAP_IDS } from '../js/maps.js';
import { World, newBody, stepBody } from '../js/world.js';
import { Nav } from '../js/nav.js';
import { Game } from '../js/game.js';

const idle = () => ({ wx: 0, wz: 0, fwd: false, jump: false, jumpPress: false, crouch: false, dash: false, yaw: 0 });

for (const id of MAP_IDS) {
  test(`${id}: apariciones y objetos alcanzables`, () => {
    const map = loadMap(id), w = new World(map), nav = new Nav(w);
    for (const s of [...map.spawns, ...map.pickups]) {
      const at = `${s.type || 'spawn'} ${s.x},${s.y},${s.z}`;
      assert.ok(w.free(s.x, s.y + 0.01, s.z, 1.8), 'ocupado: ' + at);
      assert.ok(Math.abs(w.floor(s.x, s.y + 0.3, s.z).y - s.y) < 0.05, 'sin suelo: ' + at);
      assert.ok(nav.path(nav.nearest(map.spawns[0].x, map.spawns[0].y, map.spawns[0].z), nav.nearest(s.x, s.y, s.z)), 'aislado: ' + at);
    }
  });

  test(`${id}: las plataformas de salto aciertan`, () => {
    const map = loadMap(id), w = new World(map);
    for (const pad of map.pads) {
      const b = Object.assign(newBody(), { x: pad.x, y: pad.y, z: pad.z, grounded: true });
      stepBody(w, b, idle(), 1 / 120);
      for (let t = 0; !b.grounded && t < 600; t++) stepBody(w, b, idle(), 1 / 120);
      assert.ok(Math.hypot(b.x - pad.to[0], b.z - pad.to[2]) < 1, `pad ${pad.x},${pad.z} cae en ${b.x},${b.y},${b.z}`);
    }
  });

  test(`${id}: nadie sale del mapa y los bots pelean`, () => {
    let kills = 0;
    const g = new Game({ host: true, map: id, bots: 9, difficulty: 'normal', fragLimit: 1e9, timeLimit: 60, endless: true }, { kill: (t, a, e) => { if (e.w >= 0) kills++; } });
    g.balance();
    for (let i = 0; i < 60 * 240; i++) {
      g.step(1 / 60, {});
      if (g.map.sea === undefined) for (const p of g.players.values()) assert.ok(!p.alive || p.body.y > -1.6, `${p.name} bajo el suelo`);
    }
    assert.ok(kills > 30, 'solo ' + kills + ' bajas');
  });
}

test('deslizarse y saltar da más velocidad que correr', () => {
  const w = new World({ solids: [{ x0: -500, y0: -1, z0: -500, x1: 500, y1: 0, z1: 500, mat: 'floor' }], pads: [] });
  const run = newBody();
  run.grounded = true;
  for (let i = 0; i < 240; i++) stepBody(w, run, { ...idle(), wz: -1, fwd: true }, 1 / 120);
  const base = Math.hypot(run.vx, run.vz);
  assert.ok(Math.abs(base - 9.5) < 0.6, 'correr ' + base);
  stepBody(w, run, { ...idle(), wz: -1, fwd: true, crouch: true }, 1 / 120);
  assert.ok(Math.hypot(run.vx, run.vz) > base + 3);
});
