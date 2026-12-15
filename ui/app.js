'use strict';
const $ = (s) => document.querySelector(s);
const form = $('#form');
const VERB = { playing: 'Oynuyor', listening: 'Dinliyor', watching: 'İzliyor', competing: 'Yarışıyor' };
const HEAD = {
  playing: () => 'Oynuyor',
  listening: (n) => `${n} dinliyor`,
  watching: (n) => `${n} izliyor`,
  competing: (n) => `${n} içinde yarışıyor`
};
const STATUS = {
  searching: 'Discord aranıyor',
  'no-discord': 'Discord masaüstü uygulaması kapalı',
  'need-id': 'Discord bulundu, Uygulama ID gerekli',
  'bad-id': 'Discord bulundu, Uygulama ID yanlış',
  connected: 'Discord bağlı'
};
const ID_OK = /^\d{17,20}$/;

let store, state, info = null, infoId = null, saveTimer, infoTimer;
let submitted = false, openedAt = Date.now(), liveForm = null, busy = false;

const active = () => store.profiles.find((p) => p.id === store.activeId);
const isLive = () => !!state.live && state.live.profileId === store.activeId;

function writeForm() {
  const { title, form: f } = active();
  $('#title').value = title;
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') el.checked = f[el.name] === el.value;
    else if (el.type === 'checkbox') el.checked = !!f[el.name];
    else el.value = f[el.name] ?? '';
  }
  submitted = false;
  openedAt = Date.now();
  $('#message').textContent = '';
  $('#advanced').open = !!(f.joinSecret || f.spectateSecret || f.matchSecret);
  loadInfo(true);
  render();
}

function readForm() {
  const f = active().form;
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') { if (el.checked) f[el.name] = el.value; }
    else if (el.type === 'checkbox') f[el.name] = el.checked;
    else f[el.name] = el.value;
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => studio.save(store), 250);
}

function loadInfo(now) {
  const id = active().form.clientId.trim();
  if (id === infoId) return;
  clearTimeout(infoTimer);
  info = null;
  infoId = id;
  studio.editId(id);
  if (!ID_OK.test(id)) return;
  infoTimer = setTimeout(async () => {
    const r = await studio.appInfo(id);
    if (infoId === id) { info = r; render(); }
  }, now ? 0 : 350);
}

function clock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function imageUrl(value) {
  value = value.trim();
  if (/^https?:\/\//.test(value)) return value;
  const hit = info && info.assets && info.assets.find((a) => a.name === value.toLowerCase());
  return hit ? hit.url : '';
}

function setImg(el, url) {
  if (el.dataset.src !== url) {
    el.dataset.src = url;
    el.dataset.broken = '';
    if (url) el.src = url; else el.removeAttribute('src');
  }
  el.hidden = !url || el.dataset.broken === '1';
}

function setLine(el, text, hint, link) {
  el.textContent = text || hint || '';
  el.classList.toggle('empty', !text);
  el.classList.toggle('linked', !!(text && link));
}

function avatarUrl(u) {
  if (!u) return 'icon.png';
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`;
  return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;
}

function render() {
  const f = active().form;
  const user = state.users.find((u) => u.id === state.userId);
  const appName = f.name.trim() || (info && info.name) || 'Uygulamanın adı';
  document.body.dataset.type = f.type;

  $('#conn-text').textContent = STATUS[state.status];
  $('#dot').className = state.status === 'connected' ? 'on' : '';
  const sel = $('#user-select');
  sel.hidden = state.users.length < 2;
  if (!sel.hidden) {
    sel.replaceChildren(...state.users.map((u) => new Option(u.global_name || u.username, u.id)));
    sel.value = state.userId;
  }

  const display = user ? user.global_name || user.username : 'Sen';
  $('#display').textContent = $('#display2').textContent = display;
  $('#username').textContent = user ? user.username : 'Discord hesabın';
  setImg($('#avatar'), avatarUrl(user));
  setImg($('#avatar2'), avatarUrl(user));

  $('#p-head').textContent = HEAD[f.type](appName);
  setImg($('#p-large'), imageUrl(f.largeImage) || (!f.largeImage.trim() && info && info.icon) || '');
  $('#p-large').title = f.largeText;
  $('#p-fallback').toggleAttribute('hidden', !$('#p-large').hidden);
  $('#p-fallback use').setAttribute('href', `#i-${f.type}`);
  setImg($('#p-small'), imageUrl(f.smallImage));
  $('#p-small').title = f.smallText;
  setLine($('#p-name'), appName);
  setLine($('#p-details'), f.details.trim(), '1. satır', f.detailsUrl.trim());
  const party = f.partyOn ? ` (${f.partyCurrent || 0}/${f.partyMax || 0})` : '';
  setLine($('#p-state'), (f.state.trim() + party).trim(), '2. satır', f.stateUrl.trim());
  $('#p-buttons').replaceChildren(...[1, 2].filter((i) => f[`button${i}Label`].trim()).map((i) => {
    const d = document.createElement('div');
    d.textContent = f[`button${i}Label`];
    d.dataset.focus = `button${i}Label`;
    return d;
  }));
  const pick = { name: appName, details: f.details.trim() || appName, state: f.state.trim() || appName }[f.statusField];
  $('#p-status').textContent = f.type === 'playing' ? `${pick} oynuyor` : HEAD[f.type](pick);
  $('#verb').textContent = VERB[f.type];

  document.querySelectorAll('[data-time]').forEach((el) => { el.hidden = el.dataset.time !== f.timeMode; });
  $('#bar-note').hidden = f.type === 'listening' || f.type === 'watching';
  $('#party').hidden = !f.partyOn;

  const note = $('#app-note');
  note.classList.toggle('warn', !!(info && info.missing));
  if (info && info.missing) note.textContent = 'Bu ID ile bir uygulama bulunamadı.';
  else if (info && info.name) note.textContent = `${info.name} bulundu.`;
  else if (!f.clientId.trim()) note.textContent = "Discord sayfasında New Application'a bas, bir ad ver, Application ID'yi kopyalayıp buraya yapıştır. Verdiğin ad kartta görünür.";
  else note.textContent = '';

  renderAssets(f);
  renderErrors(f);
  renderProfiles();
  renderRequests();
  renderActions(f);
  renderTime();
}

let assetKey = '';
function renderAssets(f) {
  const list = (info && info.assets) || [];
  const key = JSON.stringify([infoId, list.map((a) => a.name), f.largeImage, f.smallImage]);
  if (key === assetKey) return;
  assetKey = key;
  document.querySelectorAll('.assets').forEach((box) => box.replaceChildren(...list.map((a) => {
    const b = document.createElement('button'), i = document.createElement('img');
    b.type = 'button';
    b.title = a.name;
    b.setAttribute('aria-label', a.name);
    b.setAttribute('aria-pressed', f[box.dataset.target].trim().toLowerCase() === a.name);
    i.src = a.url;
    i.alt = '';
    b.append(i);
    b.onclick = () => { $('#' + box.dataset.target).value = a.name; changed(); };
    return b;
  })));
}

function renderErrors(f) {
  const errors = Activity.validate(f);
  const shown = new Map();
  const typing = document.activeElement && document.activeElement.name;
  for (const e of errors) {
    const filled = String(f[e.field] ?? '').trim() && typing !== e.field;
    if (!shown.has(e.field) && (submitted || filled)) shown.set(e.field, e.message);
  }
  document.querySelectorAll('.field[data-field]').forEach((el) => {
    const msg = shown.get(el.dataset.field);
    let p = el.querySelector('.err');
    el.classList.toggle('bad', !!msg);
    if (!msg) { if (p) p.remove(); return; }
    if (!p) { p = document.createElement('p'); p.className = 'err'; el.append(p); }
    p.textContent = msg;
  });
  return errors;
}

function renderProfiles() {
  $('#profiles').replaceChildren(...store.profiles.map((p) => {
    const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span');
    b.innerHTML = `<svg><use href="#i-${p.form.type in VERB ? p.form.type : 'playing'}"/></svg>`;
    s.textContent = p.title || 'Adsız';
    b.append(s);
    if (state.live && state.live.profileId === p.id) {
      const e = document.createElement('em');
      e.textContent = state.live.waiting ? 'bekliyor' : 'açık';
      b.append(e);
    }
    b.setAttribute('aria-current', p.id === store.activeId);
    b.onclick = () => {
      if (p.id === store.activeId) return;
      store.activeId = p.id;
      save();
      writeForm();
    };
    li.append(b);
    return li;
  }));
}

function renderRequests() {
  $('#requests').replaceChildren(...state.joinRequests.map(({ user }) => {
    const d = document.createElement('div'), t = document.createElement('b'), row = document.createElement('div');
    d.className = 'req';
    t.textContent = `${user.global_name || user.username} katılmak istiyor`;
    for (const [label, accept] of [['Kabul et', true], ['Reddet', false]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => studio.joinReply({ userId: user.id, accept });
      row.append(b);
    }
    d.append(t, row);
    return d;
  }));
}

function renderActions(f) {
  const live = isLive(), same = live && liveForm === JSON.stringify(f);
  const btn = $('#apply');
  btn.textContent = busy ? 'Gönderiliyor' : same ? (state.live.waiting ? 'Discord bekleniyor' : 'Profilinde görünüyor') : live ? 'Kartı güncelle' : 'Profilimde göster';
  btn.disabled = busy || same;
  $('#clear').hidden = !state.live;
  $('#restart').hidden = !live || f.timeMode === 'none' || f.timeMode === 'since';
}

const TIME_FIELDS = ['since', 'countdown', 'barPosition', 'barLength'];
function renderTime() {
  const f = active().form, el = $('#p-time'), bar = $('#p-bar');
  el.hidden = bar.hidden = true;
  if (Activity.validate(f).some((e) => TIME_FIELDS.includes(e.field))) return;
  const ts = Activity.build(f, isLive() ? state.live.startedAt : openedAt).timestamps;
  if (!ts) return;
  const now = Date.now();
  if (ts.end && ts.start && (f.type === 'listening' || f.type === 'watching')) {
    const len = (ts.end - ts.start) / 1000;
    let pos = (now - ts.start) / 1000;
    pos = f.barLoop ? pos % len : Math.min(pos, len);
    bar.hidden = false;
    $('#p-pos').textContent = clock(pos);
    $('#p-len').textContent = clock(len);
    $('#p-fill').style.transform = `scaleX(${pos / len})`;
  } else {
    el.hidden = false;
    el.textContent = ts.end ? `${clock((ts.end - now) / 1000)} kaldı` : clock((now - ts.start) / 1000);
  }
}

function changed() {
  readForm();
  loadInfo();
  $('#message').textContent = '';
  save();
  render();
}
form.addEventListener('input', changed);
form.addEventListener('focusout', () => setTimeout(() => renderErrors(active().form)));
form.addEventListener('submit', (e) => { e.preventDefault(); submit(false); });

function goTo(name) {
  const el = document.getElementById(name);
  if (!el) return;
  const box = el.closest('details');
  if (box) box.open = true;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'center' });
}

const FIELD_NAMES = { name: 'görünen ad', type: 'tür', status_display_type: 'üye listesi yazısı', details: '1. satır', state: '2. satır', assets: 'resimler', timestamps: 'süre', party: 'parti', buttons: 'butonlar' };
async function submit(restart) {
  if (busy) return;
  readForm();
  submitted = true;
  const errors = renderErrors(active().form);
  if (errors.length) {
    goTo(errors[0].field);
    const label = document.querySelector(`label[for="${errors[0].field}"]`);
    $('#message').textContent = errors.length > 1 ? `${errors.length} alanı düzeltmen gerekiyor.` : label ? `${label.textContent}: ${errors[0].message}` : errors[0].message;
    return;
  }
  busy = true;
  $('#message').textContent = '';
  render();
  const sent = JSON.stringify(active().form);
  let r;
  try { r = await studio.apply({ profileId: store.activeId, form: JSON.parse(sent), restart }); }
  catch (e) { r = { ok: false, message: e.message }; }
  busy = false;
  if (r.ok) {
    liveForm = sent;
    submitted = false;
    if (r.ignored && r.ignored.length) $('#message').textContent = `Kart açıldı ama Discord şunları almadı: ${r.ignored.map((k) => FIELD_NAMES[k]).join(', ')}.`;
  } else $('#message').textContent = r.message || (r.errors && r.errors[0].message) || 'Gönderilemedi.';
  render();
}

$('#apply').onclick = () => submit(false);
$('#restart').onclick = () => submit(true);
$('#clear').onclick = async () => {
  await studio.clear();
  openedAt = Date.now();
  $('#message').textContent = '';
  render();
};
$('#portal').onclick = () => studio.openPortal(active().form.clientId.trim());
$('#user-select').onchange = (e) => studio.selectUser(e.target.value);
$('#title').oninput = (e) => { active().title = e.target.value; save(); renderProfiles(); };

function addProfile(title, f) {
  const p = { id: crypto.randomUUID(), title, form: f };
  store.profiles.push(p);
  store.activeId = p.id;
  save();
  writeForm();
  $('#title').select();
}
$('#add').onclick = () => addProfile('Yeni kart', { ...Activity.defaults(), clientId: active().form.clientId });
$('#copy').onclick = () => addProfile(`${active().title} (kopya)`.slice(0, 40), { ...active().form });

let armed = { id: '', at: 0 };
$('#remove').onclick = async () => {
  const p = active();
  if (armed.id !== p.id || Date.now() - armed.at > 5000) {
    armed = { id: p.id, at: Date.now() };
    $('#message').textContent = `"${p.title || 'Adsız'}" silinsin mi? Silmek için çöp kutusuna bir daha bas.`;
    return;
  }
  armed = { id: '', at: 0 };
  if (isLive()) await studio.clear();
  const i = store.profiles.indexOf(p);
  store.profiles.splice(i, 1);
  if (!store.profiles.length) store.profiles.push({ id: crypto.randomUUID(), title: 'İlk kartım', form: { ...Activity.defaults(), clientId: p.form.clientId } });
  store.activeId = store.profiles[Math.max(0, i - 1)].id;
  save();
  writeForm();
};

document.querySelectorAll('[data-option]').forEach((el) => {
  el.onchange = () => { store.options[el.dataset.option] = el.checked; save(); };
});
$('#card').addEventListener('click', (e) => {
  const t = e.target.closest('[data-focus]');
  if (t) goTo(t.dataset.focus);
});
document.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => {
  if (!img.dataset.src) return;
  img.dataset.broken = '1';
  render();
}));
window.addEventListener('focus', async () => {
  const id = infoId;
  if (!id || !ID_OK.test(id)) return;
  await studio.refreshInfo(id);
  const r = await studio.appInfo(id);
  if (infoId === id && r && !r.offline) { info = r; render(); }
});

window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.key !== 'Enter' || e.repeat) return;
  e.preventDefault();
  if (!$('#apply').disabled) submit(false);
});

setInterval(() => { if (store && !document.hidden) renderTime(); }, 1000);

(async () => {
  const r = await studio.init();
  store = r.store;
  state = r.state;
  studio.onState((s) => { state = s; if (!s.live) liveForm = null; render(); });
  studio.onNotice((n) => { $('#message').textContent = n.text; });
  $('#login-option').hidden = !r.packaged;
  document.querySelectorAll('[data-option]').forEach((el) => { el.checked = store.options[el.dataset.option]; });
  if (isLive()) liveForm = JSON.stringify(active().form);
  writeForm();
})();
