// Multijugador entre navegadores (WebRTC con PeerJS). No hay servidor de juego:
// quien crea la sala hace de anfitrión y PeerJS solo presenta a los jugadores.
import { VERSION, MAX_PLAYERS, COLORS } from './config.js';
import { iceServers, RelayHost, relayDial, BROKERS } from './relay.js';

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
  return { config: { iceServers: iceServers() } };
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

const AWAY = 25000; // cuánto se espera a quien sale un momento a otra aplicación
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
  if (conn.relay) { // por el repetidor, menos envíos: son servidores compartidos
    let last = 0;
    return (msg) => { const now = performance.now(); if (now - last > 75) { last = now; conn.send(typeof msg === 'string' ? JSON.parse(msg) : msg); } };
  }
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
    // Si se cae el servicio de presentación, la partida sigue; se reintenta para admitir a más gente
    l.peer.on('disconnected', () => { if (!l.closed) setTimeout(() => l.reconnect(), 3000); });
    // Mientras esta pestaña estaba congelada, otra persona ha reabierto la sala
    l.peer.on('error', (e) => { if (e.type === 'unavailable-id' && !l.closed) l.onUsurped?.(); });
    l.relay = new RelayHost(PREFIX, code, (c) => l.accept(c));
    l.sessions = new Map();
    l.wake = () => {
      if (document.hidden) { l.hiddenAt = performance.now(); return; }
      if (performance.now() - (l.hiddenAt ?? performance.now()) < 4000) return;
      if (!l.peer.disconnected && !l.peer.destroyed) l.peer.disconnect();
      l.reconnect();
      l.relay.revive();
    };
    document.addEventListener('visibilitychange', l.wake);
    l.beat = setInterval(() => l.heartbeat(), 2000);
    return l;
  }

  reconnect() { if (!this.closed && !this.peer.destroyed && this.peer.disconnected) this.peer.reconnect(); }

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
      // La misma persona puede llegar a la vez por dos caminos: vale el primero
      if (m.sid && this.sessions.has(m.sid)) { conn.send({ e: 'no', why: 'dup' }); return; }
      if (m.v !== VERSION) return refuse('version');
      const humans = [...this.game.players.values()].filter((p) => !p.bot).length;
      if (humans >= MAX_PLAYERS) return refuse('full');
      const g = this.game;
      let name = String(m.name || '').trim().slice(0, 16) || 'Jugador';
      const used = new Set([...g.players.values()].map((p) => p.name));
      for (let i = 2, base = name; used.has(name); i++) name = base + ' ' + i;
      const p = g.join({ name, color: COLORS.includes(m.color) ? m.color : null });
      id = p.id;
      p.slow = !!conn.relay;
      if (m.sid) this.sessions.set(m.sid, id);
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
    // Si quien estaba parada era esta página, los demás no tienen la culpa
    if (now - (this.beatAt ?? now) > 4500) for (const c of this.clients.values()) c.seen = now;
    this.beatAt = now;
    for (const [id, c] of this.clients) {
      if (now - c.seen > AWAY) { this.clients.delete(id); this.game?.leave(id); c.conn.close(); } else if (c.conn.open) c.conn.send({ e: 'ping', t: now });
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
    document.removeEventListener('visibilitychange', this.wake);
    this.relay.close();
    this.peer.destroy();
  }
}

export class ClientLink {
  // Prueba la conexión directa y, si tarda, a la vez el repetidor. Insiste hasta `patience` ms:
  // quien creó la sala puede estar un momento en otra aplicación mandando el código.
  static async open(code, hello, { patience = 0, status } = {}) {
    const end = performance.now() + patience;
    for (let round = 0; ; round++) {
      const l = new ClientLink();
      l.code = code;
      try { await l.race({ ...hello, sid: Math.random().toString(36).slice(2) + Date.now() }, status); return l; } catch (e) {
        l.close();
        if (!['empty', 'timeout'].includes(e.code) || performance.now() > end) throw e;
        status?.('waiting');
        await wait(1500);
      }
    }
  }
  race(hello, status) {
    return new Promise((ok, no) => {
      let done = false, running = 0, why = 'timeout', relayed = false;
      const attempt = async (make) => {
        running++;
        try {
          const conn = await make();
          if (done) { conn.close(); return; }
          const w = await this.greet(conn, hello, () => done);
          if (done) { conn.close(); return; }
          done = true; clearTimeout(timer);
          this.take(conn, w);
          ok();
        } catch (e) {
          if (done) return;
          if (['full', 'version', 'browser'].includes(e.code)) { done = true; clearTimeout(timer); no(e); return; }
          if (e.code === 'empty') why = 'empty';
          if (e.code === 'signal' && why !== 'empty') why = 'signal';
        } finally { if (!--running && !done) { if (relayed) { done = true; no(fail(why)); } else relay(); } }
      };
      const relay = () => {
        if (relayed || done) return;
        relayed = true; clearTimeout(timer);
        status?.('relay');
        for (const u of BROKERS) attempt(() => relayDial(PREFIX, this.code, u));
        if (!BROKERS.length) no(fail(why));
      };
      const timer = setTimeout(relay, 3500);
      attempt(async () => {
        this.peer = await openPeer();
        return this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      });
    });
  }
  // Saluda y espera la bienvenida
  greet(conn, hello, over) {
    return new Promise((ok, no) => {
      const timer = setTimeout(() => stop('timeout'), conn.relay ? 5000 : 11000);
      const stop = (code) => { clearTimeout(timer); no(fail(code)); if (conn.open) conn.close(); };
      const say = () => { if (!over()) conn.send({ e: 'hello', v: VERSION, ...hello }); };
      if (conn.relay) say(); else {
        conn.on('open', say);
        this.peer.on('error', (e) => { if (e.type === 'peer-unavailable') stop('empty'); });
      }
      conn.on('data', (m) => {
        if (conn.taken) return this.receive(m);
        if (m?.e === 'no') stop(m.why);
        else if (m?.e === 'welcome') { clearTimeout(timer); conn.taken = true; ok(m); }
      });
      conn.on('close', () => { if (conn.taken) this.lost(); else stop('timeout'); });
      conn.on('error', () => { if (conn.taken) this.lost(); else stop('timeout'); });
    });
  }
  take(conn, welcome) {
    this.conn = conn; this.welcome = welcome; this.early = this.early || [];
    this.slow = !!conn.relay;
    if (conn.relay) this.peer?.destroy();
    this.fast = fastChannel(conn, (m) => this.receive(m));
    this.seen = performance.now();
    let last = this.seen;
    this.beat = setInterval(() => {
      const now = performance.now();
      if (now - last > 4500) this.seen = now; // era esta página la que estaba parada
      last = now;
      this.away = now - this.seen > 4000;
      if (now - this.seen > AWAY) this.lost();
    }, 1000);
  }
  lost() { if (!this.closed && !this.gone) { this.gone = true; this.onLost?.(); } }
  receive(m) {
    if (!m) return;
    this.seen = performance.now();
    if (m.e === 'ping') this.conn?.send({ e: 'pong', t: m.t });
    else if (this.game) this.game.fromHost(m);
    else if (m.e !== 'snap') (this.early ??= []).push(m);
  }
  attach(game) { this.game = game; for (const m of this.early.splice(0)) game.fromHost(m); }
  broadcast() {}
  send(m) { if (this.conn.open) this.conn.send(m); }
  close() { this.closed = true; clearInterval(this.beat); if (this.conn?.relay) this.conn.close(); this.peer?.destroy(); }
}

// Abre la sala si está libre y, si no, entra en ella. Se intenta abrir primero porque
// el servicio responde al instante si el código está ocupado, pero tarda en decir que no hay nadie.
export async function joinOrHost(code, hello, tries = 4, stubborn = false) {
  for (let i = 0; i < tries; i++) {
    try {
      return await HostLink.open(code);
    } catch (e) {
      if (e.code !== 'taken' && !(stubborn && e.code === 'signal')) throw e;
    }
    try {
      return await ClientLink.open(code, hello);
    } catch (e) {
      // 'empty': el anfitrión acaba de irse y el código aún no se ha liberado
      if (e.code !== 'empty' && !(stubborn && ['timeout', 'signal'].includes(e.code))) throw e;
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
