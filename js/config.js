// Constantes compartidas por toda la partida. Cambia aquí el equilibrio del juego.

export const VERSION = 3; // súbela si cambias el protocolo de red
export const MAX_PLAYERS = 10;

export const MOVE = {
  gravity: 23,
  run: 9.5,
  crouch: 4.8,
  groundAccel: 11,
  airAccel: 2.4,
  airControl: 5.5,
  friction: 7,
  slideFriction: 0.55,
  slideBoost: 4.5,
  slideMax: 17.5,
  jump: 8.4,
  dashSpeed: 21,
  dashTime: 0.16,
  dashCooldown: 2,
  softCap: 24,
  step: 0.55,
  radius: 0.4,
  height: 1.8,
  lowHeight: 1.1,
};

export const RULES = {
  hp: 100,
  hpMax: 200,
  armorMax: 100,
  armorAbsorb: 0.6,
  killHeal: 20,
  respawn: 2,
  spawnShield: 1.2,
  selfDamage: 0.4,
  intermission: 9,
};

// kind: "hit" impacta al instante, "proj" lanza un proyectil
export const WEAPONS = [
  { id: 0, name: 'Pistola', kind: 'hit', dmg: 24, head: 2, rate: 0.17, auto: false, pellets: 1, spread: 0.004, bloom: 0.012, ammo: Infinity, max: Infinity, kick: 0.5, color: 0xfff1b0, push: 1 },
  { id: 1, name: 'Fusil', kind: 'hit', dmg: 13, head: 1.7, rate: 0.085, auto: true, pellets: 1, spread: 0.007, bloom: 0.006, ammo: 120, max: 240, kick: 0.32, color: 0xffe07a, push: 0.5 },
  { id: 2, name: 'Escopeta', kind: 'hit', dmg: 9, head: 1.3, rate: 0.72, auto: true, pellets: 11, spread: 0.075, bloom: 0, ammo: 14, max: 36, kick: 1.6, color: 0xffc34d, push: 0.9 },
  { id: 3, name: 'Plasma', kind: 'proj', dmg: 21, splash: 12, radius: 1.8, speed: 44, rate: 0.105, auto: true, spread: 0.008, ammo: 60, max: 180, kick: 0.25, color: 0x35e0c2, push: 3 },
  { id: 4, name: 'Lanzacohetes', kind: 'proj', dmg: 100, splash: 90, radius: 4.6, speed: 33, rate: 0.82, auto: true, spread: 0, ammo: 8, max: 24, kick: 1.8, color: 0xff7a2f, push: 15 },
  { id: 5, name: 'Francotirador', kind: 'hit', dmg: 85, head: 1.8, rate: 1.2, auto: false, pellets: 1, spread: 0, bloom: 0, ammo: 8, max: 20, kick: 2, color: 0xc7f0ff, push: 4, zoom: 3.2 },
];
export const START_WEAPONS = [0, 1, 2];

// Modos de juego. En «armas» todos recorren la misma escalera, de la primera a la última.
export const MODES = {
  todos: { label: 'Todos contra todos', blurb: 'Recoge armas y suma bajas' },
  armas: { label: 'Juego de armas', blurb: 'Dos bajas con cada arma y pasas a la siguiente' },
};
export const LADDER = [1, 2, 3, 4, 5, 0];
export const PER_WEAPON = 2;
export const LADDER_KILLS = LADDER.length * PER_WEAPON;
export const rungOf = (kills) => Math.min(LADDER.length - 1, Math.floor(Math.max(0, kills) / PER_WEAPON));

export const PICKUPS = {
  hp: { respawn: 12, label: '+25 de vida' },
  mega: { respawn: 35, label: 'Vida +100' },
  armor: { respawn: 20, label: '+50 de armadura' },
  ammo: { respawn: 12, label: 'Munición' },
  w3: { respawn: 16, label: 'Plasma', weapon: 3 },
  w4: { respawn: 20, label: 'Lanzacohetes', weapon: 4 },
  w5: { respawn: 20, label: 'Francotirador', weapon: 5 },
};

export const DIFFICULTY = {
  facil: { label: 'Fácil', react: 0.75, err: 0.105, turn: 3.2, dodge: 0.25, view: 38, head: 0 },
  normal: { label: 'Normal', react: 0.45, err: 0.06, turn: 5.5, dodge: 0.55, view: 55, head: 0.05 },
  dificil: { label: 'Difícil', react: 0.26, err: 0.033, turn: 9, dodge: 0.85, view: 80, head: 0.2 },
  pesadilla: { label: 'Pesadilla', react: 0.13, err: 0.021, turn: 15, dodge: 1, view: 120, head: 0.4 },
};

// Colores vivos que no aparecen en ningún escenario, para distinguir a los rivales
export const COLORS = [0xff3d2e, 0xff8a00, 0xd81e8c, 0x7a2be0, 0x12a150, 0xe5b800, 0x00a3a3, 0x9c4a1a, 0xff5fa2, 0x3b3f4a];

export const BOT_NAMES = ['Tramontana', 'Levante', 'Poniente', 'Siroco', 'Cierzo', 'Lebeche', 'Galerna', 'Ábrego', 'Mistral', 'Solano', 'Bora', 'Terral'];

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapAngle = (a) => {
  a = (a + Math.PI) % (2 * Math.PI);
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const dirFrom = (yaw, pitch) => [
  -Math.sin(yaw) * Math.cos(pitch),
  Math.sin(pitch),
  -Math.cos(yaw) * Math.cos(pitch),
];
// Generador con semilla: todos los jugadores ven los mismos perdigones
export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
