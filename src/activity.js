(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Activity = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPES = { playing: 0, listening: 2, watching: 3, competing: 5 };
  const STATUS_FIELD = { name: 0, state: 1, details: 2 };

  function defaults() {
    return {
      clientId: '',
      type: 'playing',
      name: '',
      details: '', detailsUrl: '',
      state: '', stateUrl: '',
      statusField: 'name',
      largeImage: '', largeText: '', largeUrl: '',
      smallImage: '', smallText: '', smallUrl: '',
      timeMode: 'elapsed',
      since: '',
      countdown: '10:00',
      barPosition: '0:00', barLength: '3:30', barLoop: false,
      partyOn: false, partyCurrent: 1, partyMax: 5, partyId: '',
      button1Label: '', button1Url: '',
      button2Label: '', button2Url: '',
      joinSecret: '', spectateSecret: '', matchSecret: '',
      instance: false
    };
  }

  function parseDuration(text) {
    const s = String(text == null ? '' : text).trim();
    if (!/^\d+(:\d{1,2}){0,2}$/.test(s)) return null;
    const parts = s.split(':').map(Number);
    if (parts.slice(1).some((n) => n > 59)) return null;
    return parts.reduce((total, n) => total * 60 + n, 0);
  }

  function isWebUrl(text) {
    try {
      const u = new URL(text);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch { return false; }
  }

  function validate(f) {
    const errors = [];
    const add = (field, message) => errors.push({ field, message });
    const val = (k) => String(f[k] == null ? '' : f[k]).trim();

    if (!val('clientId')) add('clientId', 'Uygulama ID gerekli.');
    else if (!/^\d{17,20}$/.test(val('clientId'))) add('clientId', 'Uygulama ID 17-20 haneli bir sayıdır.');
    if (!(f.type in TYPES)) add('type', 'Geçersiz tür.');

    for (const k of ['name', 'details', 'state', 'largeText', 'smallText']) {
      const n = val(k).length;
      if (n === 1) add(k, 'En az 2 karakter olmalı.');
      if (n > 128) add(k, 'En fazla 128 karakter olabilir.');
    }
    for (const k of ['detailsUrl', 'stateUrl', 'largeUrl', 'smallUrl']) {
      if (val(k) && !isWebUrl(val(k))) add(k, 'https:// ile başlayan tam adres yaz.');
      else if (val(k).length > 256) add(k, 'Adres en fazla 256 karakter olabilir.');
    }
    if (val('detailsUrl') && !val('details')) add('detailsUrl', 'Bağlantı için önce 1. satırı doldur.');
    if (val('stateUrl') && !val('state')) add('stateUrl', 'Bağlantı için önce 2. satırı doldur.');

    for (const k of ['largeImage', 'smallImage']) {
      if (val(k).includes('://') && !isWebUrl(val(k))) add(k, 'Resim adresi https:// ile başlamalı.');
      if (val(k).length > 256) add(k, 'Resim adresi en fazla 256 karakter olabilir.');
    }
    for (const [img, text, url] of [['largeImage', 'largeText', 'largeUrl'], ['smallImage', 'smallText', 'smallUrl']]) {
      if (!val(img) && (val(text) || val(url))) add(img, 'Yazı ya da bağlantı için önce resmi ekle.');
    }

    if (f.timeMode === 'since') {
      const t = Date.parse(val('since'));
      if (Number.isNaN(t)) add('since', 'Başlangıç tarihini seç.');
      else if (t > Date.now()) add('since', 'Başlangıç gelecekte olamaz.');
    }
    if (f.timeMode === 'countdown' && !parseDuration(val('countdown'))) add('countdown', 'Süreyi 10:00 gibi yaz.');
    if (f.timeMode === 'bar') {
      const pos = parseDuration(val('barPosition'));
      const len = parseDuration(val('barLength'));
      if (!len) add('barLength', 'Süreyi 3:30 gibi yaz.');
      if (pos === null) add('barPosition', 'Konumu 1:15 gibi yaz.');
      else if (len && pos >= len) add('barPosition', 'Konum toplam süreden kısa olmalı.');
    }

    if (f.partyOn) {
      const cur = Number(f.partyCurrent), max = Number(f.partyMax);
      if (!Number.isInteger(cur) || cur < 1) add('partyCurrent', 'En az 1 olmalı.');
      if (!Number.isInteger(max) || max < 1) add('partyMax', 'En az 1 olmalı.');
      else if (cur > max) add('partyCurrent', 'Kişi sayısı kapasiteyi geçemez.');
    }

    let hasButton = false;
    for (const i of [1, 2]) {
      const label = val(`button${i}Label`), url = val(`button${i}Url`);
      if (!label && !url) continue;
      hasButton = true;
      if (!label) add(`button${i}Label`, 'Buton yazısı gerekli.');
      else if (label.length > 32) add(`button${i}Label`, 'En fazla 32 karakter olabilir.');
      if (!isWebUrl(url)) add(`button${i}Url`, 'https:// ile başlayan tam adres yaz.');
      else if (url.length > 512) add(`button${i}Url`, 'Adres en fazla 512 karakter olabilir.');
    }

    const secrets = ['joinSecret', 'spectateSecret', 'matchSecret'].filter((k) => val(k));
    if (secrets.length && hasButton) add(secrets[0], 'Discord, butonlarla katılma kodunu birlikte kabul etmiyor. Birini boşalt.');
    if (val('joinSecret') && !f.partyOn) add('joinSecret', 'Katılma isteği için Parti bölümünü aç.');
    if (new Set(secrets.map(val)).size !== secrets.length) add(secrets[0], 'Kodlar birbirinden farklı olmalı.');
    for (const k of secrets) if (val(k).length > 128) add(k, 'En fazla 128 karakter olabilir.');
    return errors;
  }

  function timestamps(f, startedAt) {
    const start = Math.floor(startedAt / 1000) * 1000;
    if (f.timeMode === 'elapsed') return { start };
    if (f.timeMode === 'since') return { start: Date.parse(f.since) };
    if (f.timeMode === 'countdown') return { end: start + parseDuration(f.countdown) * 1000 };
    if (f.timeMode === 'bar') {
      const from = start - parseDuration(f.barPosition) * 1000;
      return { start: from, end: from + parseDuration(f.barLength) * 1000 };
    }
    return undefined;
  }

  function build(f, startedAt) {
    const val = (k) => String(f[k] == null ? '' : f[k]).trim();
    const out = { type: TYPES[f.type], status_display_type: STATUS_FIELD[f.statusField] || 0, instance: !!f.instance };
    const put = (obj, key, k) => { if (val(k)) obj[key] = val(k); };

    put(out, 'name', 'name');
    put(out, 'details', 'details'); put(out, 'details_url', 'detailsUrl');
    put(out, 'state', 'state'); put(out, 'state_url', 'stateUrl');

    const ts = timestamps(f, startedAt);
    if (ts) out.timestamps = ts;

    const assets = {};
    put(assets, 'large_image', 'largeImage'); put(assets, 'large_text', 'largeText'); put(assets, 'large_url', 'largeUrl');
    put(assets, 'small_image', 'smallImage'); put(assets, 'small_text', 'smallText'); put(assets, 'small_url', 'smallUrl');
    if (Object.keys(assets).length) out.assets = assets;

    if (f.partyOn) {
      out.party = { id: val('partyId') || 'presence-studyo-parti', size: [Number(f.partyCurrent), Number(f.partyMax)] };
    }
    const buttons = [1, 2]
      .map((i) => ({ label: val(`button${i}Label`), url: val(`button${i}Url`) }))
      .filter((b) => b.label && b.url);
    if (buttons.length) out.buttons = buttons;

    const secrets = {};
    put(secrets, 'join', 'joinSecret'); put(secrets, 'spectate', 'spectateSecret'); put(secrets, 'match', 'matchSecret');
    if (Object.keys(secrets).length) out.secrets = secrets;
    return out;
  }

  return { TYPES, defaults, parseDuration, validate, build };
});
