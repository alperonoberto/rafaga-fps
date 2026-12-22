// Arranque, menús, entrada y bucle principal.
import { COLORS, MODES, LADDER, DIFFICULTY, PICKUPS, WEAPONS, RULES, clamp } from './config.js';
import { Game, eyeOf } from './game.js';
import { rayPlayer } from './world.js';
import { MAP_INFO, MAP_IDS } from './maps.js';
import { View } from './view.js';
import { Hud } from './hud.js';
import { sfx, unlock, setVolume, listen } from './audio.js';
import { azulejo } from './textures.js';
import { HostLink, joinOrHost, quickMatch, ClientLink, newCode, cleanCode, isPublic } from './net.js';

const $ = (id) => document.getElementById(id);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];

// ---------- Ajustes guardados ----------
const conf = { name: '', sens: 1, fov: 103, vol: 0.6, quality: 1, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, auto: true, invert: false, mode: 'todos', map: 'patio', difficulty: 'normal', bots: 5, fill: 3, frags: 20, color: COLORS[(Math.random() * COLORS.length) | 0] };
try { Object.assign(conf, JSON.parse(localStorage.getItem('rafaga') || '{}')); } catch { /* sin almacenamiento */ }
if (!MAP_IDS.includes(conf.map)) conf.map = 'patio';
if (!MODES[conf.mode]) conf.mode = 'todos';
if (!DIFFICULTY[conf.difficulty]) conf.difficulty = 'normal';
const save = () => { try { localStorage.setItem('rafaga', JSON.stringify(conf)); } catch { /* sin almacenamiento */ } };
const myName = () => conf.name.trim() || 'Jugador';

document.documentElement.style.setProperty('--tile', `url(${azulejo(256).toDataURL()})`);

let view;
try {
  view = new View($('game'));
} catch (e) {
  $$('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== 'error'; });
  $('errtitle').textContent = 'Tu navegador no puede mostrar gráficos 3D';
  $('errtext').textContent = 'Activa la aceleración por hardware (WebGL) en los ajustes del navegador y recarga la página.';
  throw e;
}
const hud = new Hud();
let game = null;
let link = null;
let mode = 'menu'; // menu | play
let paused = false;
let attempt = 0;
let screen = 'home', back = 'home';
let deadBy = null, camDead = false;

// ---------- Entrada ----------
const keys = new Set();
const input = { yaw: 0, pitch: 0, wx: 0, wz: 0, fwd: false, jump: false, jumpPress: false, crouch: false, dash: false, fire: false, firePress: false, zoom: false, dx: 0, dy: 0 };
let mouseL = false, mouseR = false, showBoard = false;
// Al capturar el ratón, el navegador lo recoloca y puede avisar de un salto falso enorme.
// Se descarta lo que llegue justo después para que la cámara no acabe mirando al cielo.
const SETTLE = 350;
let lockedAt = 0, skip = 0, frameMs = 16, armed = false, movedAt = 0;
const arm = () => { if (!armed) { armed = true; lockedAt = performance.now(); skip = 1; } };
let free = false; // el navegador no deja capturar el ratón (por ejemplo, dentro de un visor)
const locked = () => document.pointerLockElement === $('game');
const active = () => mode === 'play' && !paused;

async function grab() {
  const c = $('game');
  let error = null;
  try {
    await c.requestPointerLock({ unadjustedMovement: true });
  } catch (e) {
    error = e;
    if (e?.name === 'NotSupportedError') { error = null; try { await c.requestPointerLock(); } catch (e2) { error = e2; } }
  }
  setTimeout(() => {
    if (locked() || !active()) return;
    // Tras pulsar Esc, Chrome obliga a esperar un momento: basta con otro clic
    free = !c.requestPointerLock || error?.name === 'SecurityError' || error?.name === 'WrongDocumentError';
    hud.shout(free ? 'Mueve el ratón para mirar' : 'Haz clic para jugar', free ? 'Este visor no permite capturar el ratón. En una pestaña normal irá mejor.' : null, free ? 4 : 60);
  }, 400);
}

addEventListener('keydown', (e) => {
  if (!active()) return;
  if (e.code === 'Tab') { showBoard = true; e.preventDefault(); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'Quote', 'Slash'].includes(e.code) || (e.ctrlKey && e.code !== 'KeyR')) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') input.jumpPress = true;
  if (e.code === 'KeyE') input.dash = true;
  const me = game?.me;
  if (me?.alive) {
    if (e.code === 'KeyQ') game.select(me, me.lastW);
    const n = /^Digit([1-6])$/.exec(e.code);
    if (n) game.select(me, +n[1] - 1);
  }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Tab') showBoard = false; });
addEventListener('blur', () => { keys.clear(); mouseL = mouseR = showBoard = false; });
addEventListener('mousemove', (e) => {
  if (!active() || !(locked() || free)) return;
  if (!e.movementX && !e.movementY) { if (locked()) arm(); return; }
  if (locked()) arm(); // este aviso puede llegar antes que 'pointerlockchange'
  if (locked() && (e.timeStamp < lockedAt + SETTLE || performance.now() < lockedAt + SETTLE || skip-- > 0)) return;
  // Un giro real acelera poco a poco; un salto grande desde parado es falso (escritorio remoto, máquina virtual)
  const rested = e.timeStamp - movedAt > 100;
  const most = rested ? 250 : Math.min(500, 200 + frameMs * 10);
  if (!(Math.abs(e.movementX) < most && Math.abs(e.movementY) < most)) return;
  movedAt = e.timeStamp;
  const k = 0.0021 * conf.sens * (input.zoom ? 1 / WEAPONS[5].zoom : 1);
  input.yaw -= e.movementX * k;
  input.pitch = clamp(input.pitch - e.movementY * k * (conf.invert ? -1 : 1), -1.55, 1.55);
  input.dx += e.movementX; input.dy += e.movementY;
});
$('game').addEventListener('mousedown', (e) => {
  if (!active()) return;
  unlock();
  if (!locked() && !free) { grab(); return; }
  if (e.button === 0) { mouseL = true; input.firePress = true; }
  if (e.button === 2) mouseR = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); });
let wheelAt = 0;
addEventListener('wheel', (e) => {
  const me = game?.me;
  if (!active() || !me?.alive || performance.now() - wheelAt < 60) return;
  wheelAt = performance.now();
  const s = Math.sign(e.deltaY);
  for (let i = 1; i <= 6; i++) { const w = (me.w + s * i + 12) % 6; if (me.own.has(w)) { game.select(me, w); break; } }
}, { passive: true });
document.addEventListener('pointerlockchange', () => {
  if (locked()) { arm(); free = false; if (hud.shoutT > 5) hud.shoutT = 0; } else { armed = false; if (active()) pause(); }
});
addEventListener('beforeunload', (e) => { if (active()) e.preventDefault(); });

function readInput() {
  const f = (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown'));
  const r = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'));
  const s = Math.sin(input.yaw), c = Math.cos(input.yaw), l = f && r ? Math.SQRT1_2 : 1;
  input.wx = (-s * f + c * r) * l; input.wz = (-c * f - s * r) * l;
  input.fwd = !!f && !r;
  input.jump = keys.has('Space');
  input.crouch = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyC');
  input.zoom = mouseR && !!game?.me && !!WEAPONS[game.me.w].zoom && game.me.alive;
  input.fire = mouseL || input.firePress;
  if (!active()) { input.wx = input.wz = 0; input.jump = input.crouch = input.fire = input.zoom = input.dash = input.jumpPress = input.firePress = false; }
}

// ---------- Sucesos del juego → imagen, sonido y marcador ----------
const at = (p) => (p === game?.me ? null : [p.body.x, p.body.y + 1, p.body.z]);
const quiet = () => mode !== 'play';
const fx = {
  map: (g) => view.loadMap(g),
  leave: (p) => view.dropAvatar(p.id),
  autoSwitch: () => conf.auto,
  spawn(p) {
    if (p !== game?.me) return;
    input.yaw = p.yaw; input.pitch = 0; input.firePress = false; camDead = false; deadBy = null;
  },
  shot(p, W, ends, o) { view.shot(p, W, ends, o, game); if (!quiet()) sfx.shot(W.id, p === game.me ? null : o); },
  boom(p, W) { view.boom(p, W); if (!quiet()) sfx.boom(W.id, p); },
  damage(t, a, ev) {
    if (quiet()) return;
    if (a === game.me && t !== a) { hud.hitmark(ev.h); sfx.hit(ev.h); }
    if (t === game.me) { hud.hurt(ev.n, a && a !== t ? a.body : null, t); sfx.hurt(); }
  },
  kill(t, a, ev) {
    view.burst(t);
    if (quiet()) return;
    hud.feed(a, t, ev.w, ev.h, game.me);
    if (t === game.me) {
      sfx.die();
      deadBy = a && a !== t ? a : null; camDead = true;
      hud.shout(deadBy ? `Te ha eliminado ${a.name}` : ev.w < 0 ? 'Te has caído' : 'Te has volado', 'Vuelves enseguida', RULES.respawn);
    } else if (a === game.me) {
      sfx.kill();
      hud.shout(hud.streak(a.streak) || 'Eliminado', t.name, 1.4);
    }
  },
  rung(p, i) {
    if (quiet()) return;
    if (p === game.me) {
      sfx.item(true);
      hud.shout(WEAPONS[LADDER[i]].name, i === LADDER.length - 1 ? 'Última arma: dos bajas y ganas' : `Arma ${i + 1} de ${LADDER.length}`, 1.6);
    } else if (i === LADDER.length - 1) hud.toast(`${p.name} ya tiene la última arma`);
  },
  pickup(it, p) {
    if (quiet() || p !== game.me) return;
    hud.toast(PICKUPS[it.type].label);
    sfx.item(it.type === 'mega' || it.type[0] === 'w');
  },
  moved(p, ev) {
    if (p === game.me) view.moved(ev);
    if (quiet()) return;
    const where = at(p);
    if (ev.jump) sfx.jump(where);
    if (ev.land > 6) sfx.land(ev.land, where);
    if (ev.slide) sfx.slide(where);
    if (ev.dash) sfx.dash(where);
    if (ev.pad) sfx.pad(where);
  },
  select() { if (!quiet()) sfx.swap(); },
  dry() { sfx.dry(); },
  join(p) { if (!quiet() && !p.bot && p !== game?.me && game?.me) hud.toast(`${p.name} entra en la partida`); },
  end() { if (!quiet()) sfx.end(); },
  start(g) { if (!quiet()) hud.shout(g.map.name, null, 2); },
};

// ---------- Partidas ----------
function setGame(g, l) {
  game = g; link = l;
  if (link) { link.game = game; game.link = link; }
}
function dispose() {
  link?.close();
  link = null; game = null;
  hud.reset();
}

function attract() {
  dispose();
  mode = 'menu'; paused = false;
  hud.show(false);
  const g = new Game({ host: true, map: ['patio', 'terrazas'][(Math.random() * 2) | 0], bots: 7, difficulty: 'normal', fragLimit: 1e9, timeLimit: 300, endless: true }, fx);
  setGame(g, null);
  g.balance();
}

function begin(text) {
  mode = 'play'; paused = false;
  hud.reset(); hud.show(true);
  $('menu').hidden = true;
  keys.clear(); mouseL = mouseR = false;
  hud.shout(game.map.name, text, 2.4);
  view.eye = 1.6; view.shown = -1;
}

const goal = () => (game.ladder ? 'Dos bajas con cada arma. Completa las seis para ganar' : `Gana quien llegue a ${game.opts.fragLimit} bajas`);

function startBots() {
  dispose();
  setGame(new Game({ host: true, mode: conf.mode, map: conf.map, bots: conf.bots, difficulty: conf.difficulty, fragLimit: conf.frags, timeLimit: 420, rotate: true }, fx), null);
  game.join({ name: myName(), color: conf.color, local: true });
  game.balance();
  begin(goal());
  grab();
}

function hostGame(l, opts, carry) {
  dispose();
  // Otra persona reabrió la sala mientras esta pestaña estaba congelada: se vuelve a entrar como invitado
  l.onUsurped = () => { if (link === l) relay(l); };
  awake();
  const g = new Game({ host: true, rotate: true, fillBots: true, timeLimit: 420, ...opts }, fx);
  if (carry) { g.kept = carry.kept; g.timeLeft = Math.max(20, carry.timeLeft); }
  setGame(g, l);
  g.join({ name: myName(), color: conf.color, local: true });
  g.balance();
}

function clientGame(l) {
  dispose();
  const w = l.welcome;
  const g = new Game({ host: false, map: w.map, ...w.opts }, fx);
  setGame(g, l);
  g.timeLeft = w.tl; g.nextMap = w.next;
  if (w.over > 0) g.over = w.over;
  w.items.forEach((up, i) => { if (g.items[i]) g.items[i].at = up; });
  for (const q of w.players) {
    const p = g.add(q);
    if (q.id === w.id) g.me = p;
    p.seq = q.seq - 1;
    if (q.alive) { g.on({ e: 'spawn', id: q.id, p: q.p, yaw: q.yaw, seq: q.seq }); p.hp = q.hp; p.ar = q.ar; if (p !== g.me) { p.w = q.w; p.shield = 0; } }
  }
  l.attach(g);
  l.onLost = () => relay(l);
  awake();
}

const publicOpts = () => ({ map: MAP_IDS[(Math.random() * 3) | 0], bots: 4, difficulty: 'normal', fragLimit: 25 });

// Si el anfitrión se va, el siguiente jugador reabre la sala con el mismo código y el marcador
async function relay(old) {
  const g = game, code = old.code, my = ++attempt;
  const humans = [...g.players.values()].filter((p) => !p.bot).map((p) => p.id).sort((a, b) => a - b);
  const turn = Math.max(0, humans.filter((id) => id !== humans[0]).indexOf(g.me.id));
  const kept = {};
  for (const p of g.players.values()) if (!p.bot) kept[p.name] = { kills: p.kills, deaths: p.deaths };
  const carry = { kept, timeLeft: g.timeLeft };
  const opts = { ...g.opts, map: g.mapId };
  delete opts.host;
  const wasPaused = paused;
  old.close();
  hud.shout('El anfitrión se ha ido', 'Reabriendo la sala', 30);
  try {
    await new Promise((r) => setTimeout(r, 500 + turn * 1500));
    if (my !== attempt) return;
    const l = await joinOrHost(code, { name: g.me.name, color: g.me.color }, 8, true);
    if (my !== attempt) { l.close(); return; }
    if (l instanceof HostLink) hostGame(l, opts, carry); else clientGame(l);
    begin('Seguimos');
    if (wasPaused) pause();
  } catch {
    if (my === attempt) problem('timeout');
  }
}

const ERRORS = {
  empty: ['Esa sala no existe', 'Comprueba el código o pide a quien la creó que siga con la partida abierta.'],
  full: ['La sala está llena', 'Caben 10 personas. Prueba con una partida rápida o crea otra sala.'],
  version: ['Versiones distintas', 'Tú y el anfitrión tenéis versiones diferentes del juego. Recargad la página los dos.'],
  signal: ['No hay conexión con el servicio de salas', 'Revisa tu conexión a internet y vuelve a intentarlo. Contra bots puedes jugar sin conexión.'],
  timeout: ['No se ha podido conectar', 'No funciona ni la conexión directa ni el repetidor. Comprobad los dos que tenéis internet y que la sala sigue abierta en pantalla, y volved a intentarlo.'],
  browser: ['Este navegador no permite jugar en línea', 'Usa una versión reciente de Chrome, Edge, Firefox o Safari.'],
};
function problem(code) {
  document.exitPointerLock?.();
  if (mode === 'play') attract();
  const [t, x] = ERRORS[code] || ERRORS.timeout;
  $('errtitle').textContent = t; $('errtext').textContent = x;
  go('error');
}

const STATUS = {
  relay: 'La conexión directa tarda. Probando por un repetidor.',
  waiting: 'La sala aún no responde. Quien la creó tiene que tener el juego abierto en pantalla. Seguimos intentándolo; comprueba también que el código sea correcto.',
};
// En línea, que no se apague la pantalla
async function awake() { try { await navigator.wakeLock?.request('screen'); } catch { /* no disponible */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && link) awake(); });
async function online(title, text, fn) {
  const my = ++attempt;
  $('waittitle').textContent = title; $('waittext').textContent = text;
  go('wait');
  try {
    const l = await fn((t) => { if (my === attempt) $('waittext').textContent = t; });
    if (my !== attempt) { l.close(); return null; }
    return l;
  } catch (e) {
    if (my === attempt) problem(e.code);
    return null;
  }
}
const hello = () => ({ name: myName(), color: conf.color });

$('quick').onclick = async () => {
  unlock();
  const l = await online('Buscando partida', 'Si no hay nadie jugando, se abre una sala con bots y otros podrán unirse.', () => quickMatch(hello()));
  if (!l) return;
  if (l instanceof HostLink) hostGame(l, publicOpts()); else clientGame(l);
  begin(l instanceof HostLink ? 'Sala abierta: otros jugadores pueden entrar' : 'Partida en curso');
  grab();
};
$('starthost').onclick = async () => {
  unlock();
  const l = await online('Creando sala', 'Un momento.', () => HostLink.open(newCode()));
  if (!l) return;
  hostGame(l, { mode: conf.mode, map: conf.map, bots: conf.fill, difficulty: conf.difficulty, fragLimit: 25 });
  begin('Sala ' + l.code);
  pause();
};
$('startjoin').onclick = async () => {
  unlock();
  const code = cleanCode($('code').value);
  if (!code) { $('code').focus(); return; }
  const l = await online('Entrando en la sala ' + code, 'Un momento.', (say) => ClientLink.open(code, hello(), { patience: 45000, status: (s) => say(STATUS[s]) }));
  if (!l) return;
  clientGame(l);
  begin(game.ladder ? 'Juego de armas en curso' : 'Partida en curso');
  grab();
};
$('code').onkeydown = (e) => { if (e.key === 'Enter') $('startjoin').click(); };
$('cancel').onclick = () => { attempt++; go('home'); };
$('startbots').onclick = () => { unlock(); startBots(); };

function pause() {
  if (mode !== 'play') return;
  paused = true;
  keys.clear(); mouseL = mouseR = showBoard = false;
  document.exitPointerLock?.();
  $('pausetitle').textContent = link ? (isPublic(link.code) ? 'Partida pública' : 'Sala abierta') : 'Pausa';
  $('invite').hidden = !link;
  if (link) $('roomcode').textContent = link.code;
  $('copy').textContent = location.protocol.startsWith('http') ? 'Copiar enlace' : 'Copiar código';
  hud.show(false);
  go('pause');
}
$('resume').onclick = () => { unlock(); paused = false; hud.show(true); $('menu').hidden = true; grab(); };
$('exit').onclick = () => { attempt++; attract(); go('home'); };
$('copy').onclick = async () => {
  if (!location.protocol.startsWith('http')) { // abierto como archivo suelto: no hay enlace que compartir
    try { await navigator.clipboard.writeText(link.code); $('copy').textContent = 'Código copiado'; } catch { /* el código ya se ve arriba */ }
    return;
  }
  const u = new URL(location.href);
  u.search = ''; u.hash = '';
  if (new URLSearchParams(location.search).get('signal')) u.searchParams.set('signal', new URLSearchParams(location.search).get('signal'));
  u.searchParams.set('sala', link.code);
  try { await navigator.clipboard.writeText(u.href); $('copy').textContent = 'Enlace copiado'; } catch { $('copy').textContent = u.href; }
};

// ---------- Menú ----------
function go(name) {
  if (['keys', 'settings'].includes(name)) back = screen;
  screen = name;
  $('menu').hidden = false;
  $$('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== name; });
  $$('.panel')[0].scrollTop = 0;
  const first = $$(`[data-screen="${name}"] .main, [data-screen="${name}"] .list button, [data-screen="${name}"] button`)[0];
  first?.focus({ focusVisible: false, preventScroll: true });
  if (name === 'join') $('code').focus();
}
$$('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
$$('[data-back]').forEach((b) => { b.onclick = () => go(back); });
addEventListener('keydown', (e) => { if (e.code === 'Escape' && !$('menu').hidden) { if (['keys', 'settings'].includes(screen)) go(back); else if (['bots', 'host', 'join', 'error'].includes(screen)) go('home'); } });

const CHOICES = {
  mode: Object.entries(MODES).map(([k, m]) => [k, m.label, m.blurb]),
  map: MAP_INFO.map((m) => [m.id, m.name, m.blurb]),
  difficulty: Object.entries(DIFFICULTY).map(([k, d]) => [k, d.label]),
  frags: [10, 20, 30, 50].map((n) => [n, n + ' bajas']),
  quality: [[0, 'Baja'], [1, 'Media'], [2, 'Alta']],
};
$$('.choices').forEach((box, k) => {
  const key = box.dataset.name;
  for (const [v, title, blurb] of CHOICES[key]) {
    const l = document.createElement('label'), i = document.createElement('input'), b = document.createElement(blurb ? 'b' : 'span');
    Object.assign(i, { type: 'radio', name: key + k, checked: conf[key] === v });
    b.textContent = title;
    l.append(i, b);
    if (blurb) { const s = document.createElement('small'); s.textContent = blurb; l.append(s); }
    i.onchange = () => { conf[key] = v; save(); sync(); if (key === 'quality') view.setQuality(v); };
    i.sync = () => { i.checked = conf[key] === v; };
    box.append(l);
  }
});
const sync = () => { $$('.choices input').forEach((i) => i.sync()); $('fragset').hidden = conf.mode === 'armas'; };
sync();
const SHOW = { sens: (v) => v.toFixed(2).replace('.', ','), fov: (v) => v + '°', vol: (v) => Math.round(v * 100) + ' %' };
$$('input[type=range]').forEach((i) => {
  const key = i.name, out = i.parentElement.querySelector('output');
  const put = () => { out.textContent = (SHOW[key] || String)(conf[key]); };
  i.value = conf[key];
  i.oninput = () => { conf[key] = +i.value; put(); save(); if (key === 'vol') setVolume(conf.vol); };
  put();
});
$$('input[type=checkbox]').forEach((i) => { i.checked = conf[i.name]; i.onchange = () => { conf[i.name] = i.checked; save(); }; });
$('name').value = conf.name;
$('name').placeholder = 'Jugador';
$('name').oninput = () => { conf.name = $('name').value; save(); };
$('touch').hidden = !matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---------- Bucle ----------
let last = performance.now();
function simulate(dt) {
  if (!game) return;
  readInput();
  // En solitario la pausa detiene la partida; en línea sigue
  if (!(paused && !link)) game.step(dt, input);
}

function aimedName() {
  const me = game.me;
  if (!me?.alive) return '';
  const b = me.body, cp = Math.cos(input.pitch), dx = -Math.sin(input.yaw) * cp, dy = Math.sin(input.pitch), dz = -Math.cos(input.yaw) * cp;
  let t = 70, name = '';
  for (const p of game.players.values()) {
    if (p === me || !p.alive) continue;
    const h = rayPlayer(p.body, b.x, eyeOf(me), b.z, dx, dy, dz, t);
    if (h) { t = h.t; name = p.name; }
  }
  if (name && game.world.ray(b.x, eyeOf(me), b.z, dx, dy, dz, t)) return '';
  return name;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  frameMs = dt * 1000;
  if (dt <= 0 || !game) return;
  simulate(dt);
  draw(dt);
}

function draw(dt) {
  const me = game.me;
  let hide = 0;
  if (mode === 'menu') {
    const T = game.time * 0.07 + 0.6, m = game.map;
    view.orbit(T, m.size * (m.sea !== undefined ? 1.25 : 0.93), m.sea !== undefined ? 17 : 15, 1);
    // deja libre el lado del menú
    const w = innerWidth, h = innerHeight, pw = Math.min(560, w);
    if (w > 900) view.cam.setViewOffset(w, h, -pw / 2, 0, w, h); else view.cam.clearViewOffset();
  } else {
    if (view.cam.view?.enabled) view.cam.clearViewOffset();
    if (me && (me.alive || !camDead)) {
      view.firstPerson(me, input, conf, dt);
      hide = me.id;
      listen({ x: me.body.x, y: me.body.y + 1.5, z: me.body.z }, input.yaw);
    } else if (me) view.deathCam(me.body, deadBy, input, dt, game.world);
  }
  input.dx = input.dy = 0;
  view.adapt(dt); // antes de dibujar: cambiar de tamaño borra el lienzo
  view.render(game, paused && !link ? 0 : dt, hide);
  if (mode === 'play') hud.update(game, dt, { yaw: input.yaw, name: aimedName() }, input.zoom, showBoard);
}

// Con la pestaña oculta el navegador detiene el dibujo; un hilo aparte mantiene viva la partida en línea
try {
  const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
  ticker.onmessage = () => {
    if (!document.hidden || !link || !game) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.25);
    if (dt < 0.02) return;
    last = now;
    simulate(dt);
  };
} catch { /* sin hilos: la partida se detiene mientras la pestaña está oculta */ }

// Si la tarjeta gráfica se reinicia, avisa en vez de dejar la pantalla vacía
$('game').addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (mode === 'play') hud.shout('Recuperando los gráficos', 'Si no vuelve en unos segundos, recarga la página', 60); });
$('game').addEventListener('webglcontextrestored', () => { hud.shoutT = 0; view.r.shadowMap.needsUpdate = true; });

setVolume(conf.vol);
if (conf.quality !== 1) view.setQuality(conf.quality);
attract();
const room = cleanCode(new URLSearchParams(location.search).get('sala'));
if (room) { $('code').value = room; go('join'); } else go('home');
requestAnimationFrame(frame);

// Solo en local, para las pruebas automáticas
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.rafaga = { get game() { return game; }, get link() { return link; }, get mode() { return mode; }, view, input, keys, conf, simulate, draw, set mouse(v) { mouseL = v; if (v) input.firePress = true; }, set zoom(v) { mouseR = v; }, stop: () => { game.halt = true; } };
