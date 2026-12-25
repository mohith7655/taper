const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => ipcRenderer.on(channel, (_e, value) => fn(value));

contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('load'),
  save: (text) => ipcRenderer.invoke('save', text),
  saveNow: (text) => ipcRenderer.sendSync('save-now', text),
  setDusk: (dusk) => ipcRenderer.send('dusk', dusk),
  setProgress: (fraction, mode) => ipcRenderer.send('progress', { fraction, mode }),
  timesUp: (title) => ipcRenderer.send('times-up', title),
  onSleep: on('sleep'),
  onSeen: on('seen'),
  openMini: () => ipcRenderer.send('mini-open'),
  closeMini: () => ipcRenderer.send('mini-close'),
  sendMiniState: (state) => ipcRenderer.send('mini-state', state),
  miniHello: () => ipcRenderer.invoke('mini-hello'),
  onMiniState: on('mini-state'),
  onMiniClosed: on('mini-closed'),
  sendMiniCommand: (name) => ipcRenderer.send('mini-command', name),
  onMiniCommand: on('mini-command'),
  // The room behind the desktop icons
  desk: (state) => ipcRenderer.send('desk', state),
  deskTick: (t) => ipcRenderer.send('desk-tick', t),
  deskFlash: (at) => ipcRenderer.send('desk-flash', at),
  onScreens: on('screens'),
  onDeskFailed: on('desk-failed'),
  deskHello: () => ipcRenderer.invoke('desk-hello'),
  deskReady: () => ipcRenderer.send('desk-ready'),
  deskFailed: () => ipcRenderer.send('desk-cannot'),
  onDesk: on('desk'),
  onDeskTick: on('desk-tick'),
  onDeskFlash: on('desk-flash'),
});
