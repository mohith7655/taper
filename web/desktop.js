// Stands in for main.js and preload.cjs when Taper runs as a web page.
// Tasks are kept in this browser only. Nothing is sent anywhere.

const KEY = 'taper';
const nothing = () => {};
const hot = window.claude?.hot; // set when Claude shows a new version of the page to someone who has it open

const MIN = 60_000;
const EXAMPLES = [
  // title, colour, minutes planned (0: no limit), minutes used, finished
  ['Biology Ch 1 Cells', 'cobalt', 40, 38, true],
  ['Biology Ch 2 Genetics', 'butter', 45, 45, true],
  ['Biology Ch 3 Evolution', 'oxblood', 50, 18],
  ['Biology Ch 4 Ecology', 'lilac', 40, 0],
  ['Biology Ch 5 Human body', 'tangerine', 55, 0],
  ['Biology Ch 6 Plants', 'ivory', 35, 0],
  ['Spanish Lesson 4 At the market', 'rose', 25, 22, true],
  ['Spanish Lesson 5 Getting around', 'butter', 25, 0],
  ['Spanish Lesson 6 The past tense', 'cobalt', 30, 0],
  ['Spanish Lesson 7 Family stories', 'oxblood', 25, 0],
  ['Water the plants', 'lilac', 10, 6, true],
  ['Reply to the landlord', 'tangerine', 15, 0],
  ['Guitar practice', 'ivory', 0, 0],
  ['Plan dinner for Saturday', 'rose', 20, 0],
  ['Evening walk', 'cobalt', 30, 0],
];

function examples() {
  const now = Date.now();
  const tasks = EXAMPLES.map(([title, color, plan, used, done], i) => ({
    id: `example-${i}`, title, color, planMs: plan * MIN, spentMs: used * MIN, createdAt: now, doneAt: done ? now - (60 - i) * 1000 : null,
  }));
  const sessions = tasks.filter((t) => t.spentMs).map((t) => ({ taskId: t.id, title: t.title, color: t.color, start: now - 1000, ms: t.spentMs }));
  const theme = document.documentElement.dataset.theme;
  const dim = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  return { version: 2, tasks, sessions, settings: { sound: true, dim } };
}

function write(text) {
  try {
    localStorage.setItem(KEY, text);
    return true;
  } catch {
    return false;
  }
}

window.desktop = {
  web: true,
  async load() {
    let text = null;
    try {
      text = localStorage.getItem(KEY);
    } catch {
      // Saving will fail too, and the app says so then.
    }
    try {
      return { data: text ? JSON.parse(text) : examples() };
    } catch {
      write(text) && localStorage.setItem(`${KEY}-unreadable`, text);
      return { data: null, setAside: true };
    }
  },
  save: async (text) => write(text),
  saveNow: write,
  onSeen: (tell) => document.addEventListener('visibilitychange', () => tell(!document.hidden)),
  // Browsers slow down the timers of a page in the background, but not those of a worker.
  beat(run, ms) {
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
      const worker = new Worker(url);
      worker.onmessage = run;
      worker.onerror = () => setInterval(run, ms);
    } catch {
      setInterval(run, ms);
    }
  },
  // What was going on just before a new version of the page came in.
  before: () => new Promise((done) => {
    if (!hot) return done({});
    setTimeout(() => done({}), 1500);
    if (hot.ready) hot.ready((data) => done(data ?? {}));
    else done(hot.data ?? {});
  }),
  remember: (state) => hot?.snapshot?.(state),
  setDusk: nothing,
  setProgress: nothing,
  timesUp: nothing,
  onSleep: nothing,
  sendMiniState: nothing,
  onMiniClosed: nothing,
  onMiniCommand: nothing,
  onScreens: nothing,
  onDeskFailed: nothing,
};
