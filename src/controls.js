// The control panel: what is in the room, the time and weather outside, and the sounds.

import { CANDLES, SCREENS, SOUNDS, WEATHERS, airAt, hourOf } from './room.js';

const NAMES = {
  candles: { three: 'Three', all: 'All', none: 'None' },
  screen: { main: 'Main', second: 'Second', both: 'Both' },
  sounds: { weather: ['Weather', 'Rain, wind and thunder'], nature: ['Outdoors', 'Birds by day, crickets and an owl at night'], heater: ['Wood heater', 'Fire crackling behind the door'] },
};

const el = (tag, props = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e && !k.startsWith('aria') ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...children);
  return e;
};

let made = 0;

// changed(): a setting was changed by hand. can: what this place can show, { desktop, room }.
export function createControls(box, { changed, can }) {
  let room = null;
  const parts = []; // functions that bring the panel up to date

  const act = (fn) => (e) => {
    fn(e);
    changed();
  };

  function toggle(name, note, get, set) {
    const id = `control-${++made}`;
    const button = el('button', { type: 'button', role: 'switch', className: 'switch', 'aria-labelledby': id }, el('i'));
    button.addEventListener('click', act(() => set(!get())));
    const text = el('span', { id }, name);
    const more = el('small', {}, note ?? '');
    const row = el('label', { className: 'control' }, el('span', { className: 'control-text' }, text, more), button);
    more.hidden = !note;
    parts.push(() => button.setAttribute('aria-checked', get()));
    return { row, more, button };
  }

  function choice(name, options, get, set, className = 'choice') {
    const buttons = options.map(([value, label]) => {
      const b = el('button', { type: 'button' }, label);
      b.addEventListener('click', act(() => set(value)));
      parts.push(() => b.setAttribute('aria-pressed', get() === value));
      return b;
    });
    return el('div', { className, role: 'group', 'aria-label': name }, ...buttons);
  }

  function slider(name, max, step, get, set, say) {
    const input = el('input', { type: 'range', min: 0, max, step, 'aria-label': name });
    input.addEventListener('input', act(() => set(Number(input.value))));
    parts.push(() => {
      if (Number(input.value) !== get()) input.value = get();
      input.style.setProperty('--at', `${(get() / max) * 100}%`);
      input.setAttribute('aria-valuetext', say(get()));
    });
    return input;
  }

  const section = (title, ...children) => el('section', { className: 'controls' }, el('h2', {}, title), ...children);
  const line = (name, control) => el('div', { className: 'control' }, el('span', { className: 'control-text' }, name), control);

  /* On the desktop */

  const desk = toggle('Show on the desktop', 'Behind your windows and icons, while Taper is open', () => room.desktop, (v) => (room.desktop = v));
  const screens = line('Screen', choice('Screen', SCREENS.map((s) => [s, NAMES.screen[s]]), () => room.screen, (v) => (room.screen = v)));
  const timer = toggle('Show the running timer', null, () => room.timer, (v) => (room.timer = v));
  const desktopPart = section('Desktop', desk.row, screens, timer.row);

  /* In the room */

  const roomPart = section('In the room',
    line('Candles', choice('Candles', CANDLES.map((c) => [c, NAMES.candles[c]]), () => room.candles, (v) => (room.candles = v))),
    toggle('Show when a task starts', 'Play opens the room from any view', () => room.play, (v) => (room.play = v)).row,
    toggle('Wood heater', null, () => room.heater, (v) => (room.heater = v)).row);

  /* Time */

  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const say = (hour) => clock.format(new Date(2026, 0, 1, Math.floor(hour) % 24, Math.round((hour % 1) * 60)));
  const quarter = () => Math.min(23.75, Math.round(hourOf(room, Date.now()) * 4) / 4);
  const at = el('output', { className: 'hour' });
  const hours = slider('Time of day', 23.75, 0.25, quarter, (v) => (room.hour = v), say);
  hours.className = 'sky';
  parts.push(() => (at.textContent = say(room.hour ?? hourOf(room, Date.now()))));
  // The track shows the colour of the sky over the day.
  const css = (c) => `rgb(${c.map((v) => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))).join(' ')})`;
  const stops = Array.from({ length: 33 }, (_, i) => css(airAt((i / 32) * 23.75, 'clear').low));
  hours.style.setProperty('--sky', `linear-gradient(90deg, ${stops.join(', ')})`);
  const timePart = section('Time of day',
    toggle('Follow the clock', null, () => room.hour === null, (v) => (room.hour = v ? null : quarter())).row,
    el('div', { className: 'control slide' }, hours, at));

  /* Weather */

  const weatherPart = section('Weather', choice('Weather', WEATHERS.map((w) => [w.id, w.name]), () => room.weather, (v) => (room.weather = v), 'choice wide'));

  /* Sounds */

  const main = toggle('Play sounds', null, () => room.sound, (v) => (room.sound = v));
  const each = el('div', { className: 'each' }, ...SOUNDS.map((id) => {
    const [name, note] = NAMES.sounds[id];
    const s = () => room.sounds[id];
    const t = toggle(name, note, () => s().on, (v) => (s().on = v));
    const volume = slider(`${name}: volume`, 1, 0.05, () => s().level, (v) => (s().level = v), (v) => `${Math.round(v * 100)}%`);
    const under = el('div', { className: 'control slide' }, volume);
    parts.push(() => {
      under.hidden = !s().on;
      if (id === 'heater') t.more.textContent = room.heater ? note : 'Silent while the wood heater is off';
    });
    return el('div', {}, t.row, under);
  }));
  const soundPart = section('Sounds', main.row, each);

  box.append(...(can.desktop ? [desktopPart] : []), ...(can.room ? [roomPart, timePart, weatherPart] : [el('p', { className: 'blank' }, "This PC can't draw the room in 3D, but its sounds work."), timePart, weatherPart]), soundPart);

  return {
    render(settings, screenCount) {
      room = settings;
      for (const part of parts) part();
      screens.hidden = !room.desktop || screenCount < 2;
      timer.row.hidden = !room.desktop;
      each.hidden = !room.sound;
    },
  };
}
