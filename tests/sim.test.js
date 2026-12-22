// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMap, MAP_IDS } from '../js/maps.js';
import { World, newBody, stepBody } from '../js/world.js';
import { Nav } from '../js/nav.js';
import { Game } from '../js/game.js';
import { LADDER, LADDER_KILLS } from '../js/config.js';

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

for (const id of MAP_IDS) {
  test(`${id}: las rampas no frenan ni dan escalones en sus extremos`, () => {
    const map = loadMap(id), w = new World(map);
    for (const s of map.solids.filter((q) => q.ramp)) {
      const x = s.ramp[0] === 'x', up = s.ramp[1] === '+' ? 1 : -1;
      const [a, b] = x ? [s.x0, s.x1] : [s.z0, s.z1];
      const high = up > 0 ? b : a, mid = x ? (s.z0 + s.z1) / 2 : (s.x0 + s.x1) / 2;
      const slope = (s.y1 - s.y0) / (b - a);
      for (const dir of [1, -1]) for (const jump of [false, true]) {
        // cruza el extremo superior en los dos sentidos
        const d = up * dir, p = newBody();
        p.x = x ? high - d * 2 : mid; p.z = x ? mid : high - d * 2;
        p.y = w.floor(p.x, s.y1 + 0.3, p.z).y; p.grounded = true;
        p.vx = x ? d * 9.5 : 0; p.vz = x ? 0 : d * 9.5;
        const at = `${id} rampa ${s.x0},${s.z0} ${dir > 0 ? 'subiendo' : 'bajando'}${jump ? ' a saltos' : ''}`;
        for (let i = 0; i < 44; i++) {
          const y = p.y;
          stepBody(w, p, { ...idle(), wx: x ? d : 0, wz: x ? 0 : d, fwd: true, jump }, 1 / 120);
          assert.ok(Math.hypot(p.vx, p.vz) > 8, 'frenazo en ' + at);
          if (!jump) assert.ok(Math.abs(p.y - y) < slope * 0.085 + 0.015, `escalón de ${(p.y - y).toFixed(2)} en ${at}`);
        }
      }
    }
  });
}

test('juego de armas: escalera, retroceso al caer y final', () => {
  let won = false;
  const rungs = [];
  const g = new Game({ host: true, mode: 'armas', map: 'patio', bots: 1, difficulty: 'facil', fragLimit: 99, timeLimit: 300 }, { end: () => { won = true; }, rung: (p, i) => rungs.push(i) });
  const me = g.join({ name: 'Yo', local: true });
  g.balance();
  const bot = [...g.players.values()].find((p) => p.bot);
  const hit = (w) => { bot.alive = true; bot.shield = 0; bot.hp = 1; bot.ar = 0; g.hit(me, { t: bot.id, w, n: 1, hd: 0, f: 1, k: null }); };
  assert.deepEqual([...me.own], [LADDER[0]]);
  assert.ok(g.items.every((i) => !/^w|ammo/.test(i.type)), 'no debe haber armas en el suelo');
  hit(5);
  assert.equal(me.kills, 0, 'un arma que no toca no cuenta');
  hit(LADDER[0]); hit(LADDER[0]);
  assert.equal(me.w, LADDER[1]);
  g.kill(me, null, -1, false);
  assert.equal(me.kills, 1);
  g.spawn(me);
  assert.equal(me.w, LADDER[0], 'caerse hace retroceder');
  for (let i = 0; i < 50 && !won; i++) hit(me.w);
  assert.equal(me.kills, LADDER_KILLS);
  assert.deepEqual(rungs.slice(-5), [1, 2, 3, 4, 5]);
});

test('juego de armas: los bots lo terminan solos', () => {
  let won = null;
  const g = new Game({ host: true, mode: 'armas', map: 'aljibe', bots: 7, difficulty: 'dificil', timeLimit: 900 }, { end: (q) => { won ??= q.ranking()[0].kills; } });
  g.balance();
  for (let i = 0; i < 60 * 900 && won === null; i++) g.step(1 / 60, {});
  assert.equal(won, LADDER_KILLS);
  assert.ok(g.timeLeft > 0, 'se acabó el tiempo');
});

for (const mode of ['todos', 'armas']) {
  test(`${mode}: la puntuación nunca baja de cero`, () => {
    const g = new Game({ host: true, mode, map: 'terrazas', bots: 1, difficulty: 'facil', fragLimit: 20, timeLimit: 300 }, {});
    const me = g.join({ name: 'Yo', local: true });
    g.balance();
    const bot = [...g.players.values()].find((p) => p.bot);
    g.kill(me, null, -1, false); // caída con 0 bajas
    assert.equal(me.kills, 0);
    g.spawn(me);
    g.kill(me, me, 4, false); // con su propio cohete
    assert.equal(me.kills, 0);
    assert.equal(me.deaths, 2, 'la muerte sí cuenta');
    g.spawn(me);
    g.kill(bot, me, me.w, false);
    assert.equal(me.kills, 1);
    g.kill(me, null, -1, false);
    assert.equal(me.kills, 0, 'con bajas, caerse sigue restando una');
    assert.equal(g.add({ id: 99, name: 'Heredado', color: 1, kills: -3 }).kills, 0);
  });
}
