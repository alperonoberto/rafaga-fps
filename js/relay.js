// Cómo llegar al otro jugador cuando los dos móviles no pueden verse directamente (pasa casi siempre con datos móviles).
// Los mensajes van cifrados por un servidor MQTT público, sobre WebSocket. Comprobados en diciembre de 2026.
// Los repetidores TURN gratuitos que trae PeerJS y el de Open Relay ya no responden.
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const local = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

// Si algún día quieres más rapidez, crea una cuenta en un servicio TURN y añádelo aquí: {urls, username, credential}
export const OWN_TURN = [];
export const iceServers = () => [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, ...OWN_TURN];

export const BROKERS = local && params.get('mqtt') ? [`ws://${location.hostname}:${+params.get('mqtt')}`] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

// ---------- MQTT 3.1.1 mínimo (solo QoS 0) ----------
export class Broker {
  static open(url, timeout = 6000) {
    return new Promise((ok, no) => {
      const b = new Broker();
      b.subs = new Map(); b.buf = new Uint8Array(0); b.pid = 1; b.acks = new Map(); b.url = url;
      const ws = (b.ws = new WebSocket(url, 'mqtt'));
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => { ws.close(); no(new Error('timeout')); }, timeout);
      b.ready = () => { clearTimeout(timer); b.beat = setInterval(() => b.raw(0xc0, []), 20000); ok(b); };
      ws.onopen = () => b.raw(0x10, [...str('MQTT'), 4, 2, 0, 45, ...str('w' + hex(crypto.getRandomValues(new Uint8Array(9))))]);
      ws.onmessage = (e) => b.feed(new Uint8Array(e.data));
      // Un socket muerto puede tardar un minuto en avisar; `drop` lo da por cerrado ya
      b.drop = () => { clearTimeout(timer); clearInterval(b.beat); no(new Error('closed')); const f = b.onclose; b.onclose = null; f?.(); };
      ws.onclose = b.drop;
      ws.onerror = () => {};
    });
  }
  get alive() { return this.ws.readyState === 1; }
  raw(type, body) {
    if (!this.alive) return;
    const len = [];
    let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = type; out.set(len, 1); out.set(body, 1 + len.length);
    this.ws.send(out);
  }
  // Tras una pausa del móvil, un WebSocket puede parecer abierto sin estarlo: se comprueba
  check() {
    this.pong = false;
    this.raw(0xc0, []);
    setTimeout(() => { if (!this.pong) { this.ws.close(); this.drop?.(); } }, 2500);
  }
  subscribe(topic, fn) {
    this.subs.set(topic, fn);
    const id = this.pid++;
    this.raw(0x82, [id >> 8, id & 255, ...str(topic), 0]);
    return new Promise((ok) => { this.acks.set(id, ok); setTimeout(ok, 3000); });
  }
  publish(topic, bytes) {
    const t = str(topic), body = new Uint8Array(t.length + bytes.length);
    body.set(t); body.set(bytes, t.length);
    this.raw(0x30, body);
  }
  feed(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf); b.set(chunk, this.buf.length);
    let p = 0;
    for (;;) {
      let i = p + 1, n = 0, m = 1, d;
      do { if (i >= b.length) { this.buf = b.slice(p); return; } d = b[i++]; n += (d & 127) * m; m *= 128; } while (d & 128);
      if (i + n > b.length) { this.buf = b.slice(p); return; }
      const type = b[p] >> 4, body = b.subarray(i, i + n);
      p = i + n;
      if (type === 13) this.pong = true; else if (type === 2) { if (body[1] === 0) this.ready(); else this.ws.close(); } else if (type === 9) { this.acks.get((body[0] << 8) | body[1])?.(); } else if (type === 3) {
        const l = (body[0] << 8) | body[1];
        this.subs.get(dec.decode(body.subarray(2, 2 + l)))?.(body.slice(2 + l));
      }
    }
  }
  close() { this.onclose = null; clearInterval(this.beat); this.ws.close(); }
}
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

// ---------- Canal cifrado de una sala ----------
async function secrets(prefix, code) {
  const topic = 'sala/' + hex(await crypto.subtle.digest('SHA-256', enc.encode('tema:' + prefix + code))).slice(0, 28);
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('clave:' + prefix + code)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    topic,
    async seal(o) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(o)))), r = new Uint8Array(12 + c.length); r.set(iv); r.set(c, 12); return r; },
    async open(b) { return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); },
  };
}

// Imita lo que se usa de una conexión de PeerJS: send, close, open y los avisos open/data/close
class RelayConn {
  constructor(put) { this.put = put; this.relay = true; this.open = true; this.fns = {}; this.chain = Promise.resolve(); }
  on(e, fn) { (this.fns[e] ??= []).push(fn); }
  emit(e, v) { for (const f of this.fns[e] || []) f(v); }
  send(m) { if (this.open) this.chain = this.chain.then(() => this.put(m)).catch(() => {}); }
  close() { if (!this.open) return; this.send({ e: '_bye' }); this.open = false; this.chain = this.chain.then(() => this.done?.()); this.emit('close'); }
  lost() { if (!this.open) return; this.open = false; this.done?.(); this.emit('close'); }
}

// Quien abre la sala escucha en todos los servidores
export class RelayHost {
  constructor(prefix, code, accept) {
    this.conns = new Map(); this.brokers = new Map(); this.accept = accept;
    if (!globalThis.crypto?.subtle) return;
    this.sec = secrets(prefix, code);
    for (const u of BROKERS) this.listen(u);
  }
  async listen(url) {
    if (this.closed) return;
    try {
      const s = await this.sec, b = await Broker.open(url);
      if (this.closed) return b.close();
      this.brokers.set(url, b);
      let chain = Promise.resolve();
      b.subscribe(s.topic + '/h', (bytes) => { chain = chain.then(async () => this.receive(url, s, await s.open(bytes))).catch(() => {}); });
      // Los invitados se conservan: siguen suscritos y se retoman al reconectar
      b.onclose = () => { this.brokers.delete(url); setTimeout(() => this.listen(url), 700); };
    } catch { setTimeout(() => this.listen(url), 8000); }
  }
  receive(url, s, { c: id, m }) {
    let c = this.conns.get(id);
    if (!c) {
      const put = async (o) => { const x = await s.seal(o); this.brokers.get(url)?.publish(`${s.topic}/c/${id}`, x); };
      if (m.e !== 'hello' || this.conns.size > 30) { if (m.e !== '_bye') put({ e: '_bye' }); return; } // ya no está en la sala: que vuelva a entrar
      c = new RelayConn(put);
      c.done = () => this.conns.delete(id);
      this.conns.set(id, c);
      this.accept(c);
    }
    if (m.e === '_bye') c.lost(); else c.emit('data', m);
  }
  revive() { for (const b of this.brokers.values()) b.check(); }
  close() { this.closed = true; for (const c of [...this.conns.values()]) c.close(); setTimeout(() => { for (const b of this.brokers.values()) b.close(); }, 300); }
}

export async function relayDial(prefix, code, url) {
  const s = await secrets(prefix, code), id = hex(crypto.getRandomValues(new Uint8Array(8)));
  let b, chain = Promise.resolve();
  const conn = new RelayConn(async (m) => { const x = await s.seal({ c: id, m }); b?.publish(s.topic + '/h', x); });
  const receive = async (bytes) => { const m = await s.open(bytes); if (m.e === '_bye') conn.lost(); else conn.emit('data', m); };
  const link = async () => {
    const n = await Broker.open(url);
    n.onclose = () => { b = null; again(4); };
    await n.subscribe(`${s.topic}/c/${id}`, (bytes) => { chain = chain.then(() => receive(bytes)).catch(() => {}); });
    b = n;
  };
  const again = async (tries) => {
    for (let i = 0; i < tries && conn.open; i++) { try { return await link(); } catch { await new Promise((r) => setTimeout(r, 1000)); } }
    conn.lost();
  };
  const wake = () => { if (!document.hidden) b?.check(); };
  document.addEventListener('visibilitychange', wake);
  conn.done = () => { document.removeEventListener('visibilitychange', wake); setTimeout(() => b?.close(), 150); };
  await link();
  return conn;
}
