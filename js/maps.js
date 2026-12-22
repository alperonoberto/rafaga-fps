// Escenarios. Cada sólido: [x0, y0, z0, x1, y1, z1, material, rampa?]
// La rampa sube hacia el eje indicado: 'x+', 'x-', 'z+', 'z-'.
// `sym` duplica una pieza girándola 180 grados, así el mapa queda equilibrado.

const FLIP = { 'x+': 'x-', 'x-': 'x+', 'z+': 'z-', 'z-': 'z+' };

function builder() {
  const m = { solids: [], pads: [], spawns: [], pickups: [], deco: [] };
  const box = (x0, y0, z0, x1, y1, z1, mat = 'wall', ramp) => {
    m.solids.push({
      x0: Math.min(x0, x1), y0, z0: Math.min(z0, z1),
      x1: Math.max(x0, x1), y1, z1: Math.max(z0, z1), mat, ramp,
    });
  };
  return {
    m,
    box,
    sym(x0, y0, z0, x1, y1, z1, mat, ramp) {
      box(x0, y0, z0, x1, y1, z1, mat, ramp);
      box(-x0, y0, -z0, -x1, y1, -z1, mat, ramp && FLIP[ramp]);
    },
    // Cierre invisible: frena a los jugadores pero no a las balas
    fence(half, top) {
      this.sym(-half - 1, 8, -half - 1, -half, top, half + 1, 'none');
      this.sym(-half, 8, -half - 1, half, top, -half, 'none');
    },
    pad(x, y, z, to, over) {
      m.pads.push({ x, y, z, r: 1.1, to, over });
      if (x || z) m.pads.push({ x: -x, y, z: -z, r: 1.1, to: [-to[0], to[1], -to[2]], over });
    },
    spawn(x, y, z) {
      for (const s of [1, -1]) m.spawns.push({ x: x * s, y, z: z * s, yaw: Math.atan2(x * s, z * s) });
    },
    item(type, x, y, z) {
      m.pickups.push({ type, x, y, z });
      if (x || z) m.pickups.push({ type, x: -x, y, z: -z });
    },
  };
}

function patio() {
  const b = builder();
  const { m, box, sym, pad, spawn, item } = b;
  const S = 26;
  box(-S, -1, -S, S, 0, S, 'floor');
  sym(-S - 1, -1, -S - 1, -S, 9, S + 1, 'wall');
  sym(-S, -1, -S - 1, S, 9, -S, 'wall');
  b.fence(S, 45);
  // Zócalo de azulejo
  sym(-S, 0, -S, -S + 0.12, 1.5, S, 'tile');
  sym(-S, 0, -S, S, 1.5, -S + 0.12, 'tile');

  // Templete central
  box(-7, 3.6, -7, 7, 4.2, 7, 'floor2');
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(x * 7, 0, z * 7, x * 5.4, 3.6, z * 5.4, 'tile');
  sym(-2, 0, 7, 2, 4.2, 15.5, 'floor2', 'z-');
  // Pretiles cortos
  sym(-7, 4.2, 6.4, -2.6, 5.1, 7, 'wall');
  sym(2.6, 4.2, 6.4, 7, 5.1, 7, 'wall');
  // Fuente bajo el templete
  box(-1.6, 0, -1.6, 1.6, 0.5, 1.6, 'tile');

  // Galerías este y oeste
  sym(20, 3.6, -15, S, 4.2, 15, 'floor2');
  for (const z of [-14.6, -7.5, 0, 7.5, 14.6]) sym(20, 0, z - 0.4, 20.8, 3.6, z + 0.4, 'wall');
  for (const z of [-11.5, -4.5, 4.5, 11.5]) sym(20, 4.2, z - 1.7, 20.4, 5.1, z + 1.7, 'wall');
  sym(21.5, 0, 15, S, 4.2, 23.4, 'floor2', 'z-'); // deja sitio para entrar de frente
  // Pasarelas al templete
  sym(7, 3.8, -1.6, 20, 4.2, 1.6, 'floor2');

  // Muros y cobertura a ras de suelo
  sym(-15, 0, 10, -9, 3, 11, 'wall');
  sym(-15, 0, 10, -14, 3, 17, 'wall');
  sym(9, 0, 9, 12, 1.5, 12, 'tile');
  sym(11.5, 0, -16, 14, 2.4, -13.5, 'wood');
  sym(15, 0, -16, 17, 1.2, -13.5, 'wood');
  sym(-3, 0, 20, 3, 1.2, 21.2, 'tile');

  pad(17, 0, 21.5, [23.5, 4.2, 11], 2);
  pad(-10.5, 0, 4, [-4, 4.2, 4], 2.2);

  for (const p of [[-22, 0, 22], [0, 0, 23.5], [16, 0, 6], [-17.5, 0, 13.5], [23, 4.2, 7], [-5, 4.2, 5], [9, 0, 19]]) spawn(...p);
  item('w4', 0, 4.2, 0);
  item('mega', 0, 0.5, 0);
  item('w5', 23.5, 4.2, 0);
  item('w3', -12.5, 0, 19);
  item('armor', 17.5, 0, 0);
  item('hp', 12.5, 0, 19);
  item('hp', 8.5, 0, -5);
  item('ammo', -20, 0, 20);
  item('ammo', 4.5, 4.2, -4.5);
  return { ...m, id: 'patio', name: 'El patio', blurb: 'Templete central, galerías y pasarelas', kill: -20, size: S,
    colors: { floor: 0xd98a5f, floor2: 0xf2d9b0, wall: 0xf8fafc, tile: 0xffffff, wood: 0xa8683c },
    sky: [0x2f86dc, 0xbfe4f7], fog: [0xbfe4f7, 60, 190], sun: [0.55, 1, 0.35], sunColor: 0xfff3d6, ambient: 0xcfe6ff, ground: 0xd9a27c, light: 1 };
}

function terrazas() {
  const { m, box, sym, pad, spawn, item } = builder();
  // Isla central
  box(-10, -3, -10, 10, 0, 10, 'floor');
  box(-1.5, 0, -1.5, 1.5, 6.6, 1.5, 'tile');
  sym(-7.5, 0, -4, -6.5, 2.2, 2, 'wall');
  sym(3, 0, 6.2, 7, 1.3, 7.2, 'tile');
  // Mirador sobre la columna
  box(-4.5, 6.6, -4.5, 4.5, 7.2, 4.5, 'floor2');
  sym(-4.5, 7.2, -4.5, -2, 8.1, -4, 'wall');

  // Terrazas norte y sur, más altas
  sym(-9, -1, 19, 9, 2.6, 31, 'floor2');
  sym(-2, -0.6, 10, 2, 0, 12, 'floor');
  sym(-2, 0, 12, 2, 2.6, 19, 'floor2', 'z+');
  sym(-9, 2.6, 30, 9, 5.6, 31, 'wall');
  sym(-6, 2.6, 23, -3.4, 4, 25.6, 'wood');
  sym(4, 2.6, 21, 5, 5, 27, 'wall');

  // Terrazas este y oeste, más bajas
  sym(19, -4, -8, 30, -1.5, 8, 'floor');
  sym(10, -1.5, -1.8, 14, 0, 1.8, 'floor2', 'x-');
  sym(10, -2.1, -1.8, 19, -1.5, 1.8, 'floor2');
  sym(29, -1.5, -8, 30, 2, 8, 'wall');
  sym(22, -1.5, 3, 25, 0.3, 4, 'tile');
  sym(22, -1.5, -6, 23, 1, -2.5, 'wall');

  // Caminos diagonales entre terrazas
  sym(9, 2, 22, 16, 2.6, 25, 'floor2');
  sym(16, 2, 16, 19, 2.6, 25, 'floor2');
  sym(16, -1.5, 8, 19, 2.6, 16, 'floor2', 'z+');
  sym(16, -2.1, 5, 19, -1.5, 8, 'floor2');

  pad(0, 2.6, 27.5, [0, 7.2, 3], 3);
  pad(26.5, -1.5, 0, [3, 7.2, 0], 3);
  pad(8, 0, 8.4, [17.5, 2.6, 19], 2);

  for (const p of [[-7, 2.6, 28.5], [7, 2.6, 28.5], [27, -1.5, 6], [27, -1.5, -6], [-8.5, 0, 6], [17.5, 2.6, 23.5]]) spawn(...p);
  item('w5', 0, 7.2, 0);
  item('w4', 0, 2.6, 22);
  item('w3', 24, -1.5, 0);
  item('mega', 17.5, 2.6, 21);
  item('armor', -8.5, 0, -1);
  item('hp', 5, 0, 8.6);
  item('hp', 27, -1.5, -3);
  item('ammo', -7.5, 2.6, 21);
  item('ammo', 21, -1.5, 6.5);
  return { ...m, id: 'terrazas', name: 'Las terrazas', blurb: 'Plataformas sobre el mar: si caes, pierdes', kill: -14, sea: -11, size: 32,
    colors: { floor: 0xe9b7a0, floor2: 0xfbe7d3, wall: 0xfff6ee, tile: 0xffffff, wood: 0x9a5a45 },
    sky: [0x5a4fb0, 0xffb98a], fog: [0xf6b795, 60, 210], sun: [-0.7, 0.62, 0.4], sunColor: 0xffd2a0, ambient: 0xd9c6ff, ground: 0xc08a94, light: 1 };
}

function aljibe() {
  const { m, box, sym, pad, spawn, item } = builder();
  const S = 21;
  // Suelo con estanque central hundido
  sym(-S, -2, -S, S, 0, -9, 'floor');
  sym(-S, -2, -9, -9, 0, 9, 'floor');
  box(-9, -2, -9, 9, -1.4, 9, 'pool');
  sym(-4, -1.4, 5.5, 4, 0, 9, 'floor', 'z+');
  sym(5.5, -1.4, -4, 9, 0, 4, 'floor', 'x+');
  // Muros
  sym(-S - 1, -2, -S - 1, -S, 9.5, S + 1, 'wall');
  sym(-S, -2, -S - 1, S, 9.5, -S, 'wall');
  sym(-S, 0, -S, -S + 0.12, 1.2, S, 'tile');
  sym(-S, 0, -S, S, 1.2, -S + 0.12, 'tile');
  // Cubierta con lucernario
  sym(-S, 8.6, -S, S, 9.5, -7, 'roof');
  sym(-S, 8.6, -7, -7, 9.5, 7, 'roof');
  box(-S - 1, 9.5, -S - 1, S + 1, 10.5, S + 1, 'none');
  // Columnas
  for (const x of [-14, -7, 0, 7, 14]) for (const z of [-14, 14]) box(x - 0.8, 0, z - 0.8, x + 0.8, 8.6, z + 0.8, Math.abs(x) === 7 ? 'tile' : 'wall');
  for (const x of [-14, 14]) for (const z of [-7, 0, 7]) box(x - 0.8, 0, z - 0.8, x + 0.8, 8.6, z + 0.8, z ? 'tile' : 'wall');
  // Entreplanta en dos esquinas y pasarela en cruz
  sym(7, 3.4, 10, S, 4, S, 'floor2');
  sym(10, 3.4, -1.6, S, 4, 10, 'floor2');
  sym(17.5, 0, -10.5, S, 4, -1.6, 'floor2', 'z+');
  sym(-2.5, 0, 17.5, 7, 4, S, 'floor2', 'x+');
  box(-10, 3.4, -1.3, 10, 4, 1.3, 'floor2');
  sym(7, 4, 10, 7.4, 4.9, 16, 'wall');
  // Cobertura
  sym(-12, 0, 17, -9.5, 1.4, 19.5, 'wood');
  sym(-16.8, 0, 9, -15, 2.2, 11, 'wood');
  sym(-7.5, -1.4, 5, -5.5, 0.2, 7, 'tile');

  pad(-10.8, 0, 10.8, [-3, 4, 0.2], 1.2);

  for (const p of [[-19, 0, 19], [-16, 0, 3.5], [-5, 0, 19], [18, 4, 18], [18, 4, 4], [11, 0, 11], [-11, 0, 4]]) spawn(...p);
  item('w4', 0, -1.4, 0);
  item('mega', 0, 4, 0);
  item('w5', 14, 4, 18);
  item('w3', -17.5, 0, 14);
  item('armor', 11, 0, 6);
  item('hp', 7, -1.4, 7);
  item('hp', -2.5, 0, 12);
  item('ammo', 18.5, 4, 0.5);
  item('ammo', -11, 0, 0);
  return { ...m, id: 'aljibe', name: 'El aljibe', blurb: 'Columnas y esquinas: distancia corta', kill: -20, size: S,
    colors: { floor: 0x7f9f94, floor2: 0xcdb98a, wall: 0xc9d6bd, tile: 0xe6eef0, pool: 0x2f8f93, roof: 0xb3bd98, wood: 0x8a6239 },
    sky: [0x3a9ad0, 0xd8f2ea], fog: [0xb8d6c4, 40, 130], sun: [0.25, 1, 0.18], sunColor: 0xfff6d0, ambient: 0xe9fff2, ground: 0x8fae9c, light: 1.12 };
}

export const MAPS = { patio, terrazas, aljibe };
export const MAP_IDS = Object.keys(MAPS);
export const MAP_INFO = MAP_IDS.map((id) => { const { name, blurb } = MAPS[id](); return { id, name, blurb }; });
export const loadMap = (id) => (MAPS[id] || patio)();
