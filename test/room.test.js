import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEATHERS, airAt, defaultRoom, hourOf, readRoom, soundsAt } from '../src/room.js';
import { Model } from '../src/model.js';

const numbers = (v) => (typeof v === 'number' ? [v] : Object.values(v).flatMap(numbers));

test('every hour and weather gives light that can be drawn, without jumps', () => {
  for (const { id } of WEATHERS) {
    let before = null;
    for (let h = 0; h <= 24; h += 0.05) {
      const { sun, moon, ...air } = airAt(h, id);
      const now = numbers(air);
      assert.ok([...now, ...sun, ...moon].every(Number.isFinite), `${id} ${h}`);
      assert.ok(now.every((v) => v >= 0 && v <= 1.1), `${id} ${h}`);
      if (before) now.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 0.06, `${id} jumps at ${h}`));
      before = now;
    }
    assert.deepEqual(airAt(0, id).top, airAt(24, id).top);
  }
});

test('days are brighter than nights, and a storm is darker than a clear day', () => {
  const sum = (a) => a.reduce((x, y) => x + y);
  assert.ok(sum(airAt(12, 'clear').light) > 2 * sum(airAt(0, 'clear').light));
  assert.ok(sum(airAt(12, 'storm').light) < sum(airAt(12, 'clear').light));
  assert.equal(airAt(12, 'clear').stars, 0);
  assert.ok(airAt(23, 'clear').stars > 0.9);
  assert.equal(airAt(23, 'rain').stars, 0);
});

test('sounds fit the hour and the weather', () => {
  const morning = soundsAt(7, 'clear');
  assert.ok(morning.birds > 0.9 && morning.crickets === 0 && morning.rain === 0);
  const night = soundsAt(23, 'clear');
  assert.ok(night.crickets > 0.9 && night.owl > 0.9 && night.birds === 0);
  const storm = soundsAt(23, 'storm');
  assert.ok(storm.rain === 1 && storm.thunder === 1 && storm.crickets === 0 && storm.owl === 0);
  assert.equal(soundsAt(12, 'snow').birds, 0);
  for (let h = 0; h <= 24; h += 0.1) for (const { id } of WEATHERS) assert.ok(Object.values(soundsAt(h, id)).every((v) => v >= 0 && v <= 1));
});

test('the room is saved with the list, and nonsense is ignored', () => {
  const m = new Model();
  assert.deepEqual(m.settings.room, defaultRoom());
  assert.equal(m.settings.room.desktop, false);
  assert.equal(m.settings.room.sound, false);
  Object.assign(m.settings.room, { weather: 'snow', hour: 21.5, heater: false, candles: 'all', play: false });
  m.settings.room.sounds.heater.level = 0.2;
  assert.deepEqual(new Model(JSON.parse(JSON.stringify(m))).settings.room, m.settings.room);
  assert.deepEqual(readRoom({ weather: 'frogs', hour: 99, candles: 3, sounds: { weather: { on: 'yes', level: NaN } } }), defaultRoom());
  assert.equal(readRoom({ sounds: { nature: { level: 7 } } }).sounds.nature.level, 1);
});

test('the hour follows the clock until it is set', () => {
  const at = new Date(2026, 11, 25, 15, 30).getTime();
  assert.equal(hourOf(defaultRoom(), at), 15.5);
  assert.equal(hourOf({ ...defaultRoom(), hour: 6 }, at), 6);
  assert.equal(hourOf({ ...defaultRoom(), hour: 24 }, at), 0);
});

test('the room starts with three candles, also for lists from before that choice', () => {
  const opened = (version, candles) => new Model({ version, tasks: [], settings: { room: { candles, weather: 'rain' } } }).settings.room;
  assert.equal(new Model().settings.room.candles, 'three');
  assert.equal(opened(2, 'all').candles, 'three');
  assert.equal(opened(2, 'few').candles, 'three');
  assert.equal(opened(2, 'none').candles, 'none');
  assert.equal(opened(2, 'all').weather, 'rain');
  assert.equal(opened(3, 'all').candles, 'all');
  assert.equal(opened(2, 'all').play, true);
});
