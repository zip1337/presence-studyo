const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/activity');
const ID = '123456789012345678';
const form = (x) => ({ ...A.defaults(), clientId: ID, ...x });
const fields = (x) => A.validate(form(x)).map((e) => e.field);

test('süre okuma', () => {
  assert.equal(A.parseDuration('3:30'), 210);
  assert.equal(A.parseDuration('1:02:03'), 3723);
  assert.equal(A.parseDuration('90'), 90);
  for (const bad of ['', 'abc', '1:75', '1:2:3:4', '-5']) assert.equal(A.parseDuration(bad), null);
});
test('dört tür doğru numarayla gider', () => {
  for (const [k, n] of [['playing', 0], ['listening', 2], ['watching', 3], ['competing', 5]]) assert.equal(A.build(form({ type: k }), 0).type, n);
});
test('boş form geçerli, boş alanlar gönderilmez', () => {
  assert.deepEqual(A.validate(form()), []);
  assert.deepEqual(A.build(form({ timeMode: 'none' }), 0), { type: 0, status_display_type: 0, instance: false });
});
test('bütün alanlar doluyken', () => {
  const f = form({ type: 'listening', name: 'Radyo', details: 'Şarkı', detailsUrl: 'https://a.com/1', state: 'Sanatçı', stateUrl: 'https://a.com/2', statusField: 'details',
    largeImage: 'https://a.com/k.gif', largeText: 'Albüm', largeUrl: 'https://a.com/3', smallImage: 'ikon', smallText: 'Çalıyor', smallUrl: 'https://a.com/4',
    timeMode: 'bar', barPosition: '1:00', barLength: '3:30', partyOn: true, partyCurrent: 2, partyMax: 5, partyId: 'p1',
    button1Label: 'Dinle', button1Url: 'https://a.com/5', button2Label: 'Site', button2Url: 'https://a.com/6', instance: true });
  assert.deepEqual(A.validate(f), []);
  assert.deepEqual(A.build(f, 1_000_000_000), {
    type: 2, status_display_type: 2, instance: true, name: 'Radyo', details: 'Şarkı', details_url: 'https://a.com/1', state: 'Sanatçı', state_url: 'https://a.com/2',
    timestamps: { start: 999_940_000, end: 1_000_150_000 },
    assets: { large_image: 'https://a.com/k.gif', large_text: 'Albüm', large_url: 'https://a.com/3', small_image: 'ikon', small_text: 'Çalıyor', small_url: 'https://a.com/4' },
    party: { id: 'p1', size: [2, 5] }, buttons: [{ label: 'Dinle', url: 'https://a.com/5' }, { label: 'Site', url: 'https://a.com/6' }] });
});
test('zaman kipleri', () => {
  assert.deepEqual(A.build(form({ timeMode: 'elapsed' }), 5999).timestamps, { start: 5000 });
  assert.deepEqual(A.build(form({ timeMode: 'countdown', countdown: '0:10' }), 5000).timestamps, { end: 15000 });
  assert.deepEqual(A.build(form({ timeMode: 'since', since: '2026-01-01T10:00' }), 0).timestamps, { start: Date.parse('2026-01-01T10:00') });
});
test('hatalı girişler yakalanır', () => {
  assert.deepEqual(fields({ clientId: '' }), ['clientId']);
  assert.deepEqual(fields({ clientId: '12ab' }), ['clientId']);
  assert.deepEqual(fields({ details: 'a' }), ['details']);
  assert.deepEqual(fields({ state: 'x'.repeat(129) }), ['state']);
  assert.deepEqual(fields({ details: 'ab', detailsUrl: 'javascript:alert(1)' }), ['detailsUrl']);
  assert.deepEqual(fields({ largeText: 'yazı' }), ['largeImage']);
  assert.deepEqual(fields({ partyOn: true, partyCurrent: 6, partyMax: 5 }), ['partyCurrent']);
  assert.deepEqual(fields({ button1Label: 'Git' }), ['button1Url']);
  assert.deepEqual(fields({ timeMode: 'bar', barPosition: '5:00', barLength: '3:00' }), ['barPosition']);
  assert.deepEqual(fields({ timeMode: 'since', since: '2999-01-01T00:00' }), ['since']);
});
test('buton ve katılma kodu birlikte olmaz', () => {
  assert.deepEqual(fields({ partyOn: true, joinSecret: 'kod', button1Label: 'Git', button1Url: 'https://a.com' }), ['joinSecret']);
  assert.deepEqual(fields({ partyOn: true, joinSecret: 'kod' }), []);
  assert.deepEqual(A.build(form({ partyOn: true, joinSecret: 'kod' }), 0).secrets, { join: 'kod' });
});
