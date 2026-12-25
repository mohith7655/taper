import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerMonitor, screen } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from './store.js';
import { createWallpaper } from './wallpaper.js';

const root = import.meta.dirname;

// The tasks stay in the project folder, never in AppData on C:.
// The program can be on another, faster drive: data-folder.txt beside Taper.exe then says where they are.
function findDataDir() {
  if (process.env.TAPER_DATA) return path.resolve(process.env.TAPER_DATA);
  if (!app.isPackaged) return path.join(root, 'data');
  const exeDir = path.dirname(process.execPath);
  try {
    const named = fs.readFileSync(path.join(exeDir, 'data-folder.txt'), 'utf8').trim();
    if (named) return path.resolve(exeDir, named);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const project = path.resolve(exeDir, '..', '..');
  if (fs.existsSync(path.join(project, 'scripts', 'package.js'))) return path.join(project, 'data');
  return path.join(exeDir, 'data');
}

const dataDir = findDataDir();
const ownDrive = path.parse(dataDir).root.toLowerCase() === path.parse(process.execPath).root.toLowerCase();
const tasksFile = path.join(dataDir, 'tasks.json');
const windowFile = path.join(dataDir, 'window.json');
// On another drive a missing folder means that the drive is not there, see findTasks().
if (ownDrive || process.env.TAPER_DATA || !app.isPackaged) fs.mkdirSync(dataDir, { recursive: true });
// Chromium's own scratch files, nothing of the user's. On a slow drive beside the app they would hold everything up.
const scratch = path.join(os.tmpdir(), 'Taper', createHash('sha1').update(dataDir.toLowerCase()).digest('hex').slice(0, 10));
fs.mkdirSync(scratch, { recursive: true });
app.setPath('userData', scratch);
app.setAppUserModelId('app.taper.desktop');
// The desktop room is part of the desktop, which Chromium would take for hidden and stop drawing.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let main = null;
let mini = null;
let miniState = null;
let wallpaper = null; // the room behind the desktop icons

const tasksStore = createStore(tasksFile);
const windowStore = createStore(windowFile);

async function readTasks() {
  // Opened again before the last save was done
  if (tasksStore.pending() !== null) return { data: JSON.parse(tasksStore.pending()), setAside: null };
  let text;
  try {
    text = await fs.promises.readFile(tasksFile, 'utf8');
  } catch (err) {
    // No list yet. But if the whole folder is gone, so is the drive, and an empty list must never replace the real one.
    if (err.code === 'ENOENT' && fs.existsSync(dataDir)) return { data: null, setAside: null };
    throw err;
  }
  try {
    return { data: JSON.parse(text), setAside: null };
  } catch {
    // Keep the unreadable file so nothing is lost, then start fresh.
    const setAside = path.join(dataDir, `tasks.unreadable-${Date.now()}.json`);
    await fs.promises.rename(tasksFile, setAside);
    return { data: null, setAside };
  }
}

function readWindowState() {
  try {
    return JSON.parse(fs.readFileSync(windowFile, 'utf8'));
  } catch {
    return {};
  }
}

let windowState = {};
const saveWindowState = () => windowStore.save(JSON.stringify(windowState));

// Only reuse a saved position if it is still on a connected screen.
function onScreen(b) {
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return false;
  return screen.getAllDisplays().some(({ workArea: w }) =>
    b.x + b.width > w.x + 80 && b.x < w.x + w.width - 80 && b.y >= w.y - 10 && b.y < w.y + w.height - 80);
}

const webPreferences = {
  preload: path.join(root, 'preload.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  backgroundThrottling: false, // timers must keep going while minimised
};

function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const tellScreens = () => main?.webContents.send('screens', screen.getAllDisplays().length);

function createMain() {
  const saved = onScreen(windowState.main) ? windowState.main : { width: 1180, height: 780 };
  main = new BrowserWindow({
    ...saved,
    minWidth: 460,
    minHeight: 620,
    show: false,
    title: 'Taper',
    icon: path.join(root, 'assets', 'icon.ico'),
    backgroundColor: '#CBDAD0',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#16302C', height: 44 },
    webPreferences,
  });
  lockDown(main);
  main.loadFile(path.join(root, 'src', 'index.html'));
  main.once('ready-to-show', () => {
    if (windowState.maximized) main.maximize();
    main.show();
  });
  main.on('close', () => {
    windowState.main = main.getNormalBounds();
    windowState.maximized = main.isMaximized();
    saveWindowState();
  });
  main.on('closed', () => {
    main = null;
    wallpaper?.set(null);
    mini?.destroy();
  });
  main.on('focus', () => main.flashFrame(false));
  main.on('session-end', () => tasksStore.saveNow());
  main.webContents.on('did-finish-load', tellScreens);
  // The window keeps its timers going when nobody can see it, but it need not draw.
  for (const event of ['minimize', 'restore', 'maximize', 'hide', 'show', 'focus']) {
    main.on(event, () => main?.webContents.send('seen', main.isVisible() && !main.isMinimized()));
  }
}

// The drive with the tasks can be unplugged, or still starting up.
async function findTasks() {
  while (!fs.existsSync(dataDir)) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Taper',
      message: "Taper can't find your tasks",
      detail: `They are in ${dataDir}. Connect that drive, then try again.`,
      buttons: ['Try again', 'Close'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 1) return false;
  }
  return true;
}

// Every window is closed: end only once the tasks are written, or the user gives them up.
async function finish() {
  const nobody = () => !BrowserWindow.getAllWindows().length;
  let [saved] = await Promise.all([tasksStore.flush(), windowStore.flush()]);
  if (!saved) {
    await new Promise((r) => setTimeout(r, 1000));
    saved = await tasksStore.flush();
  }
  while (!saved && nobody()) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'Taper',
      message: "Your last changes aren't saved",
      detail: `Taper can't write to ${dataDir}. Connect that drive, then try again.`,
      buttons: ['Try again', 'Close without saving'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 1) break;
    saved = await tasksStore.flush();
  }
  if (nobody()) app.quit();
}

function openMini() {
  if (mini) return mini.show();
  const width = 232;
  const height = 316;
  const { workArea: w } = screen.getDisplayMatching(main.getBounds());
  const corner = { x: w.x + w.width - width - 24, y: w.y + w.height - height - 24 };
  const spot = { ...(windowState.mini ?? corner), width, height };
  const { x, y } = onScreen(spot) ? spot : corner;
  mini = new BrowserWindow({
    x, y, width, height,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    title: 'Taper',
    icon: path.join(root, 'assets', 'icon.ico'),
    backgroundColor: '#12302F',
    webPreferences,
  });
  lockDown(mini);
  mini.loadFile(path.join(root, 'src', 'mini.html'));
  mini.once('ready-to-show', () => {
    mini.show();
    main?.hide();
  });
  mini.on('close', () => {
    const b = mini.getBounds();
    windowState.mini = { x: b.x, y: b.y };
    saveWindowState();
  });
  mini.on('closed', () => {
    mini = null;
    if (main) {
      main.show();
      main.webContents.send('mini-closed');
    }
  });
}

ipcMain.handle('load', async () => {
  try {
    return { ...(await readTasks()), failed: false };
  } catch (err) {
    console.error('Could not read tasks:', err.message);
    return { data: null, setAside: null, failed: true };
  }
});
ipcMain.handle('save', (_e, text) => tasksStore.save(text));
// The window is closing. It need not wait: Taper only ends once this is written.
ipcMain.on('save-now', (e, text) => {
  tasksStore.save(text);
  e.returnValue = true;
});

ipcMain.on('dusk', (_e, dusk) => {
  main?.setTitleBarOverlay({ color: '#00000000', symbolColor: dusk ? '#E6EFE4' : '#16302C', height: 44 });
});

ipcMain.on('progress', (_e, { fraction, mode }) => {
  for (const win of [main, mini]) win?.setProgressBar(fraction, { mode });
});

ipcMain.on('times-up', (_e, title) => {
  const win = mini ?? main;
  // Windows can call a window focused right after it was minimised.
  if (win && (win.isMinimized() || !win.isFocused())) {
    // Come into view without taking the keyboard from whatever is being typed.
    win.showInactive();
    if (win.isMinimized()) win.restore();
    win.moveTop();
    win.flashFrame(true);
  }
  if (Notification.isSupported()) {
    const note = new Notification({
      title: "Time's up",
      body: title,
      silent: true, // the app plays its own bell
      icon: path.join(root, 'assets', 'icon.png'),
    });
    note.on('click', () => {
      const target = mini ?? main;
      target?.show();
      target?.focus();
    });
    note.show();
  }
});

ipcMain.on('desk', (e, state) => e.sender === main?.webContents && wallpaper.set(state));
ipcMain.on('desk-tick', (_e, t) => wallpaper.tick(t));
ipcMain.on('desk-flash', (_e, at) => wallpaper.flash(at));
ipcMain.handle('desk-hello', (e) => wallpaper.hello(e.sender));
ipcMain.on('desk-ready', (e) => wallpaper.ready(e.sender));
ipcMain.on('desk-cannot', (e) => wallpaper.cannotDraw(e.sender));

ipcMain.on('mini-open', openMini);
ipcMain.on('mini-close', () => mini?.close());
ipcMain.on('mini-state', (_e, state) => {
  miniState = state;
  mini?.webContents.send('mini-state', state);
});
ipcMain.handle('mini-hello', () => miniState);
ipcMain.on('mini-command', (_e, name) => main?.webContents.send('mini-command', name));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = mini ?? main;
    if (!win) {
      // Closed a moment ago and still saving: open again instead of ending.
      if (wallpaper) createMain();
      return;
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.on('window-all-closed', finish);
  Menu.setApplicationMenu(null);
  app.whenReady().then(async () => {
    if (!(await findTasks())) return app.quit();
    windowState = readWindowState();
    wallpaper = createWallpaper({ webPreferences, failed: () => main?.webContents.send('desk-failed') });
    createMain();
    screen.on('display-added', tellScreens);
    screen.on('display-removed', tellScreens);
    powerMonitor.on('suspend', () => main?.webContents.send('sleep'));
  });
}
