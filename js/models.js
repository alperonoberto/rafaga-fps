// Modelos hechos con cajas y cilindros. El cañón apunta a -Z.
import * as T from '../vendor/three.module.min.js';
import { WEAPONS } from './config.js';

const cache = new Map();
const mat = (c, glow = 0) => {
  const k = c + ':' + glow;
  if (!cache.has(k)) cache.set(k, new T.MeshLambertMaterial({ color: c, emissive: glow ? c : 0, emissiveIntensity: glow }));
  return cache.get(k);
};
const BOX = new T.BoxGeometry(1, 1, 1);
const CYL = new T.CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2);

export function box(parent, c, w, h, d, x, y, z, glow) {
  const m = new T.Mesh(BOX, mat(c, glow));
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function tube(parent, c, r, len, x, y, z, glow) {
  const m = new T.Mesh(CYL, mat(c, glow));
  m.scale.set(r * 2, r * 2, len);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const INK = 0x16234f, STEEL = 0x8fa3c4, WHITE = 0xf4f7fb, WOOD = 0xa8683c;

export function weapon(id) {
  const g = new T.Group();
  const c = WEAPONS[id].color;
  let muzzle = -0.5;
  switch (id) {
    case 0:
      box(g, WHITE, 0.07, 0.09, 0.34, 0, 0.03, -0.12);
      box(g, INK, 0.05, 0.04, 0.3, 0, -0.03, -0.1);
      box(g, INK, 0.06, 0.17, 0.08, 0, -0.1, 0.02).rotation.x = 0.25;
      box(g, 0xffd21f, 0.02, 0.025, 0.03, 0, 0.09, -0.27);
      muzzle = -0.32;
      break;
    case 1:
      box(g, INK, 0.08, 0.11, 0.42, 0, 0, -0.08);
      box(g, WHITE, 0.085, 0.05, 0.3, 0, 0.055, -0.1);
      tube(g, STEEL, 0.02, 0.3, 0, 0.015, -0.42);
      box(g, INK, 0.05, 0.2, 0.08, 0, -0.14, -0.1).rotation.x = -0.2;
      box(g, INK, 0.05, 0.14, 0.06, 0, -0.11, 0.09).rotation.x = 0.3;
      box(g, WHITE, 0.06, 0.1, 0.16, 0, -0.01, 0.2);
      box(g, 0xffd21f, 0.02, 0.05, 0.05, 0, 0.105, -0.05);
      muzzle = -0.58;
      break;
    case 2:
      tube(g, STEEL, 0.032, 0.62, -0.033, 0.035, -0.32);
      tube(g, STEEL, 0.032, 0.62, 0.033, 0.035, -0.32);
      box(g, WOOD, 0.11, 0.07, 0.24, 0, -0.03, -0.34);
      box(g, INK, 0.1, 0.12, 0.2, 0, 0, 0);
      box(g, WOOD, 0.07, 0.11, 0.24, 0, -0.06, 0.18).rotation.x = 0.25;
      muzzle = -0.64;
      break;
    case 3:
      box(g, WHITE, 0.12, 0.14, 0.4, 0, 0, -0.08);
      box(g, INK, 0.13, 0.05, 0.3, 0, -0.06, -0.08);
      for (let i = 0; i < 3; i++) box(g, c, 0.135, 0.09, 0.035, 0, 0.02, -0.2 + i * 0.09, 0.8);
      tube(g, INK, 0.05, 0.16, 0, 0.01, -0.34);
      tube(g, c, 0.032, 0.18, 0, 0.01, -0.34, 0.9);
      box(g, INK, 0.05, 0.14, 0.07, 0, -0.13, 0.05).rotation.x = 0.3;
      muzzle = -0.44;
      break;
    case 4:
      tube(g, WHITE, 0.085, 0.8, 0, 0.05, -0.15);
      tube(g, INK, 0.1, 0.12, 0, 0.05, -0.52);
      tube(g, 0xe2472f, 0.05, 0.1, 0, 0.05, -0.56, 0.4);
      tube(g, INK, 0.1, 0.1, 0, 0.05, 0.24);
      box(g, INK, 0.05, 0.16, 0.07, 0, -0.1, 0).rotation.x = 0.25;
      box(g, INK, 0.05, 0.12, 0.07, 0, -0.08, -0.26);
      muzzle = -0.6;
      break;
    default:
      box(g, WHITE, 0.07, 0.1, 0.5, 0, 0, -0.05);
      tube(g, INK, 0.02, 0.66, 0, 0.015, -0.6);
      box(g, INK, 0.05, 0.05, 0.1, 0, 0.015, -0.93);
      tube(g, INK, 0.036, 0.26, 0, 0.115, -0.08);
      tube(g, 0x6fd0ff, 0.03, 0.27, 0, 0.115, -0.08, 0.7);
      box(g, INK, 0.05, 0.13, 0.07, 0, -0.1, 0.08).rotation.x = 0.3;
      box(g, WHITE, 0.055, 0.12, 0.2, 0, -0.03, 0.28);
      muzzle = -0.98;
  }
  g.userData.muzzle = muzzle;
  return g;
}

export function character(color) {
  const root = new T.Group();
  const dark = new T.Color(color).multiplyScalar(0.55).getHex();
  const legs = [-1, 1].map((s) => {
    const l = new T.Group();
    l.position.set(s * 0.14, 0.78, 0);
    box(l, INK, 0.19, 0.62, 0.22, 0, -0.33, 0);
    box(l, WHITE, 0.21, 0.16, 0.32, 0, -0.7, -0.04);
    root.add(l);
    return l;
  });
  const up = new T.Group();
  up.position.y = 0.76;
  root.add(up);
  box(up, color, 0.56, 0.58, 0.32, 0, 0.32, 0, 0.35);
  box(up, dark, 0.58, 0.1, 0.34, 0, 0.07, 0);
  const head = new T.Group();
  head.position.y = 0.84;
  up.add(head);
  box(head, color, 0.36, 0.36, 0.36, 0, 0, 0, 0.35);
  box(head, WHITE, 0.3, 0.11, 0.05, 0, 0.03, -0.18, 0.5);
  // Banderola que ondea con la velocidad
  const flag = new T.Group();
  flag.position.set(0, 0.5, 0.17);
  up.add(flag);
  box(flag, 0xffd21f, 0.16, 0.03, 0.3, 0, 0, 0.15, 0.2);
  const tail = new T.Group();
  tail.position.z = 0.3;
  flag.add(tail);
  box(tail, 0xffd21f, 0.12, 0.03, 0.3, 0, 0, 0.15, 0.2);
  const arms = new T.Group();
  arms.position.y = 0.46;
  up.add(arms);
  box(arms, color, 0.15, 0.15, 0.46, 0.3, -0.04, -0.2, 0.35);
  const left = box(arms, color, 0.15, 0.15, 0.5, -0.16, -0.06, -0.28, 0.35);
  left.rotation.y = -0.6;
  const hold = new T.Group();
  hold.position.set(0.18, 0.02, -0.42);
  arms.add(hold);
  return { root, legs, up, head, arms, hold, flag, tail };
}

export function pickup(type) {
  const g = new T.Group();
  const GREEN = 0x19a65a;
  if (type === 'hp' || type === 'mega') {
    const s = type === 'mega' ? 1.6 : 1;
    box(g, WHITE, 0.5 * s, 0.4 * s, 0.5 * s, 0, 0, 0, 0.25);
    box(g, GREEN, 0.3 * s, 0.09 * s, 0.52 * s, 0, 0, 0, 0.5);
    box(g, GREEN, 0.09 * s, 0.28 * s, 0.52 * s, 0, 0, 0, 0.5);
    box(g, GREEN, 0.52 * s, 0.09 * s, 0.3 * s, 0, 0, 0, 0.5);
    box(g, GREEN, 0.52 * s, 0.28 * s, 0.09 * s, 0, 0, 0, 0.5);
  } else if (type === 'armor') {
    box(g, 0x2f6fe0, 0.6, 0.5, 0.16, 0, 0.08, 0, 0.4);
    box(g, 0x2f6fe0, 0.4, 0.2, 0.16, 0, -0.24, 0, 0.4);
    box(g, 0xffd21f, 0.12, 0.5, 0.2, 0, 0.02, 0, 0.3);
  } else if (type === 'ammo') {
    box(g, INK, 0.5, 0.3, 0.34, 0, -0.05, 0);
    for (let i = -1; i <= 1; i++) tube(g, 0xffd21f, 0.05, 0.2, i * 0.14, 0.17, 0, 0.4).rotation.x = Math.PI / 2;
  } else {
    const w = weapon(+type[1]);
    w.scale.setScalar(1.5);
    w.rotation.z = 0.15;
    g.add(w);
  }
  return g;
}
