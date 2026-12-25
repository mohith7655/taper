// Tasks, timing and history. No DOM and no Electron here, so it can be tested with plain Node.

import { defaultRoom, readRoom } from './room.js';

export const COLORS = [
  { id: 'cobalt', name: 'Cobalt', hex: '#4A70C9' },
  { id: 'butter', name: 'Butter', hex: '#EBCF74' },
  { id: 'oxblood', name: 'Oxblood', hex: '#A8364A' },
  { id: 'lilac', name: 'Lilac', hex: '#AD97D3' },
  { id: 'tangerine', name: 'Tangerine', hex: '#E0703A' },
  { id: 'ivory', name: 'Ivory', hex: '#F4EFE2' },
  { id: 'rose', name: 'Rose', hex: '#E596A1' },
];

export const MIN = 60_000;
export const HOUR = 60 * MIN;
const MAX_PLAN = 12 * HOUR;
const MIN_SESSION = 1000;

// One time scale for every candle, so their heights can be compared like the marks on a candle clock.
export function timeScale(tasks) {
  const longest = tasks.reduce((m, t) => Math.max(m, t.planMs), HOUR);
  const step = longest <= HOUR ? 15 * MIN : longest <= 2 * HOUR ? 30 * MIN : longest <= 4 * HOUR ? HOUR : 2 * HOUR;
  return { step, top: Math.ceil(longest / step - 1e-9) * step };
}

// How the candles are drawn: flat, a few close up in 3D, all of them at once in 3D, or in a room with weather outside.
export const LOOKS = ['flat', '3d', 'all', 'room'];

export const colorHex = (id) => (COLORS.find((c) => c.id === id) ?? COLORS[0]).hex;

let counter = 0;
const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// "Read chapter 4, 40 min" -> { title: 'Read chapter 4', planMs: 2400000 }
// Only a duration at the very end counts, so "5 min standup notes" keeps its title.
export function parseQuickAdd(text) {
  const raw = text.trim();
  const re = /(?:^|[\s,]+)(?:for\s+)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?:\s*(\d{1,2})\s*(?:m|min|mins|minutes)?)?|(\d{1,3})\s*(?:m|min|mins|minute|minutes)|(\d{1,3})\s*(?:s|sec|secs|seconds))\s*$/i;
  const m = raw.match(re);
  if (!m) return { title: raw, planMs: null };
  let ms;
  if (m[1] !== undefined) ms = Number(m[1]) * HOUR + Number(m[2] ?? 0) * MIN;
  else if (m[3] !== undefined) ms = Number(m[3]) * MIN;
  else ms = Number(m[4]) * 1000;
  if (!(ms > 0) || ms > MAX_PLAN) return { title: raw, planMs: null };
  return { title: raw.slice(0, m.index).trim(), planMs: Math.round(ms) };
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000 - 1e-6));
  return clockFromSeconds(total);
}

export function formatElapsed(ms) {
  return clockFromSeconds(Math.max(0, Math.floor(ms / 1000 + 1e-6)));
}

function clockFromSeconds(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatDuration(ms) {
  if (ms <= 0) return '0 min';
  if (ms < MIN) return `${Math.max(1, Math.round(ms / 1000))} sec`;
  const mins = Math.round(ms / MIN);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export class Model {
  constructor(data) {
    this.tasks = [];
    this.sessions = [];
    this.settings = { sound: true, dim: false, look: 'all', room: defaultRoom() };
    this.runningId = null;
    this.session = null;
    if (data) this.#load(data);
  }

  #load(data) {
    const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 ? v : d);
    if (Array.isArray(data.tasks)) {
      this.tasks = data.tasks
        .filter((t) => t && typeof t.title === 'string' && t.id)
        .map((t) => ({
          id: String(t.id),
          title: t.title,
          color: COLORS.some((c) => c.id === t.color) ? t.color : COLORS[0].id,
          planMs: num(t.planMs),
          spentMs: num(t.spentMs),
          createdAt: num(t.createdAt),
          doneAt: t.doneAt ? num(t.doneAt, null) : null,
        }));
    }
    if (Array.isArray(data.sessions)) {
      this.sessions = data.sessions
        .filter((s) => s && Number.isFinite(s.start) && num(s.ms) > 0)
        .map((s) => ({ taskId: String(s.taskId), title: String(s.title ?? ''), color: s.color, start: s.start, ms: s.ms }));
    }
    if (data.settings) {
      this.settings.sound = data.settings.sound !== false;
      this.settings.dim = data.settings.dim === true;
      this.settings.room = readRoom(data.settings.room);
      // Before version 3 the room was filled with every candle, whether or not that was chosen.
      if (!(data.version >= 3) && this.settings.room.candles === 'all') this.settings.room.candles = 'three';
      // Lists from before version 2 open once with every candle in view. After that, the choice is kept.
      if (data.version >= 2 && LOOKS.includes(data.settings.look)) this.settings.look = data.settings.look;
    }
  }

  toJSON() {
    return { version: 3, tasks: this.tasks, sessions: this.sessions, settings: this.settings };
  }

  get(id) {
    return this.tasks.find((t) => t.id === id) ?? null;
  }

  get open() {
    return this.tasks.filter((t) => !t.doneAt);
  }

  get running() {
    return this.runningId ? this.get(this.runningId) : null;
  }

  doneOn(now) {
    const key = dayKey(now);
    return this.tasks.filter((t) => t.doneAt && dayKey(t.doneAt) === key).sort((a, b) => b.doneAt - a.doneAt);
  }

  static remaining(t) {
    return Math.max(0, t.planMs - t.spentMs);
  }

  // open-ended | fresh | paused | up (running is known only to the model instance)
  status(t) {
    if (t.doneAt) return 'done';
    if (t.id === this.runningId) return 'running';
    if (t.planMs > 0 && t.spentMs >= t.planMs) return 'up';
    return t.spentMs > 0 ? 'paused' : 'fresh';
  }

  #nextColor() {
    const recent = this.open.slice(-(COLORS.length - 1)).map((t) => t.color);
    const last = this.tasks.at(-1)?.color;
    const free = COLORS.filter((c) => !recent.includes(c.id));
    if (free.length) return free[0].id;
    const i = COLORS.findIndex((c) => c.id === last);
    return COLORS[(i + 1) % COLORS.length].id;
  }

  add(title, planMs, now) {
    const task = {
      id: newId(),
      title: title.trim(),
      color: this.#nextColor(),
      planMs: Math.min(MAX_PLAN, Math.max(0, planMs)),
      spentMs: 0,
      createdAt: now,
      doneAt: null,
    };
    this.tasks.push(task);
    return task;
  }

  rename(id, title) {
    const t = this.get(id);
    const clean = title.trim();
    if (!t || !clean) return false;
    t.title = clean;
    for (const s of this.sessions) if (s.taskId === id) s.title = clean;
    return true;
  }

  recolor(id, color) {
    const t = this.get(id);
    if (!t) return;
    t.color = color;
    for (const s of this.sessions) if (s.taskId === id) s.color = color;
  }

  // Change the plan by a delta. A limited task never drops below one minute of plan.
  extend(id, deltaMs) {
    const t = this.get(id);
    if (!t || !t.planMs) return;
    // Someone asking for 5 more minutes on a finished timer wants 5 minutes from here.
    const base = deltaMs > 0 ? Math.max(t.planMs, t.spentMs) : t.planMs;
    t.planMs = Math.min(MAX_PLAN + t.spentMs, Math.max(MIN, base + deltaMs));
  }

  setPlan(id, planMs) {
    const t = this.get(id);
    if (t) t.planMs = Math.min(MAX_PLAN, Math.max(0, planMs));
  }

  remove(id) {
    const index = this.tasks.findIndex((t) => t.id === id);
    if (index < 0) return null;
    if (this.runningId === id) this.pause();
    const [task] = this.tasks.splice(index, 1);
    return { task, index };
  }

  restore({ task, index }) {
    this.tasks.splice(Math.min(index, this.tasks.length), 0, task);
  }

  // Move an open task to a new place among the open tasks.
  move(id, toIndex) {
    const open = this.open;
    const from = open.findIndex((t) => t.id === id);
    if (from < 0) return;
    const [t] = open.splice(from, 1);
    open.splice(Math.max(0, Math.min(open.length, toIndex)), 0, t);
    this.tasks = [...this.tasks.filter((x) => x.doneAt), ...open];
  }

  start(id, now) {
    const t = this.get(id);
    if (!t || t.doneAt || (t.planMs > 0 && t.spentMs >= t.planMs)) return false;
    if (this.runningId === id) return true;
    this.pause();
    this.runningId = id;
    this.#openSession(t, now);
    return true;
  }

  #openSession(t, now) {
    this.session = { taskId: t.id, title: t.title, color: t.color, start: now, ms: 0 };
    this.sessions.push(this.session);
  }

  #closeSession() {
    if (this.session && this.session.ms < MIN_SESSION) this.sessions = this.sessions.filter((s) => s !== this.session);
    this.session = null;
  }

  pause() {
    this.#closeSession();
    this.runningId = null;
  }

  // Count dt milliseconds towards the running task. Returns the task if its time just ran out.
  tick(dt, now) {
    const t = this.running;
    if (!t || !(dt > 0)) return null;
    const left = t.planMs > 0 ? t.planMs - t.spentMs : Infinity;
    const used = Math.min(dt, left);
    if (dayKey(this.session.start) !== dayKey(now)) {
      this.#closeSession();
      this.#openSession(t, now);
    }
    t.spentMs += used;
    this.session.ms += used;
    if (used >= left) {
      this.pause();
      return t;
    }
    return null;
  }

  complete(id, now) {
    const t = this.get(id);
    if (!t) return;
    if (this.runningId === id) this.pause();
    t.doneAt = now;
  }

  reopen(id) {
    const t = this.get(id);
    if (!t) return;
    t.doneAt = null;
    // Put it back at the end of the open list.
    this.tasks = [...this.tasks.filter((x) => x !== t), t];
  }

  trackedOn(now) {
    const key = dayKey(now);
    return this.sessions.reduce((sum, s) => (dayKey(s.start) === key ? sum + s.ms : sum), 0);
  }

  plannedLeft() {
    return this.open.reduce((sum, t) => sum + Model.remaining(t), 0);
  }

  // Newest day first: [{ key, at, totalMs, rows: [{ taskId, title, color, ms, done }] }]
  history() {
    const days = new Map();
    const row = (at, src) => {
      const key = dayKey(at);
      if (!days.has(key)) days.set(key, { key, at, totalMs: 0, rows: new Map() });
      const day = days.get(key);
      if (!day.rows.has(src.taskId)) day.rows.set(src.taskId, { ...src, ms: 0, done: false });
      return [day, day.rows.get(src.taskId)];
    };
    for (const s of this.sessions) {
      if (s.ms < MIN_SESSION) continue;
      const [day, r] = row(s.start, { taskId: s.taskId, title: s.title, color: s.color });
      r.ms += s.ms;
      day.totalMs += s.ms;
    }
    for (const t of this.tasks) {
      if (!t.doneAt) continue;
      const [, r] = row(t.doneAt, { taskId: t.id, title: t.title, color: t.color });
      r.done = true;
    }
    return [...days.values()]
      .sort((a, b) => (a.key < b.key ? 1 : -1))
      .map((d) => ({ ...d, rows: [...d.rows.values()].sort((a, b) => b.ms - a.ms) }));
  }
}
