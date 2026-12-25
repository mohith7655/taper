// The room on the desktop, behind the icons. It only draws what the main window sends.

import { Model, formatClock, formatElapsed } from './model.js';
import { createStage } from './stage.js';
import { setClock } from './clock.js';

const $ = (id) => document.getElementById(id);
const nothing = () => {};
const stage = createStage($('wall'), { choose: nothing, toggle: nothing, timeOf: () => '', still: true });
let model = null;
let state = null;

function render() {
  stage.render(model, { look: 'room', chosenId: state.runningId ?? state.chosenId, dusk: false, room: state.room });
  const t = model.running;
  $('timer').hidden = !t || !state.timer;
  if (!t) return;
  if ($('title').textContent !== t.title) $('title').textContent = t.title;
  setClock($('clock'), t.planMs ? formatClock(Model.remaining(t)) : formatElapsed(t.spentMs));
}

function show(next) {
  if (!next) return;
  state = next;
  model = new Model({ version: 3, tasks: next.tasks, sessions: [] });
  model.runningId = model.get(next.runningId) ? next.runningId : null;
  render();
}

if (!stage) desktop.deskFailed();
else {
  desktop.onDesk(show);
  desktop.onDeskTick(({ id, spentMs }) => {
    const t = model?.get(id);
    if (!t) return;
    t.spentMs = spentMs;
    render();
  });
  desktop.onDeskFlash((at) => stage.flash(...at));
  desktop.onSeen((seen) => stage.seen(seen));
  show(await desktop.deskHello());
  addEventListener('resize', () => stage.resize());
  // Only once there is a picture does it go on the desktop.
  const wait = setInterval(() => {
    if (!stage.drawn()) return;
    clearInterval(wait);
    desktop.deskReady();
  }, 50);
}
