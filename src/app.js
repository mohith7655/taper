import { Model, COLORS, MIN, HOUR, colorHex, parseQuickAdd, formatClock, formatElapsed, formatDuration, timeScale, dayKey } from './model.js';
import { createCandle, installPaint, CUP } from './candle.js';
import { createStage } from './stage.js';
import { setClock } from './clock.js';
import { icon } from './icons.js';
import { ring } from './bell.js';
import { airAt, hourOf } from './room.js';
import { createControls } from './controls.js';
import { createSounds } from './sounds.js';

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const TICK = 200;
// A gap this long between ticks means the PC was asleep, so that time is not work.
const ASLEEP = desktop.web ? 90_000 : 30_000; // a browser may slow a hidden page down to one tick a minute
const STUB = 9; // what is left of a finished candle, in pixels
const TABLE_INSET = 24; // candles stand this far up from the bottom of the wall
const CHIPS = [[10 * MIN, '10 min'], [25 * MIN, '25 min'], [45 * MIN, '45 min'], [HOUR, '1 h'], [0, 'No limit']];

let model;
let stage = null; // the 3D views, or null when this PC cannot draw them
let controls = null;
let screens = 1; // how many the PC has
const sounds = createSounds();
let canSave = true;
let selectedId = null;
let editingId = null;
let view = 'todo';
let miniOpen = false;
let typedPlan = null; // a duration typed into the new-task field
let chosenPlan = 25 * MIN;

/* Small helpers */

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k.startsWith('aria-') || k === 'role') el.setAttribute(k, v);
    else el[k] = v;
  }
  el.append(...children);
  return el;
}

const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const isDark = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 < 140;
};

/* Saving */

let saveTimer = 0;
let saveWarned = false;

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

async function save() {
  clearTimeout(saveTimer);
  if (!canSave) return;
  const ok = await desktop.save(JSON.stringify(model));
  if (ok) saveWarned = false;
  else if (!saveWarned) {
    saveWarned = true;
    toast(desktop.web ? "This browser isn't letting Taper save, so your tasks will be gone when you close the page." : "Your last change isn't saved. Check that the drive with your tasks is connected.");
  }
}

/* Messages */

let toastTimer = 0;

function toast(text, action, run) {
  $('toast-text').textContent = text;
  const btn = $('toast-action');
  btn.hidden = !action;
  btn.textContent = action ?? '';
  btn.onclick = () => {
    $('toast').hidden = true;
    run?.();
  };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), action ? 8000 : 7000);
}

/* Actions */

const selected = () => model.get(selectedId);

function select(id) {
  selectedId = id;
  if (editingId !== id) editingId = null;
  render();
}

function snuff(id) {
  if (look() === 'flat') candles.get(id)?.art.smoke();
  else stage.smoke(id);
}

// The control panel always shows the room it is about.
const look = () => (!stage ? 'flat' : view === 'controls' ? 'room' : model.settings.look);

function setLook(name) {
  if (look() === name) stage?.resetView();
  else if (view === 'controls') view = 'todo';
  model.settings.look = name;
  changed();
}

// Picking a candle also brings its task into view in the list.
function selectFromStage(id) {
  select(id);
  rows.get(id)?.li.scrollIntoView({ block: 'nearest' });
}

function startTask(id) {
  const before = model.runningId;
  if (!model.start(id, Date.now())) return;
  if (before && before !== id) snuff(before);
  lastTick = performance.now();
  selectedId = id;
  if (stage && model.settings.room.play) model.settings.look = 'room';
  changed();
}

function pauseTask() {
  const id = model.runningId;
  if (!id) return;
  advance();
  if (model.runningId === id) {
    model.pause();
    snuff(id);
  }
  changed();
}

function toggleTask(id) {
  const t = model.get(id);
  if (!t || t.doneAt) return;
  if (model.runningId === id) pauseTask();
  else startTask(id);
}

function completeTask(id) {
  if (model.runningId === id) {
    advance();
    snuff(id);
  }
  const open = model.open;
  const at = open.findIndex((t) => t.id === id);
  model.complete(id, Date.now());
  if (editingId === id) editingId = null;
  if (selectedId === id) selectedId = (open[at + 1] ?? open[at - 1])?.id ?? null;
  changed();
}

function addTime(id, ms) {
  const wasUp = model.status(model.get(id)) === 'up';
  model.extend(id, ms);
  if (wasUp) startTask(id);
  else changed();
}

function deleteTask(id) {
  const gone = model.remove(id);
  if (!gone) return;
  if (selectedId === id) selectedId = model.open[Math.min(gone.index, model.open.length - 1)]?.id ?? null;
  editingId = null;
  changed();
  toast(`Deleted "${gone.task.title}"`, 'Undo', () => {
    model.restore(gone);
    selectedId = id;
    changed();
  });
}

function changed() {
  saveSoon();
  render();
}

/* Timing: count real elapsed time, never the number of ticks */

let lastTick = performance.now();
let lastSave = 0;
let today = dayKey(Date.now());

function advance() {
  const now = performance.now();
  const dt = now - lastTick;
  lastTick = now;
  if (!model.runningId) return;
  if (dt > ASLEEP) {
    sleepPause();
    return;
  }
  const finished = model.tick(dt, Date.now());
  if (finished) timeUp(finished);
}

function sleepPause() {
  const t = model.running;
  if (!t) return;
  model.pause();
  changed();
  toast(`Paused "${t.title}" while your ${desktop.web ? 'device' : 'PC'} was asleep.`);
}

function timeUp(t) {
  selectedId = t.id;
  snuff(t.id);
  if (model.settings.sound) ring();
  changed();
  desktop.timesUp(t.title);
}

const beat = desktop.beat ?? setInterval;
beat(() => {
  if (!model) return;
  const wasRunning = model.runningId;
  advance();
  if (wasRunning && model.runningId) {
    renderLive();
    if (performance.now() - lastSave > 10_000) {
      lastSave = performance.now();
      save();
    }
  }
  const key = dayKey(Date.now());
  if (key !== today) {
    today = key;
    render();
  }
}, TICK);

// Keep the finish time in the summary honest while nothing is running.
setInterval(() => model && renderSummary(), 15_000);
// The light and the sounds of the room follow the clock.
setInterval(() => model && model.settings.room.hour === null && render(), 60_000);

/* Drawing */

function timeLabel(t) {
  switch (model.status(t)) {
    case 'done': return t.spentMs < 1000 ? 'Done' : `Done, ${spentLabel(t)}`;
    case 'up': return "Time's up";
    case 'running': return t.planMs ? formatClock(Model.remaining(t)) : formatElapsed(t.spentMs);
    case 'paused': return t.planMs ? `${formatClock(Model.remaining(t))} left` : `${formatElapsed(t.spentMs)} so far`;
    default: return t.planMs ? formatDuration(t.planMs) : 'No limit';
  }
}

function render() {
  if (!model.get(selectedId) || model.get(selectedId).doneAt) selectedId = model.runningId ?? model.open[0]?.id ?? null;
  const lit = !!model.runningId;
  // In the room the hour decides how dark it is, elsewhere whether a candle burns.
  const dusk = model.settings.dim || (look() === 'room' ? airAt(roomHour(), model.settings.room.weather).night > 0.5 : lit);
  if (document.documentElement.classList.contains('dusk') !== dusk) {
    document.documentElement.classList.toggle('dusk', dusk);
    desktop.setDusk(dusk);
  }
  $('wall').classList.toggle('lit', lit);
  document.documentElement.classList.toggle('in-room', look() === 'room');
  $('todo').hidden = view !== 'todo';
  $('history').hidden = view !== 'history';
  $('view-todo').setAttribute('aria-pressed', view === 'todo');
  $('view-history').setAttribute('aria-pressed', view === 'history');
  $('controls').hidden = view !== 'controls';
  $('view-controls').setAttribute('aria-pressed', view === 'controls');
  renderTools();
  renderSummary();
  renderTasks();
  renderDone();
  $('examples').hidden = !model.tasks.some((t) => isExample(t.id));
  if (view === 'history') renderHistory();
  renderCandles();
  renderFocus();
  renderOutside();
  renderRoom();
}

function renderLive() {
  const t = model.running;
  const row = rows.get(t.id);
  if (row) setText(row.left, timeLabel(t));
  renderSummary();
  if (look() === 'flat') layoutCandles();
  else renderCandles();
  renderFocus();
  renderOutside();
  if (model.settings.room.desktop) desktop.deskTick({ id: t.id, spentMs: t.spentMs });
}

function renderTools() {
  const { sound, dim } = model.settings;
  const set = (id, name, label, pressed) => {
    const el = $(id);
    if (el.dataset.icon !== name) {
      el.dataset.icon = name;
      el.innerHTML = icon(name);
    }
    el.title = label;
    el.setAttribute('aria-label', label);
    if (pressed !== undefined) el.setAttribute('aria-pressed', pressed);
  };
  set('tool-sound', sound ? 'soundOn' : 'soundOff', sound ? 'Turn the bell off' : 'Turn the bell on');
  set('tool-dim', 'dim', 'Keep the room dim', dim);
  set('tool-mini', 'mini', 'Mini window, always on top (Ctrl+M)');
  $('looks').hidden = !stage;
  for (const b of $('looks').children) b.setAttribute('aria-pressed', b.dataset.look === look());
}

// Only promise a finish time that is close enough to mean something.
function finishText(now, left) {
  const end = now + left;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dayKey(end) === dayKey(now)) return `. You'd finish at ${timeOfDay.format(end)}`;
  if (dayKey(end) === dayKey(tomorrow.getTime()) && left < 12 * HOUR) return `. You'd finish at ${timeOfDay.format(end)} tomorrow`;
  return '';
}

function renderSummary() {
  const now = Date.now();
  setText($('date'), longDate.format(now));
  const open = model.open;
  const lines = [];
  if (open.length) {
    let line = open.length === 1 ? '1 task' : `${open.length} tasks`;
    const left = model.plannedLeft();
    if (left > 0) line += `, ${formatDuration(left)} left${finishText(now, left)}`;
    lines.push(`${line}.`);
  } else {
    lines.push(model.doneOn(now).length ? 'Everything is done.' : 'Nothing planned yet.');
  }
  const tracked = model.trackedOn(now);
  if (tracked >= 1000) lines.push(`${formatDuration(tracked)} tracked today.`);
  setText($('summary'), lines.join('\n'));
}

/* Task list */

const rows = new Map();

function buildRow(id) {
  const tick = h('button', { type: 'button', class: 'tick', onclick: () => completeTask(id) }, h('i', { html: icon('check') }));
  const name = h('button', { type: 'button', class: 'name', onclick: () => select(id), ondblclick: () => openEditor(id) }, h('span'));
  name.dataset.space = id;
  const left = h('span', { class: 'left' });
  const edit = h('button', { type: 'button', class: 'icon-btn edit', html: icon('edit'), title: 'Edit', onclick: () => (editingId === id ? closeEditor() : openEditor(id)) });
  const go = h('button', { type: 'button', class: 'icon-btn go', onclick: () => (model.status(model.get(id)) === 'up' ? addTime(id, 5 * MIN) : toggleTask(id)) });
  const li = h('li', { class: 'task', draggable: true }, h('div', { class: 'row' }, tick, name, left, edit, go));
  li.addEventListener('dragstart', (e) => {
    dragId = id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', model.get(id)?.title ?? '');
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => {
    dragId = null;
    li.classList.remove('dragging');
    clearDrop();
  });
  li.addEventListener('dragover', (e) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    clearDrop();
    li.classList.add(isAfter(e, li) ? 'drop-after' : 'drop-before');
  });
  li.addEventListener('drop', (e) => {
    if (!dragId || dragId === id) return;
    e.preventDefault();
    const others = model.open.filter((t) => t.id !== dragId);
    model.move(dragId, others.findIndex((t) => t.id === id) + (isAfter(e, li) ? 1 : 0));
    changed();
  });
  li.addEventListener('keydown', (e) => {
    if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const focused = document.activeElement;
    model.move(id, model.open.findIndex((t) => t.id === id) + (e.key === 'ArrowUp' ? -1 : 1));
    changed();
    focused.focus();
  });
  return { li, tick, name, left, edit, go, editor: null, goIcon: '' };
}

let dragId = null;
const isAfter = (e, li) => {
  const b = li.getBoundingClientRect();
  return e.clientY > b.top + b.height / 2;
};
const clearDrop = () => document.querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));

function renderTasks() {
  const list = $('tasks');
  const open = model.open;
  const keep = new Set(open.map((t) => t.id));
  for (const [id, row] of rows) {
    if (keep.has(id)) continue;
    row.li.remove();
    rows.delete(id);
  }
  open.forEach((t, i) => {
    let row = rows.get(t.id);
    if (!row) rows.set(t.id, (row = buildRow(t.id)));
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
    const status = model.status(t);
    row.li.className = `task ${status}${t.id === selectedId ? ' selected' : ''}`;
    row.li.style.setProperty('--wax', colorHex(t.color));
    setText(row.name.firstChild, t.title);
    row.name.title = t.title.length > 60 ? t.title : '';
    row.name.setAttribute('aria-current', t.id === selectedId);
    setText(row.left, timeLabel(t));
    row.tick.title = 'Mark done';
    row.tick.setAttribute('aria-label', `Mark "${t.title}" done`);
    row.edit.setAttribute('aria-label', `Edit "${t.title}"`);
    row.edit.setAttribute('aria-expanded', t.id === editingId);
    const [goIcon, goLabel] = status === 'running' ? ['pause', 'Pause'] : status === 'up' ? ['plus', 'Add 5 min'] : ['play', status === 'paused' ? 'Resume' : 'Start'];
    if (row.goIcon !== goIcon) {
      row.goIcon = goIcon;
      row.go.innerHTML = icon(goIcon);
    }
    row.go.title = goLabel;
    row.go.setAttribute('aria-label', `${goLabel}: ${t.title}`);
    if (t.id === editingId) {
      if (!row.editor) {
        row.editor = buildEditor(t.id);
        row.li.append(row.editor.el);
      }
      row.li.draggable = false; // so text in the field can be selected with the mouse
      row.editor.update(t);
    } else if (row.editor) {
      row.editor.el.remove();
      row.editor = null;
      row.li.draggable = true;
    }
  });
}

function openEditor(id) {
  editingId = id;
  selectedId = id;
  render();
  const input = rows.get(id).editor.name;
  input.focus();
  input.select();
  rows.get(id).li.scrollIntoView({ block: 'nearest' });
}

function closeEditor() {
  const id = editingId;
  editingId = null;
  render();
  rows.get(id)?.edit.focus();
}

function buildEditor(id) {
  const name = h('input', { type: 'text', maxLength: 200, 'aria-label': 'Task name', value: model.get(id).title });
  name.addEventListener('input', () => {
    if (model.rename(id, name.value)) changed();
  });
  name.addEventListener('blur', () => {
    if (!name.value.trim()) name.value = model.get(id)?.title ?? '';
  });
  name.addEventListener('keydown', (e) => e.key === 'Enter' && closeEditor());
  const plan = h('output', {});
  const step = (delta) => () => {
    advance();
    model.extend(id, delta);
    changed();
  };
  const less = h('button', { type: 'button', class: 'small', textContent: '−5 min', onclick: step(-5 * MIN) });
  const more = h('button', { type: 'button', class: 'small', textContent: '+5 min', onclick: step(5 * MIN) });
  const limit = h('button', {
    type: 'button',
    class: 'small',
    onclick: () => {
      advance();
      const t = model.get(id);
      // Turning a limit back on leaves a full 25 minutes to work with.
      model.setPlan(id, t.planMs ? 0 : t.spentMs + 25 * MIN);
      changed();
    },
  });
  const swatches = COLORS.map((c) => {
    const b = h('button', { type: 'button', title: c.name, 'aria-label': c.name, onclick: () => (model.recolor(id, c.id), changed()) });
    b.style.setProperty('--wax', c.hex);
    return b;
  });
  const el = h('div', { class: 'editor' },
    name,
    h('div', { class: 'stepper' }, less, plan, more, limit),
    h('div', { class: 'swatches', role: 'group', 'aria-label': 'Candle colour' }, ...swatches),
    h('div', { class: 'editor-end' },
      h('button', { type: 'button', class: 'small', textContent: 'Close', onclick: closeEditor }),
      h('button', { type: 'button', class: 'small', textContent: 'Delete task', onclick: () => deleteTask(id) })));
  return {
    el,
    name,
    update(t) {
      setText(plan, t.planMs ? formatDuration(t.planMs) : 'No limit');
      less.hidden = more.hidden = !t.planMs;
      setText(limit, t.planMs ? 'Remove limit' : 'Set a limit');
      COLORS.forEach((c, i) => swatches[i].setAttribute('aria-pressed', c.id === t.color));
    },
  };
}

const spentLabel = (t) => {
  if (t.spentMs < 1000) return 'Not timed';
  return t.planMs ? `${formatDuration(t.spentMs)} of ${formatDuration(t.planMs)}` : formatDuration(t.spentMs);
};

function renderDone() {
  const done = model.doneOn(Date.now());
  $('done-block').hidden = !done.length;
  $('done').replaceChildren(...done.map((t) => {
    const hex = colorHex(t.color);
    const tick = h('button', {
      type: 'button',
      class: `tick${isDark(hex) ? ' dark' : ''}`,
      title: 'Move back to your list',
      'aria-label': `Move "${t.title}" back to your list`,
      onclick: () => {
        model.reopen(t.id);
        selectedId = t.id;
        changed();
      },
    }, h('i', { html: icon('check') }));
    const li = h('li', {}, tick, h('span', { class: 'title', textContent: t.title }), h('span', { class: 'left', textContent: spentLabel(t) }));
    li.style.setProperty('--wax', hex);
    return li;
  }));
}

function renderHistory() {
  const days = model.history();
  const now = Date.now();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const dayName = (d) => (d.key === dayKey(now) ? 'Today' : d.key === dayKey(yesterday.getTime()) ? 'Yesterday' : longDate.format(d.at));
  $('history-days').replaceChildren(...(days.length
    ? days.map((d) => h('section', { class: 'day' },
      h('header', {}, h('h2', { textContent: dayName(d) }), h('span', { textContent: d.totalMs ? formatDuration(d.totalMs) : '' })),
      h('ul', {}, ...d.rows.map((r) => {
        const dot = h('span', { class: 'dot' });
        dot.style.setProperty('--wax', colorHex(r.color));
        const time = r.ms ? formatDuration(r.ms) : 'Not timed';
        return h('li', {}, dot, h('span', { class: 'title', textContent: r.title }), h('span', { class: 'left', textContent: r.done ? `${time}, done` : time }));
      }))))
    : [h('p', { class: 'blank', textContent: 'Time you track is kept here, day by day. Start a task to add the first entry.' })]));
}

/* Candles */

const candles = new Map(); // id -> { el, art, h, target, full }
let frame = 0;

function buildCandle(id) {
  const art = createCandle(id);
  const el = h('button', { type: 'button', class: 'candle new', onclick: () => !model.get(id).doneAt && select(id), ondblclick: () => toggleTask(id) });
  el.dataset.space = id;
  el.append(art.svg);
  $('candles').append(el);
  return { el, art, h: 0, target: 0, full: 1 };
}

function renderCandles() {
  stage?.render(model, { look: look(), chosenId: selectedId, dusk: !!model.runningId || model.settings.dim, room: roomNow() });
  if (look() !== 'flat') return;
  const keep = new Set(model.tasks.map((t) => t.id));
  for (const [id, c] of candles) {
    if (keep.has(id)) continue;
    candles.delete(id);
    c.el.classList.add('leaving');
    c.el.classList.remove('burning', 'selected');
    c.el.tabIndex = -1;
    setTimeout(() => c.el.remove(), reduceMotion.matches ? 0 : 1300);
  }
  for (const t of model.tasks) if (!candles.has(t.id)) candles.set(t.id, buildCandle(t.id));
  layoutCandles();
}

function layoutCandles() {
  if (look() !== 'flat') return stage.resize();
  const wall = $('wall');
  const width = wall.clientWidth;
  const height = wall.clientHeight;
  if (!width || !height) return;
  const all = model.tasks;

  const { top, step } = timeScale(model.open);
  const base = TABLE_INSET + CUP;
  const room = Math.max(40, height - base - (height < 320 ? 72 : 106));
  const px = (ms) => (ms / top) * room;
  drawScale(top, step, px, base);
  $('scale').hidden = height < 150;

  const gutter = 92;
  const avail = width - gutter - 30;
  const fits = Math.max(1, Math.floor(avail / 32));
  // When they do not all fit, show the ones around the chosen candle.
  const at = Math.max(0, all.findIndex((t) => t.id === selectedId));
  const from = Math.max(0, Math.min(all.length - fits, at - Math.floor(fits / 3)));
  const shown = all.slice(from, from + fits);
  $('more').hidden = shown.length === all.length;
  setText($('more'), `and ${all.length - shown.length} more`);

  const slot = Math.min(96, avail / Math.max(1, shown.length));
  const k = Math.min(1, Math.max(0.5, slot / 64));
  const startX = gutter + (avail - slot * (shown.length - 1)) / 2;
  const litIndex = shown.findIndex((t) => t.id === model.runningId);
  const litX = startX + slot * litIndex;

  for (const t of all) {
    const c = candles.get(t.id);
    const i = shown.indexOf(t);
    c.el.hidden = i < 0;
    if (i < 0) continue;
    const x = startX + slot * i;
    const status = model.status(t);
    c.el.className = `candle${c.el.classList.contains('new') ? ' new' : ''}${status === 'running' ? ' burning' : ''}${t.id === selectedId ? ' selected' : ''}${t.doneAt ? ' finished' : ''}`;
    c.el.style.setProperty('--x', `${Math.round(x * 10) / 10}px`);
    c.el.style.setProperty('--slot', `${Math.min(64, slot)}px`);
    c.el.style.setProperty('--k', k);
    c.el.style.setProperty('--near', litIndex < 0 ? 0 : Math.max(0, 1 - Math.abs(x - litX) / 340).toFixed(2));
    const label = `${t.title}, ${timeLabel(t)}`;
    if (c.el.title !== label) c.el.title = label;
    c.el.setAttribute('aria-label', label);
    c.full = px(t.planMs) / k;
    c.target = t.doneAt ? STUB : t.planMs ? Math.max(3, px(Model.remaining(t)) / k) : 0;
    c.k = k;
    c.x = x;
    c.task = t;
  }
  if (reduceMotion.matches) for (const c of candles.values()) c.h = c.target;
  settle();
}

// Ease each candle towards its true height, then stop.
function settle() {
  cancelAnimationFrame(frame);
  let moving = false;
  for (const c of candles.values()) {
    if (!c.task) continue;
    const gap = c.target - c.h;
    if (Math.abs(gap) < 0.4) c.h = c.target;
    else {
      c.h += gap * 0.14;
      moving = true;
    }
    const t = c.task;
    const wick = c.art.draw({ h: c.h, full: Math.max(c.full, c.h), color: colorHex(t.color), burned: t.doneAt || t.spentMs > 0 || t.id === model.runningId, openEnded: !t.planMs });
    c.el.style.height = `${Math.max(56, (wick + 14) * c.k)}px`;
    if (t.id === model.runningId) {
      const y = $('wall').clientHeight - TABLE_INSET - (wick + 20) * c.k;
      $('halo').style.transform = `translate(${c.x}px, ${y}px)`;
      $('pool').style.transform = `translateX(${c.x}px)`;
    }
  }
  if (moving) frame = requestAnimationFrame(settle);
  requestAnimationFrame(() => document.querySelectorAll('.candle.new').forEach((el) => el.classList.remove('new')));
}

let scaleKey = '';
function drawScale(top, step, px, base) {
  const key = `${top}|${step}|${px(top).toFixed(1)}`;
  if (key === scaleKey) return;
  scaleKey = key;
  const lines = [];
  if (px(step) < 24) step = top; // too tight for every mark: keep the top one
  for (let ms = step; ms <= top; ms += step) {
    const line = h('div', {}, h('span', { textContent: formatDuration(ms) }));
    line.style.bottom = `${base + px(ms)}px`;
    lines.push(line);
  }
  $('scale').replaceChildren(...lines);
}

/* The room: its light, its sounds and its copy on the desktop */

const roomHour = () => hourOf(model.settings.room, Date.now());

function roomNow() {
  const { weather, heater, candles: many } = model.settings.room;
  return { hour: roomHour(), weather, heater, candles: many };
}

let deskOn = false;

function renderRoom() {
  const { room } = model.settings;
  if (view === 'controls') controls.render(room, screens);
  sounds.set(room, roomHour());
  storm();
  if (!stage || desktop.web || (!room.desktop && !deskOn)) return;
  deskOn = room.desktop;
  desktop.desk(deskOn ? { screen: room.screen, timer: room.timer, room: roomNow(), tasks: model.tasks, runningId: model.runningId, chosenId: selectedId } : null);
}

// A storm: lightning now and then, and its thunder a little later. The closer it is, the brighter and sooner.
let strike = 0;

function storm() {
  const { room } = model.settings;
  const on = room.weather === 'storm' && (look() === 'room' || room.desktop || room.sound);
  if (!on) {
    clearTimeout(strike);
    strike = 0;
  } else if (!strike) strike = setTimeout(lightning, 1500 + Math.random() * 3500);
}

function lightning() {
  const near = Math.random();
  const at = [(Math.random() * 2 - 1) * 1.2, 0.35 + 0.65 * near];
  if (!reduceMotion.matches) {
    if (look() === 'room') stage.flash(...at);
    if (deskOn) desktop.deskFlash(at);
  }
  sounds.thunder(0.25 + (1 - near) * 3.2, near);
  strike = setTimeout(lightning, 6000 + Math.random() * 16_000);
}

/* The timer on the table front */

function focusNote(t) {
  const status = model.status(t);
  if (!t.planMs) return status === 'fresh' ? 'No limit. Counts up from zero.' : status === 'paused' ? 'Paused. No limit.' : 'No limit.';
  if (status === 'fresh') return `Ready for ${formatDuration(t.planMs)}.`;
  if (status === 'up') return `${formatDuration(t.spentMs)} used.`;
  const used = `${formatDuration(t.spentMs)} of ${formatDuration(t.planMs)} used`;
  return status === 'paused' ? `Paused. ${used}.` : `${used}. Ends at ${timeOfDay.format(Date.now() + Model.remaining(t))}.`;
}

function renderFocus() {
  const t = selected();
  $('focus').hidden = !t;
  $('empty').hidden = !!t;
  $('bare').hidden = !!t;
  if (!t) {
    const finished = model.doneOn(Date.now()).length > 0;
    setText($('empty-title'), finished ? 'All done for now' : 'Nothing on the table yet');
    setText($('empty-text'), finished
      ? 'Add another task whenever you are ready.'
      : 'Add a task with a time and it becomes a candle. Start it, and the candle burns down while you work.');
    return;
  }
  const status = model.status(t);
  setText($('focus-title'), t.title);
  if (status === 'up') setClock($('focus-clock'), "Time's up", true);
  else setClock($('focus-clock'), t.planMs ? formatClock(Model.remaining(t)) : formatElapsed(t.spentMs));
  setText($('focus-note'), focusNote(t));
  setText($('act-toggle'), { running: 'Pause', paused: 'Resume', up: 'Mark done', fresh: 'Start' }[status]);
  $('act-done').hidden = status === 'up';
  $('act-more').hidden = !t.planMs;
}

/* Window title, taskbar and mini window */

let lastOutside = '';

function renderOutside() {
  const run = model.running;
  const t = run ?? selected();
  const status = t ? model.status(t) : 'none';
  const clock = t && (status === 'up' ? "Time's up" : t.planMs ? formatClock(Model.remaining(t)) : formatElapsed(t.spentMs));
  const key = `${t?.id}|${status}|${clock}|${t?.title}|${t?.color}|${t?.planMs}|${miniOpen}`;
  if (key === lastOutside) return;
  lastOutside = key;
  document.title = run ? `${clock} ${t.title}` : 'Taper';
  if (t?.planMs && (status === 'running' || status === 'paused' || status === 'up')) {
    desktop.setProgress(Math.min(1, t.spentMs / t.planMs), status === 'running' ? 'normal' : status === 'up' ? 'error' : 'paused');
  } else if (status === 'running') desktop.setProgress(2, 'indeterminate');
  else desktop.setProgress(-1, 'none');
  desktop.sendMiniState(t ? { title: t.title, color: colorHex(t.color), clock, status, openEnded: !t.planMs, left: t.planMs ? Model.remaining(t) / t.planMs : 1, dusk: !!run || model.settings.dim } : null);
}

function openMini() {
  if (desktop.web) return;
  miniOpen = true;
  renderOutside();
  desktop.openMini();
}

/* New task form */

function renderChips() {
  const list = CHIPS.map(([ms, label]) => ({ ms, label }));
  if (typedPlan !== null && !list.some((c) => c.ms === typedPlan)) list.splice(-1, 0, { ms: typedPlan, label: formatDuration(typedPlan) });
  const active = typedPlan ?? chosenPlan;
  const box = $('add-chips');
  const key = list.map((c) => c.ms).join();
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.querySelectorAll('label').forEach((el) => el.remove());
    box.append(...list.map((c) => h('label', {}, h('input', { type: 'radio', name: 'plan', value: String(c.ms) }), h('span', { textContent: c.label }))));
  }
  for (const input of box.querySelectorAll('input')) input.checked = Number(input.value) === active;
}

$('add-title').addEventListener('input', () => {
  typedPlan = parseQuickAdd($('add-title').value).planMs;
  renderChips();
});

$('add-chips').addEventListener('change', (e) => {
  const ms = Number(e.target.value);
  // Picking a time by hand beats one that was typed, so take the typed one out of the text.
  if (typedPlan !== null && ms !== typedPlan) {
    $('add-title').value = parseQuickAdd($('add-title').value).title;
    typedPlan = null;
  }
  if (typedPlan === null) chosenPlan = ms;
  renderChips();
});

$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  const { title, planMs } = parseQuickAdd($('add-title').value);
  if (!title) {
    $('add-title').focus();
    if (planMs !== null) toast('Give the task a name as well as a time.');
    return;
  }
  const t = model.add(title, planMs ?? chosenPlan, Date.now());
  $('add-title').value = '';
  typedPlan = null;
  renderChips();
  if (!model.runningId) selectedId = t.id;
  changed();
  rows.get(t.id).li.scrollIntoView({ block: 'nearest' });
  $('add-title').focus();
});

/* Buttons and keys */

$('act-toggle').addEventListener('click', () => {
  const t = selected();
  if (t) model.status(t) === 'up' ? completeTask(t.id) : toggleTask(t.id);
});
$('act-done').addEventListener('click', () => selectedId && completeTask(selectedId));
$('act-more').addEventListener('click', () => selectedId && (advance(), addTime(selectedId, 5 * MIN)));
$('view-todo').addEventListener('click', () => ((view = 'todo'), render()));
$('view-history').addEventListener('click', () => ((view = 'history'), render()));
$('view-controls').addEventListener('click', () => ((view = 'controls'), render()));
$('tool-sound').addEventListener('click', () => {
  model.settings.sound = !model.settings.sound;
  if (model.settings.sound) ring();
  changed();
});
$('tool-dim').addEventListener('click', () => {
  model.settings.dim = !model.settings.dim;
  changed();
});
$('tool-mini').addEventListener('click', openMini);
$('looks').addEventListener('click', (e) => e.target.dataset.look && setLook(e.target.dataset.look));
$('more').addEventListener('click', () => stage && setLook('all'));

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    view = 'todo';
    render();
    $('add-title').focus();
  } else if (e.ctrlKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    openMini();
  } else if (e.key === 'Escape' && editingId) {
    closeEditor();
  } else if (e.key === ' ' && !e.repeat) {
    // Space starts or pauses the task in hand, unless a field or another button wants it.
    const at = document.activeElement;
    const id = at?.dataset?.space ?? (at === document.body ? selectedId : null);
    if (!id) return;
    e.preventDefault();
    toggleTask(id);
  }
});

desktop.onSleep(() => {
  advance();
  sleepPause();
});
desktop.onSeen((seen) => stage?.seen(seen));
desktop.onScreens((count) => {
  screens = count;
  if (model) render();
});
desktop.onDeskFailed(() => {
  model.settings.room.desktop = false;
  changed();
  toast("Windows didn't let Taper draw behind your icons, so the room is off the desktop again.");
});
desktop.onMiniClosed(() => {
  miniOpen = false;
  render();
});
desktop.onMiniCommand((name) => {
  const t = model.running ?? selected();
  if (!t) return;
  if (name === 'toggle') toggleTask(t.id);
  if (name === 'done') completeTask(t.id);
  if (name === 'more') addTime(t.id, 5 * MIN);
});

const leave = () => {
  if (!model || !canSave) return;
  advance();
  model.pause();
  desktop.saveNow(JSON.stringify(model));
};
window.addEventListener('beforeunload', leave);
if (desktop.web) {
  window.addEventListener('pagehide', leave); // phones often skip beforeunload
  window.addEventListener('pageshow', (e) => e.persisted && render());
}

/* The web page starts with a few example tasks */

const isExample = (id) => id.startsWith('example-');
$('clear-examples').addEventListener('click', () => {
  if (model.runningId && isExample(model.runningId)) pauseTask();
  for (const t of model.tasks.filter((x) => isExample(x.id))) model.remove(t.id);
  model.sessions = model.sessions.filter((s) => !isExample(s.taskId));
  editingId = null;
  changed();
  $('add-title').focus();
});

/* Start */

const { data, setAside, failed } = await desktop.load();
model = new Model(data);
$('kept').hidden = !desktop.web;
canSave = !failed;
installPaint();
const holder = createCandle('holder'); // stands empty until there is a task
holder.draw({ h: 0, full: 1, color: 'transparent', burned: true, openEnded: false });
$('bare').append(holder.svg);
renderChips();
stage = createStage($('wall'), { choose: selectFromStage, toggle: toggleTask, timeOf: timeLabel });
$('more').disabled = !stage;
controls = createControls($('controls-list'), { changed, can: { desktop: !!stage && !desktop.web, room: !!stage } });
new ResizeObserver(() => layoutCandles()).observe($('wall'));
render();
if (failed) toast("Your tasks couldn't be read, so nothing will be saved this time. Check the drive, then close and reopen Taper.");
else if (setAside && desktop.web) toast('Your saved tasks were damaged, so Taper started a new list.');
else if (setAside) toast(`Your task file was damaged. Taper started a new one and kept the old file at ${setAside}`);
if (!model.open.length) $('add-title').focus();

// A new version of the web page: carry on where the old one was.
const before = await desktop.before?.();
if (before?.draft) {
  $('add-title').value = before.draft;
  $('add-title').dispatchEvent(new Event('input'));
}
if (before?.runningId) startTask(before.runningId);
desktop.remember?.(() => ({ draft: $('add-title').value, runningId: model.runningId }));
