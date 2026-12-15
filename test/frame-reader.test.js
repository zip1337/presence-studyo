const test = require('node:test');
const assert = require('node:assert/strict');
const { encode, FrameReader, OP } = require('../src/discord-ipc');

test('bayt bayt gelen Türkçe yazı bozulmaz', () => {
  const reader = new FrameReader();
  const payload = { details: 'Çığ gibi şarkı 🎧' };
  const frames = [...encode(OP.FRAME, payload)].flatMap((b) => reader.push(Buffer.from([b])));
  assert.deepEqual(frames, [{ op: OP.FRAME, data: payload }]);
});

test('tek parçada gelen birden fazla yanıt sırayla okunur', () => {
  const reader = new FrameReader();
  const chunk = Buffer.concat([1, 2, 3].map((n) => encode(OP.FRAME, { n })));
  assert.deepEqual(reader.push(chunk).map((f) => f.data.n), [1, 2, 3]);
});

test('aşırı büyük yanıt reddedilir', () => {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(OP.FRAME, 0);
  head.writeUInt32LE(0xffffffff, 4);
  assert.throws(() => new FrameReader().push(head));
});
