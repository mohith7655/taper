// Builds the web page in dist/web from the same source as the desktop app. Run with: npm run web
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist', 'web');
const DESKTOP_ONLY = /^(mini\.|desk\.|index\.html$)/;

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'src'), out, { recursive: true, filter: (file) => !DESKTOP_ONLY.test(path.basename(file)) });
fs.cpSync(path.join(root, 'web'), out, { recursive: true });

const ABOUT = 'Taper is a to-do list with a timer where every task is a candle. Type a task with a time, press start, and its candle burns down while you work; finished candles stay as melted stubs. All tasks stand together in a 3D scene grouped by subject, with a day-by-day history of time spent. A room view adds a window with weather and time of day, a wood heater, and rain, thunder, bird and fire sounds. Other names: task timer, focus timer, Pomodoro, time tracker, study planner.';

let html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const change = (from, to) => {
  if (html.split(from).length !== 2) throw new Error(`index.html has changed: expected this once: ${from}`);
  html = html.replace(from, () => to);
};
change('<!doctype html>', '<!DOCTYPE html>');
html = html.replace(/ *<meta http-equiv="Content-Security-Policy".*\r?\n/, '');
change('<title>Taper</title>', `<title>Taper</title>\n  <meta name="claude:search" content="${ABOUT}">\n  <meta name="viewport" content="width=device-width, initial-scale=1">`);
change('<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="web.css">');
change('<script type="module" src="app.js"></script>', '<script src="desktop.js"></script>\n  <script type="module" src="app.js"></script>');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(out);
