// Marcador durante la partida. Los nombres siempre entran como texto, nunca como HTML.
import { WEAPONS, MOVE, LADDER, PER_WEAPON, rungOf, wrapAngle } from './config.js';

const $ = (id) => document.getElementById(id);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const set = (node, v) => { if (node._v !== v) { node._v = v; node.textContent = v; } };
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
// Rachas con nombre de viento, de menos a más
const STREAKS = { 2: 'Brisa', 3: 'Ventolera', 5: 'Vendaval', 7: 'Temporal', 10: 'Huracán' };

export class Hud {
  constructor() {
    this.slots = WEAPONS.map((w, i) => {
      const li = el('li', String(i + 1));
      li.append((li.n = el('small')));
      $('slots').append(li);
      return li;
    });
    this.reset();
  }
  reset() {
    this.hit = 0; this.pain = 0; this.shoutT = 0; this.toastT = 0; this.arcs = [];
    $('feed').replaceChildren(); $('arcs').replaceChildren(); $('board').hidden = true; $('scope').hidden = true;
  }
  show(on) { $('hud').hidden = !on; }

  shout(big, small, time = 1.8) {
    $('shout').replaceChildren(big, ...(small ? [el('small', small)] : []));
    this.shoutT = time;
  }
  toast(t) { set($('toast'), t); this.toastT = 1.3; }
  hitmark(head) { this.hit = 1; $('hitmark').style.color = head ? 'var(--lime)' : 'var(--white)'; }

  hurt(dmg, from, me) {
    this.pain = Math.min(1, this.pain + dmg / 60 + 0.15);
    if (!from) return;
    const i = el('i');
    $('arcs').append(i);
    this.arcs.push({ i, t: 1, x: from.x, z: from.z });
    void me;
  }

  feed(killer, victim, w, head, me) {
    const li = el('li', undefined, killer === me || victim === me ? 'mine' : '');
    if (killer && killer !== victim) li.append(killer.name, el('em', WEAPONS[w]?.name.toLowerCase() + (head ? ', a la cabeza' : '')), victim.name);
    else li.append(victim.name, el('em', w < 0 ? 'se ha caído' : 'se ha volado'));
    $('feed').append(li);
    while ($('feed').children.length > 5) $('feed').firstChild.remove();
    setTimeout(() => li.remove(), 5500);
  }

  streak(n) { return STREAKS[n]; }

  update(game, dt, look, zoomed, board) {
    const p = game.me;
    if (!p) return;
    const b = p.body;
    set($('hp'), p.alive ? p.hp : 0);
    set($('ar'), p.ar > 0 ? '+' + p.ar : '');
    $('hpbar').style.transform = `scaleX(${Math.min(1, p.hp / 100)})`;
    $('arbar').style.transform = `scaleX(${p.ar / 100})`;
    $('life').classList.toggle('low', p.hp <= 30);
    set($('speed'), Math.round(Math.hypot(b.vx, b.vz) * 3.6));
    $('dash').style.transform = `scaleX(${Math.min(1, 1 - Math.max(0, b.dashCd) / MOVE.dashCooldown)})`;
    const am = p.ammo[p.w];
    set($('ammo'), am === Infinity ? '∞' : am);
    set($('gunname'), WEAPONS[p.w].name);
    const rung = rungOf(p.kills);
    this.slots.forEach((li, i) => {
      if (game.ladder) { // los huecos pasan a ser los peldaños de la escalera
        const c = i === rung ? 'on' : i > rung ? 'no' : '';
        if (li.className !== c) li.className = c;
        set(li.n, i < rung ? '✓' : i === rung ? `${Math.min(PER_WEAPON, p.kills - rung * PER_WEAPON)}/${PER_WEAPON}` : '\u00a0');
        return;
      }
      const c = (i === p.w ? 'on' : '') + (p.own.has(i) ? '' : ' no');
      if (li.className !== c) li.className = c;
      set(li.n, p.ammo[i] === Infinity ? '∞' : String(p.ammo[i]));
    });
    set($('time'), mmss(game.timeLeft));
    const rank = game.ranking(), mine = rank.indexOf(p) + 1;
    if (game.ladder) set($('lead'), rank[0] === p ? `Vas en cabeza, arma ${rung + 1} de ${LADDER.length}` : `Vas ${mine}.º, arma ${rung + 1} de ${LADDER.length}. ${rank[0].name} va por la ${rungOf(rank[0].kills) + 1}`);
    else set($('lead'), rank[0] === p ? `Vas en cabeza con ${p.kills} de ${game.opts.fragLimit}` : `Vas ${mine}.º con ${p.kills}. ${rank[0].name} lleva ${rank[0].kills} de ${game.opts.fragLimit}`);

    $('cross').style.setProperty('--g', 4 + (WEAPONS[p.w].spread + p.bloom) * 380 + 'px');
    $('cross').hidden = !p.alive || zoomed || !!game.over;
    $('scope').hidden = !(p.alive && zoomed);
    this.hit = Math.max(0, this.hit - dt * 5);
    $('hitmark').style.opacity = this.hit;
    this.pain = Math.max(0, this.pain - dt * 1.7);
    $('vignette').style.opacity = this.pain;
    this.shoutT -= dt; this.toastT -= dt;
    $('shout').style.opacity = Math.min(1, Math.max(0, this.shoutT * 4));
    $('toast').style.opacity = Math.min(1, Math.max(0, this.toastT * 4));
    this.arcs = this.arcs.filter((a) => {
      a.t -= dt * 1.1;
      if (a.t <= 0) { a.i.remove(); return false; }
      const ang = -wrapAngle(Math.atan2(b.x - a.x, b.z - a.z) - look.yaw);
      a.i.style.opacity = a.t;
      a.i.style.transform = `rotate(${ang}rad) translateY(-110px)`;
      return true;
    });
    set($('aimname'), look.name || '');

    const open = board || !!game.over;
    if (open && (this.boardT = (this.boardT ?? 0) - dt) <= 0) { this.boardT = 0.25; this.drawBoard(game, rank); }
    if (!open) this.boardT = 0;
    if ($('board').hidden === open) $('board').hidden = !open;
  }

  drawBoard(game, rank) {
    const t = el('table'), head = el('tr');
    const online = !!game.link;
    ['Jugador', ...(game.ladder ? ['Arma'] : []), 'Bajas', 'Muertes', ...(online ? ['Ping'] : [])].forEach((h) => head.append(el('th', h)));
    t.append(head);
    for (const p of rank) {
      const tr = el('tr', undefined, p === game.me ? 'me' : ''), td = el('td'), dot = el('i');
      dot.style.background = hex(p.color);
      td.append(dot, p.name);
      if (p.bot) td.append(el('small', 'bot'));
      tr.append(td, ...(game.ladder ? [el('td', WEAPONS[LADDER[rungOf(p.kills)]].name)] : []), el('td', p.kills), el('td', p.deaths));
      if (online) tr.append(el('td', p.ping ? p.ping + ' ms' : ''));
      t.append(tr);
    }
    const title = game.over ? (rank[0] === game.me ? 'Has ganado' : `Gana ${rank[0].name}`) : game.map.name;
    const sub = game.over ? `La siguiente partida empieza en ${Math.max(0, Math.ceil(game.over - game.time))} s` : game.ladder ? 'Juego de armas: dos bajas con cada una y gana quien complete las seis' : `Gana quien llegue a ${game.opts.fragLimit} bajas`;
    $('board').replaceChildren(el('h2', title), el('p', sub), t);
  }
}
