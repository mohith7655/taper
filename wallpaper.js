// The room behind the desktop icons: one window for each screen it is shown on.
// The main window owns the tasks and sends what is to be drawn; these windows only draw.

import { app, BrowserWindow, powerMonitor, screen } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = import.meta.dirname;
const HELPER = app.isPackaged ? path.join(process.resourcesPath, 'desk.exe') : path.join(root, 'native', 'desk.exe');

// failed(): Windows did not let us, after a few tries.
export function createWallpaper({ webPreferences, failed }) {
  const windows = new Map(); // screen id -> { win, display, handle, attached, covered }
  let state = null; // what is drawn, or null when it is off
  let helper = null;
  let problems = 0;
  let again = 0;
  let locked = false;

  const send = (channel, value) => {
    for (const { win } of windows.values()) if (!win.isDestroyed()) win.webContents.send(channel, value);
  };

  function startHelper() {
    if (helper) return helper;
    const child = spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    helper = child;
    let rest = '';
    child.stdout.setEncoding('utf8').on('data', (text) => {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) heard(line);
    });
    child.stdin.on('error', () => {}); // it has ended: 'exit' deals with that
    const gone = (why) => {
      if (helper !== child) return;
      helper = null;
      if (state) problem(`helper: ${why}`);
    };
    child.on('error', (err) => gone(err.message));
    child.on('exit', (code) => gone(`ended with ${code}`));
    return child;
  }

  function heard(line) {
    const [what, handle, value] = line.split(' ');
    const w = [...windows.values()].find((x) => x.handle === handle);
    if (!w) return;
    if (what === 'attached') w.attached = true;
    if (what === 'covered') {
      w.covered = value === '1';
      tellSeen(w);
    }
    if (what === 'failed') problem(line);
  }

  // Nothing is drawn while other windows cover the screen or the PC is locked.
  const tellSeen = (w) => !w.win.isDestroyed() && w.win.webContents.send('seen', !w.covered && !locked);

  // Explorer restarted, a screen went away, the helper stopped: build it all again, but not forever.
  function problem(why) {
    console.error('Desktop room:', why);
    if (again || !state) return;
    if (++problems > 4) {
      set(null);
      failed();
      return;
    }
    rebuildSoon(1500 * problems);
  }

  function rebuildSoon(ms) {
    clearTimeout(again);
    again = setTimeout(() => {
      again = 0;
      closeAll();
      if (state) openAll();
    }, ms);
  }

  function wanted() {
    const main = screen.getPrimaryDisplay();
    const others = screen.getAllDisplays().filter((d) => d.id !== main.id);
    if (state.screen === 'both') return [main, ...others];
    return [state.screen === 'second' && others[0] ? others[0] : main];
  }

  function openAll() {
    const displays = wanted();
    for (const [id, { win }] of windows) {
      if (displays.some((d) => d.id === id)) continue;
      windows.delete(id);
      win.destroy();
    }
    for (const d of displays) if (!windows.has(d.id)) open(d);
  }

  function open(display) {
    const win = new BrowserWindow({
      ...display.bounds,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      hasShadow: false,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      show: false,
      opacity: 0, // unseen until it is in its place
      title: 'Taper on the desktop',
      backgroundColor: '#14363A',
      webPreferences,
    });
    const w = { win, display, handle: String(win.getNativeWindowHandle().readBigUInt64LE()), attached: false, covered: false };
    windows.set(display.id, w);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('render-process-gone', (_e, { reason }) => problem(`drawing stopped: ${reason}`));
    win.on('closed', () => {
      if (windows.get(display.id) !== w) return;
      windows.delete(display.id);
      problem('its window was closed');
    });
    win.once('ready-to-show', () => win.showInactive());
    win.loadFile(path.join(root, 'src', 'desk.html'));
  }

  function closeAll() {
    const old = [...windows.values()];
    windows.clear();
    for (const { win } of old) if (!win.isDestroyed()) win.destroy();
  }

  function set(next) {
    const before = state;
    state = next;
    if (!state) {
      clearTimeout(again);
      again = 0;
      closeAll();
      helper?.stdin.end(); // and it ends
      helper = null;
      return;
    }
    if (!before) problems = 0;
    if (!before || before.screen !== state.screen) openAll();
    send('desk', state);
  }

  const find = (contents) => [...windows.values()].find((w) => !w.win.isDestroyed() && w.win.webContents === contents);

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, (_e, _display, changes) => {
      // The taskbar moving or hiding makes no difference.
      if (state && !(changes?.length && changes.every((c) => c === 'workArea'))) rebuildSoon(1200);
    });
  }
  powerMonitor.on('lock-screen', () => ((locked = true), windows.forEach(tellSeen)));
  powerMonitor.on('unlock-screen', () => ((locked = false), windows.forEach(tellSeen)));

  return {
    set,
    tick: (t) => send('desk-tick', t),
    flash: (at) => send('desk-flash', at),
    // A page that has loaded asks for what it should draw.
    hello: (contents) => (find(contents) ? state : null),
    // Its first picture is drawn: move it behind the icons.
    ready(contents) {
      const w = find(contents);
      if (!w || w.attached) return;
      const { x, y, width, height } = screen.dipToScreenRect(null, w.display.bounds); // the whole screen, also behind the taskbar
      startHelper().stdin.write(`attach ${w.handle} ${x} ${y} ${width} ${height}\n`);
    },
    cannotDraw(contents) {
      if (!find(contents)) return;
      set(null);
      failed();
    },
    windows: () => [...windows.values()],
  };
}
