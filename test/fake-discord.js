const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const { encode, FrameReader, OP } = require('../src/discord-ipc');

function startFakeDiscord({ name = `presence-test-${process.pid}-${Math.random().toString(36).slice(2)}`, user, pipe, rejectActivity } = {}) {
  const address = pipe || (process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), name));
  const state = { address, activities: [], commands: [], sockets: new Set() };
  const server = net.createServer((socket) => {
    state.sockets.add(socket);
    const reader = new FrameReader();
    socket.on('error', () => {});
    socket.on('close', () => state.sockets.delete(socket));
    socket.on('data', (chunk) => {
      for (const { op, data } of reader.push(chunk)) {
        if (op === OP.HANDSHAKE) {
          if (!/^\d{17,20}$/.test(data.client_id)) { socket.end(encode(OP.CLOSE, { code: 4000, message: 'Invalid Client ID' })); continue; }
          const ready = encode(OP.FRAME, { cmd: 'DISPATCH', evt: 'READY', nonce: null, data: { v: 1, user: user || { id: '1', username: 'deneme', global_name: 'Deneme Üyesi', avatar: null } } });
          socket.write(ready.subarray(0, 5));
          setTimeout(() => socket.write(ready.subarray(5)), 10);
        } else if (op === OP.FRAME) {
          state.commands.push(data);
          if (data.cmd === 'SET_ACTIVITY') {
            if (rejectActivity) { socket.write(encode(OP.FRAME, { cmd: data.cmd, evt: 'ERROR', nonce: data.nonce, data: { code: 4000, message: rejectActivity } })); continue; }
            state.activities.push(data.args.activity || null);
          }
          socket.write(encode(OP.FRAME, { cmd: data.cmd, evt: null, nonce: data.nonce, data: (data.args && data.args.activity) || null }));
        }
      }
    });
  });
  state.emit = (evt, data) => { for (const s of state.sockets) s.write(encode(OP.FRAME, { cmd: 'DISPATCH', evt, data })); };
  state.stop = () => new Promise((r) => { for (const s of state.sockets) s.destroy(); server.close(r); });
  return new Promise((resolve, reject) => { server.on('error', reject); server.listen(address, () => resolve(state)); });
}
module.exports = { startFakeDiscord };
