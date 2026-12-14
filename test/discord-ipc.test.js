const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { DiscordConnection, connectAll, isDiscordRunning } = require('../src/discord-ipc');
const { startFakeDiscord } = require('./fake-discord');
const ID = '123456789012345678';

test('bağlanır, kartı gönderir, siler', async () => {
  const d = await startFakeDiscord();
  const c = await DiscordConnection.open(d.address, ID);
  assert.equal(c.user.username, 'deneme');
  assert.deepEqual(await c.setActivity({ type: 2, details: 'Şarkı çalıyor' }), { type: 2, details: 'Şarkı çalıyor' });
  await c.setActivity(null);
  assert.deepEqual(d.activities, [{ type: 2, details: 'Şarkı çalıyor' }, null]);
  c.close(); await d.stop();
});
test('geçersiz ID ve Discord hatası anlaşılır döner', async () => {
  const d = await startFakeDiscord({ rejectActivity: 'child "activity" fails' });
  await assert.rejects(DiscordConnection.open(d.address, '1'), { code: 4000, message: 'Invalid Client ID' });
  const c = await DiscordConnection.open(d.address, ID);
  await assert.rejects(c.setActivity({}), { message: 'child "activity" fails' });
  c.close(); await d.stop();
});
test('Discord kapanınca haber verir', async () => {
  const d = await startFakeDiscord();
  const c = await DiscordConnection.open(d.address, ID);
  const closed = once(c, 'close');
  await d.stop(); await closed;
  await assert.rejects(c.setActivity({}));
});
test('olayları iletir', async () => {
  const d = await startFakeDiscord();
  const c = await DiscordConnection.open(d.address, ID);
  const ev = once(c, 'event');
  d.emit('ACTIVITY_JOIN_REQUEST', { user: { id: '9' } });
  assert.deepEqual(await ev, ['ACTIVITY_JOIN_REQUEST', { user: { id: '9' } }]);
  c.close(); await d.stop();
});
test('iki ayrı hesabı listeler, aynısını tekrarlamaz, kapalıyı atlar', async () => {
  const u = (id) => ({ id, username: 'u' + id });
  const ds = await Promise.all([u('1'), u('1'), u('2')].map((user) => startFakeDiscord({ user })));
  const { connections, errors } = await connectAll(ID, [...ds.map((d) => d.address), ds[0].address + '-yok']);
  assert.deepEqual(connections.map((c) => c.user.id), ['1', '2']);
  assert.equal(errors.length, 0);
  assert.equal(await isDiscordRunning([ds[0].address]), true);
  assert.equal(await isDiscordRunning([ds[0].address + '-yok']), false);
  connections.forEach((c) => c.close()); await Promise.all(ds.map((d) => d.stop()));
});
