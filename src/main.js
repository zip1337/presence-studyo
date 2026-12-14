const { app, BrowserWindow, Tray, Menu, ipcMain, shell, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const Activity = require('./activity');
const { connectAll, isDiscordRunning, defaultPaths } = require('./discord-ipc');

const API = 'https://discord.com/api/v10';
const PATHS = process.env.PRESENCE_PIPE ? process.env.PRESENCE_PIPE.split(';') : defaultPaths();
const ID_OK = /^\d{17,20}$/;
const RETRY_MS = 3000;
const RATE = { count: 5, windowMs: 20000 };

let win = null, tray = null, quitting = false;
let store, storeFile;
let connections = [], connectedId = '', rejectedId = '', busy = false, retryTimer = null;
let editedId = '', live = null, loopTimer = null, sentAt = [], joinRequests = [];
let status = 'searching';

function newProfile(title, form = {}) { return { id: randomUUID(), title, form: { ...Activity.defaults(), ...form } }; }

function loadStore() {
  storeFile = path.join(app.getPath('userData'), 'ayarlar.json');
  let data = null;
  if (fs.existsSync(storeFile)) {
    try { data = JSON.parse(fs.readFileSync(storeFile, 'utf8')); }
    catch { fs.copyFileSync(storeFile, storeFile + '.bozuk'); }
  }
  store = cleanStore(data);
}
function cleanStore(data) {
  const profiles = (Array.isArray(data && data.profiles) ? data.profiles : [])
    .filter((p) => p && typeof p.id === 'string')
    .map((p) => ({ id: p.id, title: String(p.title || 'Adsız'), form: { ...Activity.defaults(), ...p.form } }));
  if (!profiles.length) profiles.push(newProfile('İlk kartım'));
  const o = (data && data.options) || {};
  return {
    profiles,
    activeId: profiles.some((p) => p.id === (data && data.activeId)) ? data.activeId : profiles[0].id,
    userId: (data && data.userId) || '',
    options: { background: o.background !== false, autoApply: !!o.autoApply, launchAtLogin: !!o.launchAtLogin }
  };
}
function saveStore() {
  const tmp = storeFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, storeFile);
}

function currentConnection() { return connections.find((c) => c.user.id === store.userId) || connections[0] || null; }
function snapshot() {
  const conn = currentConnection();
  return {
    status,
    users: connections.map((c) => c.user),
    userId: conn ? conn.user.id : '',
    live: live && { profileId: live.profileId, startedAt: live.startedAt, waiting: !conn },
    joinRequests
  };
}
function pushState() {
  if (win && !win.isDestroyed()) win.webContents.send('state', snapshot());
  updateTray();
}
function setStatus(next) { if (status !== next) { status = next; pushState(); } }

function wantedId() { return live ? live.form.clientId.trim() : editedId; }
function dropConnections() {
  const old = connections;
  connections = []; connectedId = '';
  for (const c of old) { c.removeAllListeners(); c.close(); }
}

async function tick() {
  clearTimeout(retryTimer);
  if (busy) return;
  busy = true;
  try {
    const id = wantedId();
    if (connections.length && connectedId !== id) dropConnections();
    if (!connections.length) {
      if (!ID_OK.test(id)) setStatus(await isDiscordRunning(PATHS) ? 'need-id' : 'no-discord');
      else if (rejectedId === id) setStatus('bad-id');
      else await connect(id);
    }
  } finally {
    busy = false;
    retryTimer = setTimeout(tick, RETRY_MS);
  }
}

async function connect(id) {
  const result = await connectAll(id, PATHS);
  if (wantedId() !== id) { result.connections.forEach((c) => c.close()); return; }
  if (!result.connections.length) {
    const refused = result.errors.some((e) => e.code === 4000);
    if (refused) rejectedId = id;
    setStatus(refused ? 'bad-id' : 'no-discord');
    return;
  }
  connections = result.connections; connectedId = id; rejectedId = '';
  for (const c of connections) {
    c.on('close', () => { connections = connections.filter((x) => x !== c); joinRequests = []; if (!connections.length) status = 'searching'; pushState(); tick(); });
    c.on('event', (evt, data) => onDiscordEvent(c, evt, data));
    for (const evt of ['ACTIVITY_JOIN', 'ACTIVITY_SPECTATE', 'ACTIVITY_JOIN_REQUEST']) c.subscribe(evt).catch(() => {});
  }
  status = 'connected';
  if (live) await send().catch((e) => notify('error', friendly(e)));
  pushState();
}

function onDiscordEvent(conn, evt, data) {
  if (evt === 'ACTIVITY_JOIN_REQUEST' && data && data.user) {
    joinRequests = [...joinRequests.filter((r) => r.user.id !== data.user.id), { user: data.user, accountId: conn.user.id }];
    pushState();
  } else if (evt === 'ACTIVITY_JOIN') notify('info', 'Bir davet kabul edildi.');
}
function notify(kind, text) { if (win && !win.isDestroyed()) win.webContents.send('notice', { kind, text }); }

function friendly(e) {
  const m = String(e.message || e);
  if (/Invalid Client ID/i.test(m)) return 'Discord bu Uygulama ID\'sini tanımıyor. Geliştirici sayfasından tekrar kopyala.';
  if (/large_image|small_image/i.test(m)) return 'Discord resmi kabul etmedi. Adresin doğrudan bir resme gittiğinden emin ol. (' + m + ')';
  if (/buttons/i.test(m)) return 'Discord butonları kabul etmedi. (' + m + ')';
  return 'Discord: ' + m;
}

async function send() {
  const conn = currentConnection();
  if (!conn || !live) return null;
  const now = Date.now();
  sentAt = sentAt.filter((t) => now - t < RATE.windowMs);
  if (sentAt.length >= RATE.count) {
    const wait = Math.ceil((RATE.windowMs - (now - sentAt[0])) / 1000);
    throw Object.assign(new Error(`Çok hızlı güncelledin. ${wait} saniye sonra tekrar dene.`), { local: true });
  }
  sentAt.push(now);
  const activity = Activity.build(live.form, live.startedAt);
  const accepted = (await conn.setActivity(activity)) || {};
  for (const other of connections) if (other !== conn) other.setActivity(null).catch(() => {});
  scheduleLoop(activity);
  return ['name', 'type', 'status_display_type', 'details', 'state', 'assets', 'timestamps', 'party', 'buttons']
    .filter((k) => activity[k] !== undefined && activity[k] !== 0 && accepted[k] === undefined);
}

function scheduleLoop(activity) {
  clearTimeout(loopTimer);
  if (!live || live.form.timeMode !== 'bar' || !live.form.barLoop) return;
  const wait = Math.max(activity.timestamps.end - Date.now(), 5000);
  loopTimer = setTimeout(() => {
    live = { ...live, startedAt: Date.now(), form: { ...live.form, barPosition: '0:00' } };
    send().catch(() => {}).finally(pushState);
  }, Math.min(wait, 2 ** 31 - 1));
}

async function apply({ profileId, form, restart }) {
  const errors = Activity.validate(form);
  if (errors.length) return { ok: false, errors };
  const before = live;
  const sameTime = before && before.profileId === profileId
    && ['timeMode', 'since', 'countdown', 'barPosition', 'barLength'].every((k) => (before.source || before.form)[k] === form[k]);
  live = { profileId, form: { ...form, barPosition: sameTime && !restart ? before.form.barPosition : form.barPosition }, source: form, startedAt: sameTime && !restart ? before.startedAt : Date.now() };
  try {
    if (connectedId !== form.clientId.trim() || !connections.length) {
      rejectedId = '';
      while (busy) await new Promise((r) => setTimeout(r, 50));
      dropConnections();
      busy = true;
      const keep = live; live = null; editedId = keep.form.clientId.trim();
      try { await connect(editedId); } finally { busy = false; live = keep; }
      if (!connections.length) throw Object.assign(new Error(status === 'bad-id' ? 'Invalid Client ID' : 'Discord açık değil. Önce Discord masaüstü uygulamasını aç.'), { local: status !== 'bad-id' });
    }
    const ignored = await send();
    pushState();
    return { ok: true, ignored };
  } catch (e) {
    live = before;
    pushState();
    return { ok: false, message: e.local ? e.message : friendly(e) };
  }
}

async function clearCard() {
  clearTimeout(loopTimer);
  live = null;
  await Promise.allSettled(connections.map((c) => c.setActivity(null)));
  pushState();
  return { ok: true };
}

const infoCache = new Map();
async function appInfo(id) {
  if (!ID_OK.test(id)) return null;
  if (infoCache.has(id)) return infoCache.get(id);
  const get = async (url) => {
    const r = await fetch(API + url, { signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { missing: true };
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };
  try {
    const [info, assets] = await Promise.all([get(`/applications/${id}/rpc`), get(`/oauth2/applications/${id}/assets`).catch(() => [])]);
    if (info.missing) return { missing: true };
    const result = {
      name: info.name,
      icon: info.icon ? `https://cdn.discordapp.com/app-icons/${id}/${info.icon}.png?size=256` : '',
      assets: Array.isArray(assets) ? assets.map((a) => ({ name: a.name, url: `https://cdn.discordapp.com/app-assets/${id}/${a.id}.png?size=256` })) : []
    };
    return result;
  } catch { return { offline: true }; }
}

const ICON = path.join(__dirname, '..', 'ui', 'icon.png');
function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 980, minHeight: 620, show: false,
    backgroundColor: '#16171a', icon: ICON, title: 'Presence Stüdyo',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#121214', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  if (show) win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    if (quitting || !live || !store.options.background) return;
    e.preventDefault(); win.hide();
  });
}
function showWindow() { if (!win || win.isDestroyed()) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }

let trayKey = '';
function updateTray() {
  if (!tray) return;
  const title = live && (store.profiles.find((p) => p.id === live.profileId) || {}).title;
  if (trayKey === String(title)) return;
  trayKey = String(title);
  tray.setToolTip(title ? `Presence Stüdyo: ${title} açık` : 'Presence Stüdyo');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Aç', click: showWindow },
    { label: 'Kartı kaldır', enabled: !!live, click: clearCard },
    { type: 'separator' },
    { label: 'Çık', click: () => app.quit() }
  ]));
}

function applyLoginSetting() {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: store.options.launchAtLogin, args: ['--arka-planda'] });
}

ipcMain.handle('init', () => ({ store, state: snapshot(), packaged: app.isPackaged }));
ipcMain.handle('save', (_e, data) => {
  const before = store.options.launchAtLogin;
  store = cleanStore({ ...data, userId: store.userId });
  saveStore();
  if (before !== store.options.launchAtLogin) applyLoginSetting();
});
ipcMain.handle('edit-id', (_e, id) => {
  const next = String(id || '').trim();
  if (next === editedId) return;
  editedId = next;
  if (!live) { rejectedId = ''; tick(); }
});
ipcMain.handle('apply', (_e, req) => apply({ ...req, form: { ...Activity.defaults(), ...req.form } }));
ipcMain.handle('clear', clearCard);
ipcMain.handle('app-info', async (_e, id) => {
  const r = await appInfo(String(id));
  if (r && r.name) infoCache.set(String(id), r);
  return r;
});
ipcMain.handle('refresh-info', (_e, id) => { infoCache.delete(String(id)); });
ipcMain.handle('select-user', async (_e, id) => {
  store.userId = String(id); saveStore();
  if (live) await send().catch((e) => notify('error', e.local ? e.message : friendly(e)));
  pushState();
});
ipcMain.handle('join-reply', async (_e, { userId, accept }) => {
  const req = joinRequests.find((r) => r.user.id === userId);
  joinRequests = joinRequests.filter((r) => r !== req);
  pushState();
  const conn = req && connections.find((c) => c.user.id === req.accountId);
  if (conn) await (accept ? conn.acceptJoin(userId) : conn.rejectJoin(userId)).catch((e) => notify('error', friendly(e)));
});
ipcMain.handle('open-portal', (_e, id) => shell.openExternal(
  ID_OK.test(String(id || '')) ? `https://discord.com/developers/applications/${id}/rich-presence/assets` : 'https://discord.com/developers/applications'));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', dropConnections);
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    app.setAppUserModelId('zip1337.presence-studyo');
    loadStore();
    const active = store.profiles.find((p) => p.id === store.activeId);
    editedId = active.form.clientId.trim();
    const hidden = process.argv.includes('--arka-planda') && store.options.autoApply;
    createWindow(!hidden);
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.on('click', showWindow);
    updateTray();
    if (store.options.autoApply && !Activity.validate(active.form).length) live = { profileId: active.id, form: active.form, source: active.form, startedAt: Date.now() };
    tick();
  });
}
