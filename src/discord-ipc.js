const net = require('node:net');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const MAX_FRAME = 8 * 1024 * 1024;

function defaultPaths() {
  const base = process.platform === 'win32'
    ? '\\\\.\\pipe\\discord-ipc-'
    : path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', 'discord-ipc-');
  return Array.from({ length: 10 }, (_, i) => base + i);
}

function encode(op, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

class FrameReader {
  constructor() { this.buffer = Buffer.alloc(0); }
  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames = [];
    while (this.buffer.length >= 8) {
      const op = this.buffer.readUInt32LE(0);
      const size = this.buffer.readUInt32LE(4);
      if (size > MAX_FRAME) throw new Error('Geçersiz yanıt boyutu');
      if (this.buffer.length < 8 + size) break;
      frames.push({ op, data: JSON.parse(this.buffer.subarray(8, 8 + size).toString('utf8') || 'null') });
      this.buffer = this.buffer.subarray(8 + size);
    }
    return frames;
  }
}

class DiscordConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.pending = new Map();
    this.user = null;
    this.closeInfo = null;
  }

  static open(pipePath, clientId, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(pipePath);
      const conn = new DiscordConnection(socket);
      const reader = new FrameReader();
      let ready = false;
      const timer = setTimeout(() => socket.destroy(new Error('Discord zamanında yanıt vermedi')), timeoutMs);

      socket.on('connect', () => socket.write(encode(OP.HANDSHAKE, { v: 1, client_id: clientId })));
      socket.on('data', (chunk) => {
        let frames;
        try { frames = reader.push(chunk); } catch (e) { socket.destroy(e); return; }
        for (const { op, data } of frames) {
          if (op === OP.PING) socket.write(encode(OP.PONG, data));
          else if (op === OP.CLOSE) { conn.closeInfo = data; socket.end(); }
          else if (op === OP.FRAME && data) {
            if (data.evt === 'READY' && !ready) {
              ready = true;
              clearTimeout(timer);
              conn.user = data.data.user;
              resolve(conn);
            } else conn.handle(data);
          }
        }
      });
      let lastError = null;
      socket.on('error', (e) => { lastError = e; });
      socket.on('close', () => {
        clearTimeout(timer);
        const info = conn.closeInfo || { code: (lastError && lastError.code) || 0, message: (lastError && lastError.message) || 'Bağlantı kapandı' };
        for (const p of conn.pending.values()) p.reject(Object.assign(new Error(info.message), { code: info.code }));
        conn.pending.clear();
        if (ready) conn.emit('close', info);
        else reject(Object.assign(new Error(info.message), { code: info.code }));
      });
    });
  }

  handle(msg) {
    const waiting = msg.nonce && this.pending.get(msg.nonce);
    if (waiting) {
      this.pending.delete(msg.nonce);
      if (msg.evt === 'ERROR') waiting.reject(Object.assign(new Error(msg.data.message), { code: msg.data.code }));
      else waiting.resolve(msg.data);
    } else if (msg.cmd === 'DISPATCH') this.emit('event', msg.evt, msg.data);
  }

  request(cmd, args, evt, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      if (this.socket.destroyed) { reject(new Error('Discord bağlantısı kapalı')); return; }
      const nonce = randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(nonce);
        reject(new Error('Discord yanıt vermedi'));
      }, timeoutMs);
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      this.pending.set(nonce, { resolve: done(resolve), reject: done(reject) });
      this.socket.write(encode(OP.FRAME, evt ? { cmd, evt, args, nonce } : { cmd, args, nonce }));
    });
  }

  setActivity(activity) { return this.request('SET_ACTIVITY', activity ? { pid: process.pid, activity } : { pid: process.pid }); }
  subscribe(evt) { return this.request('SUBSCRIBE', {}, evt); }
  acceptJoin(userId) { return this.request('SEND_ACTIVITY_JOIN_INVITE', { user_id: userId }); }
  rejectJoin(userId) { return this.request('CLOSE_ACTIVITY_REQUEST', { user_id: userId }); }
  close() { this.socket.destroy(); }
}

async function connectAll(clientId, paths = defaultPaths()) {
  const results = await Promise.allSettled(paths.map((p) => DiscordConnection.open(p, clientId)));
  const connections = [], errors = [];
  for (const r of results) {
    if (r.status === 'rejected') { if (r.reason.code !== 'ENOENT') errors.push(r.reason); continue; }
    if (connections.some((c) => c.user.id === r.value.user.id)) r.value.close();
    else connections.push(r.value);
  }
  return { connections, errors };
}

function isDiscordRunning(paths = defaultPaths()) {
  return Promise.any(paths.map((p) => new Promise((resolve, reject) => {
    const s = net.connect(p);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', reject);
  }))).catch(() => false);
}

module.exports = { OP, encode, FrameReader, DiscordConnection, connectAll, isDiscordRunning, defaultPaths };
