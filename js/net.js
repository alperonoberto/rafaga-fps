// Multijugador entre navegadores (WebRTC con PeerJS). No hay servidor de juego:
// quien crea la sala hace de anfitrión y PeerJS solo presenta a los jugadores.
import { VERSION, MAX_PLAYERS, COLORS } from './config.js';

const PREFIX = 'rafaga-fps-v' + VERSION + '-';
const PUBLIC_ROOMS = 8;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ABC[b % ABC.length]).join('');
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const isPublic = (code) => /^PUB\d$/.test(code);

// Para pruebas en local: ?signal=9000 usa un servidor PeerJS propio en ese puerto
function peerOptions() {
  const port = new URLSearchParams(location.search).get('signal');
  if (port && ['localhost', '127.0.0.1'].includes(location.hostname)) return { host: location.hostname, port: +port, path: '/', secure: false, config: { iceServers: [] } };
  return {};
}

let lib;
function loadLib() {
  lib ??= window.Peer ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = ok;
    s.onerror = () => { lib = null; no(new Error('lib')); };
    document.head.append(s);
  });
  return lib;
}

const fail = (code) => Object.assign(new Error(code), { code });

async function openPeer(id) {
  await loadLib();
  return new Promise((ok, no) => {
    const peer = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
    const timer = setTimeout(() => { peer.destroy(); no(fail('signal')); }, 12000);
    peer.once('open', () => { clearTimeout(timer); ok(peer); });
    peer.once('error', (e) => { clearTimeout(timer); peer.destroy(); no(fail(e.type === 'unavailable-id' ? 'taken' : e.type === 'browser-incompatible' ? 'browser' : 'signal')); });
  });
}

// Canal rápido sin reenvíos para posiciones; si no abre, se usa el canal normal
function fastChannel(conn, onMsg) {
  let ch = null;
  try {
    ch = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 100, ordered: false, maxRetransmits: 0 });
    ch.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  } catch { /* se queda el canal normal */ }
  return (msg) => {
    if (ch && ch.readyState === 'open') { if (ch.bufferedAmount < 60000) ch.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); }
    else if (conn.open) conn.send(typeof msg === 'string' ? JSON.parse(msg) : msg);
  };
}

export class HostLink {
  static async open(code) {
    const l = new HostLink();
    l.code = code;
    l.peer = await openPeer(PREFIX + code);
    l.clients = new Map();
    l.peer.on('connection', (c) => l.accept(c));
    // Si se cae el servidor de presentación, la partida sigue; se reintenta para admitir a más gente
    l.peer.on('disconnected', () => { if (!l.closed) setTimeout(() => { if (!l.closed && !l.peer.destroyed) l.peer.reconnect(); }, 3000); });
    l.peer.on('error', () => {});
    l.beat = setInterval(() => l.heartbeat(), 2000);
    return l;
  }

  accept(conn) {
    let id = 0;
    const bye = () => {
      if (!id) return;
      this.clients.delete(id);
      const gone = id;
      id = 0;
      this.game?.leave(gone);
    };
    const refuse = (why) => { conn.send({ e: 'no', why }); setTimeout(() => conn.close(), 800); };
    const receive = (m) => {
      const c = this.clients.get(id);
      if (!m || !c) return;
      c.seen = performance.now();
      if (m.e === 'pong') c.ping = Math.round(performance.now() - m.t);
      else this.game?.fromClient(id, m);
    };
    conn.on('data', (m) => {
      if (id) return receive(m);
      if (!m || m.e !== 'hello' || !this.game) return;
      if (m.v !== VERSION) return refuse('version');
      const humans = [...this.game.players.values()].filter((p) => !p.bot).length;
      if (humans >= MAX_PLAYERS) return refuse('full');
      const g = this.game;
      let name = String(m.name || '').trim().slice(0, 16) || 'Jugador';
      const used = new Set([...g.players.values()].map((p) => p.name));
      for (let i = 2, base = name; used.has(name); i++) name = base + ' ' + i;
      const p = g.join({ name, color: COLORS.includes(m.color) ? m.color : null });
      id = p.id;
      this.clients.set(id, { conn, seen: performance.now(), ping: 0, fast: fastChannel(conn, receive) });
      conn.send({
        e: 'welcome', id, map: g.mapId, tl: g.timeLeft, over: g.over ? g.over - g.time : 0, next: g.nextMap,
        opts: { mode: g.opts.mode, bots: g.opts.bots, difficulty: g.opts.difficulty, fillBots: g.opts.fillBots, fragLimit: g.opts.fragLimit, timeLimit: g.opts.timeLimit, rotate: g.opts.rotate },
        items: g.items.map((it) => (it.at ? 1 : 0)),
        players: [...g.players.values()].map((q) => ({ ...q.info(), hp: q.hp, ar: q.ar, alive: q.alive, seq: q.seq, yaw: q.yaw, w: q.w, p: [q.body.x, q.body.y, q.body.z] })),
      });
      g.balance();
    });
    conn.on('close', bye);
    conn.on('error', bye);
  }

  heartbeat() {
    const now = performance.now();
    for (const [id, c] of this.clients) {
      if (now - c.seen > 12000) { this.clients.delete(id); this.game?.leave(id); c.conn.close(); } else if (c.conn.open) c.conn.send({ e: 'ping', t: now });
    }
  }

  broadcast(msg, except) {
    for (const [id, c] of this.clients) if (id !== except && c.conn.open) c.conn.send(msg);
  }

  fast(msg) {
    if (!this.clients.size) return;
    const s = JSON.stringify(msg);
    for (const c of this.clients.values()) c.fast(s);
  }

  pings() {
    return [...this.clients].map(([id, c]) => [id, c.ping]);
  }

  close() {
    this.closed = true;
    this.game = null; // sin esto se anunciaría la marcha de cada invitado a los que quedan
    clearInterval(this.beat);
    this.peer.destroy();
  }
}

export class ClientLink {
  // Devuelve el enlace con `welcome` ya recibido
  static async open(code, hello) {
    const l = new ClientLink();
    l.code = code;
    l.peer = await openPeer();
    try {
      await l.dial(hello);
    } catch (e) {
      l.close();
      throw e;
    }
    return l;
  }

  dial(hello) {
    return new Promise((ok, no) => {
      const conn = (this.conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' }));
      let ready = false;
      const timer = setTimeout(() => no(fail('timeout')), 12000);
      const lost = () => {
        clearTimeout(timer);
        if (!ready) return no(fail('timeout'));
        if (!this.closed && !this.gone) { this.gone = true; this.onLost?.(); }
      };
      this.peer.on('error', (e) => { if (!ready) { clearTimeout(timer); no(fail(e.type === 'peer-unavailable' ? 'empty' : 'timeout')); } });
      const receive = (m) => {
        this.seen = performance.now();
        if (m.e === 'ping') conn.send({ e: 'pong', t: m.t });
        else if (this.game) this.game.fromHost(m);
        else if (ready && m.e !== 'snap') this.early.push(m);
      };
      conn.on('open', () => {
        this.fast = fastChannel(conn, receive);
        conn.send({ e: 'hello', v: VERSION, ...hello });
      });
      conn.on('data', (m) => {
        if (!m) return;
        if (ready) return receive(m);
        if (m.e === 'no') { clearTimeout(timer); no(fail(m.why)); }
        if (m.e === 'welcome') {
          clearTimeout(timer);
          ready = true;
          this.welcome = m;
          this.early = [];
          this.seen = performance.now();
          this.beat = setInterval(() => { if (performance.now() - this.seen > 7000) lost(); }, 1000);
          ok();
        }
      });
      conn.on('close', lost);
      conn.on('error', lost);
    });
  }

  attach(game) {
    this.game = game;
    for (const m of this.early.splice(0)) game.fromHost(m);
  }

  send(msg) { if (this.conn.open) this.conn.send(msg); }
  broadcast() {}

  close() {
    this.closed = true;
    clearInterval(this.beat);
    this.peer.destroy();
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Abre la sala si está libre y, si no, entra en ella. Se intenta abrir primero porque
// el servicio responde al instante si el código está ocupado, pero tarda en decir que no hay nadie.
export async function joinOrHost(code, hello, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      return await HostLink.open(code);
    } catch (e) {
      if (e.code !== 'taken') throw e;
    }
    try {
      return await ClientLink.open(code, hello);
    } catch (e) {
      // 'empty': el anfitrión acaba de irse y el código aún no se ha liberado
      if (e.code !== 'empty') throw e;
    }
    await wait(300 + Math.random() * 600);
  }
  throw fail('timeout');
}

// Partida rápida: prueba las salas públicas por orden hasta encontrar sitio
export async function quickMatch(hello, onTry) {
  let last;
  for (let i = 1; i <= PUBLIC_ROOMS; i++) {
    onTry?.(i);
    try {
      return await joinOrHost('PUB' + i, hello, 1);
    } catch (e) {
      last = e;
      if (!['full', 'timeout', 'version'].includes(e.code)) throw e;
    }
  }
  throw last;
}
