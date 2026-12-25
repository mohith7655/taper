// The 3D views of the candles: feeds the task list to the scene and writes the names over it.

import { groupTasks, threeAround } from './arrange.js';
import { createScene } from './scene.js';
import { Model, colorHex, formatDuration, timeScale, MIN } from './model.js';

const MARKS = [5, 10, 15, 30, 60].map((m) => m * MIN); // the rings on a candle

const el = (tag, className, ...children) => {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
};

// Returns null when this PC cannot draw in 3D.
// choose(id) and toggle(id) act on a task; timeOf(task) is the text for its time.
// still: only to look at, so no candle is marked as chosen.
export function createStage(wall, { choose, toggle, timeOf, still = false }) {
  const canvas = el('canvas', 'scene');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  const names = el('div', 'names');
  names.setAttribute('aria-hidden', 'true');
  names.style.opacity = 0; // until the first picture says where they go
  const tipTitle = el('b', '');
  const tipTime = el('span', '');
  const tip = el('div', 'tip', tipTitle, tipTime);
  tip.hidden = true;

  let model = null;
  let shown = [];
  let pointed = null;
  let labels = new Map(); // subject -> { box, name, detail, w, h }
  let room = 0; // the width the names need, in pixels
  let on = false;
  let seen = true;
  let latest = null; // what was rendered last

  const scene = createScene(canvas, {
    chosen: (id) => !model.get(id)?.doneAt && choose(id),
    toggled: toggle,
    pointedAt(id) {
      pointed = id;
      writeTip();
    },
    drawn: placeNames,
  });
  if (!scene) return null;
  wall.append(canvas, names, tip);

  function writeTip() {
    const t = pointed && model.get(pointed);
    tip.hidden = !t;
    if (!t) return;
    tipTitle.textContent = t.title;
    tipTime.textContent = timeOf(t);
  }

  function writeNames(all) {
    const next = new Map();
    for (const g of all ? groupTasks(shown) : []) {
      if (!g.name) continue;
      let label = labels.get(g.name);
      if (!label) {
        const [name, detail] = [el('b', ''), el('span', '')];
        label = { box: el('div', 'subject', name, detail), name, detail, w: 0, h: 0 };
      }
      const done = g.tasks.filter((t) => t.doneAt).length;
      const left = g.tasks.reduce((sum, t) => sum + (t.doneAt ? 0 : Model.remaining(t)), 0);
      const count = `${g.tasks.length} ${g.tasks.length === 1 ? 'candle' : 'candles'}`;
      label.name.textContent = g.name;
      label.detail.textContent = done === g.tasks.length ? 'All done' : [done ? `${done} of ${g.tasks.length} done` : count, left ? formatDuration(left) : ''].filter(Boolean).join(', ');
      next.set(g.name, label);
    }
    for (const [name, { box }] of labels) if (!next.has(name)) box.remove();
    for (const { box } of next.values()) if (!box.isConnected) names.append(box);
    labels = next;
  }

  // A small window shows only the names, a very small one none at all.
  function measureNames() {
    const [w, h] = [wall.clientWidth, wall.clientHeight];
    const none = w < 420 || h < 240;
    names.classList.toggle('brief', w < 640 || h < 430);
    names.classList.toggle('none', none);
    for (const label of labels.values()) {
      label.box.hidden = false;
      label.w = label.box.offsetWidth;
      label.h = label.box.offsetHeight;
    }
    // While no names are shown, keep the last width, so the view does not jump on its way back.
    if (labels.size) room = none ? 0 : Math.max(...[...labels.values()].map((label) => label.w));
  }

  function placeNames() {
    names.style.opacity = Math.max(0, scene.openness() * 5 - 4);
    if (labels.size) {
      const placed = [];
      for (const { group, x, y, far } of scene.labels().sort((a, b) => b.y - a.y)) {
        const label = labels.get(group.name);
        if (!label) continue;
        const { box, w, h } = label;
        // Move up, over the subject's own steps, until it clears the names in front of it.
        let top = y - h * 0.58;
        for (const p of placed) if (x > p.left && x - w < p.right && top + h > p.top && top < p.bottom) top = p.top - h;
        placed.push({ left: x - w, right: x, top, bottom: top + h });
        box.hidden = far < 1;
        box.style.transform = `translate(${(x - w).toFixed(1)}px, ${top.toFixed(1)}px)`;
      }
    }
    const at = pointed && scene.topOf(pointed);
    if (at) {
      const half = Math.min(tip.offsetWidth / 2 + 8, wall.clientWidth / 2);
      const x = Math.min(wall.clientWidth - half, Math.max(half, at.x));
      const y = Math.max(tip.offsetHeight + 48, at.y);
      tip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || e.altKey || e.ctrlKey) return;
    e.preventDefault();
    const open = model.open;
    const next = open[open.findIndex((t) => t.id === canvas.dataset.space) + step];
    if (next) choose(next.id);
  });

  function fit() {
    measureNames();
    scene.resize(wall.clientWidth, wall.clientHeight, Math.min(2, devicePixelRatio), room);
  }

  const stage = {
    // look: 'flat' (nothing is drawn), '3d', 'all' or 'room'. room: { hour, weather, heater, candles }, only for the room.
    render(tasks, { look, chosenId, dusk, room }) {
      latest = [tasks, { look, chosenId, dusk, room }];
      model = tasks;
      on = look !== 'flat';
      wall.classList.toggle('solid', on);
      scene.awake(on && seen);
      if (!on) return;
      const inRoom = look === 'room';
      const three = inRoom && room.candles === 'three';
      const all = look === 'all' || (inRoom && !three);
      const open = model.open;
      const { top } = timeScale(open);
      shown = inRoom && room.candles === 'none' ? [] : model.tasks; // finished ones too: they stay where they burned
      let items = shown.map((t) => ({
        id: t.id,
        title: t.title,
        doneAt: t.doneAt,
        color: colorHex(t.color),
        full: t.planMs / top,
        left: Model.remaining(t) / top,
        used: t.spentMs > 0 || t.id === model.runningId,
        openEnded: !t.planMs,
      }));
      if (!open.length && !(inRoom && room.candles === 'none')) items.push({ id: 'holder', title: '', color: '#000000', full: 0, left: 0, empty: true });
      if (three) items = threeAround(items, chosenId ?? 'holder');
      const mark = MARKS.find((ms) => ms / top >= 0.055) ?? MARKS.at(-1);
      writeNames(look === 'all');
      fit();
      scene.set({ items, chosenId: chosenId ?? 'holder', runningId: model.runningId, dusk, all, three, still, room: inRoom ? room : null, mark: mark / top });
      const t = model.get(chosenId);
      canvas.dataset.space = chosenId ?? '';
      canvas.setAttribute('aria-label', `${inRoom ? 'The room' : all ? 'All candles' : 'Candles in 3D'}. ${t ? `${t.title}, ${timeOf(t)}. ` : ''}Left and right arrow keys move along the candles.`);
      if (pointed) writeTip();
    },
    resize: () => on && fit(),
    smoke: (id) => scene.smoke(id),
    resetView: () => scene.resetView(),
    flash: (x, power) => scene.flash(x, power),
    drawn: () => canvas.style.visibility !== 'hidden',
    // Nothing is drawn while the window is hidden or minimised.
    seen(now) {
      seen = now;
      scene.awake(on && seen);
    },
  };
  // The names were measured before their font was there.
  document.fonts.addEventListener('loadingdone', () => on && stage.render(...latest));
  return stage;
}
