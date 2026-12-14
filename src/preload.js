const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (arg) => ipcRenderer.invoke(name, arg);
contextBridge.exposeInMainWorld('studio', {
  init: call('init'), save: call('save'), editId: call('edit-id'), apply: call('apply'), clear: call('clear'),
  appInfo: call('app-info'), refreshInfo: call('refresh-info'), selectUser: call('select-user'), joinReply: call('join-reply'), openPortal: call('open-portal'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onNotice: (fn) => ipcRenderer.on('notice', (_e, n) => fn(n))
});
