import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAP, arrange, groupTasks, threeAround } from '../src/arrange.js';
import { Model, timeScale, MIN, HOUR } from '../src/model.js';

const task = (title, doneAt = null) => ({ id: title, title, doneAt });
const chapters = (subject, from, to) => Array.from({ length: to - from + 1 }, (_, i) => task(`${subject} Ch ${from + i} Something, pp. 1–9`));

test('one time scale for all candles, never shorter than an hour', () => {
  const scale = (...plans) => timeScale(plans.map((planMs) => ({ planMs })));
  assert.deepEqual(scale(), { step: 15 * MIN, top: HOUR });
  assert.deepEqual(scale(25 * MIN, 0), { step: 15 * MIN, top: HOUR });
  assert.deepEqual(scale(HOUR), { step: 15 * MIN, top: HOUR });
  assert.deepEqual(scale(80 * MIN), { step: 30 * MIN, top: 90 * MIN });
  assert.deepEqual(scale(150 * MIN), { step: HOUR, top: 3 * HOUR });
  assert.deepEqual(scale(5 * HOUR), { step: 2 * HOUR, top: 6 * HOUR });
});

test('the way candles are shown is saved, and older lists open with every candle in view', () => {
  assert.equal(new Model().settings.look, 'all');
  assert.equal(new Model({ version: 1, tasks: [], settings: { look: '3d' } }).settings.look, 'all');
  assert.equal(new Model({ tasks: [], settings: { sound: false, dim: true } }).settings.look, 'all');
  assert.equal(new Model({ version: 2, tasks: [], settings: { look: 'sideways' } }).settings.look, 'all');
  const m = new Model();
  m.settings.look = '3d';
  assert.equal(new Model(JSON.parse(JSON.stringify(m))).settings.look, '3d');
});

test('tasks are grouped by subject and split into chapters', () => {
  const groups = groupTasks([
    task('Art & Design Ch 9 Colour, pp. 210–216'),
    task('Art & Design Ch 4 Perspective (1 of 2), pp. 88–95'),
    task('Art & Design Ch 4 Perspective (2 of 2), pp. 96–104'),
    task('Music Chapter 3, 40 pages'),
    task('Music Chapter 4'),
    task('Buy milk'),
    task('Music revision'),
    task('Gym Unit 7'), // the only one of its kind, so not a subject
  ]);
  assert.deepEqual(groups.map((g) => [g.name, g.tasks.length, g.chapters.map((c) => c.length)]), [
    ['Art & Design', 3, [1, 2]],
    ['Music', 3, [1, 1, 1]],
    ['Everything else', 2, [2]],
  ]);
});

test('a list without subjects needs no names', () => {
  assert.deepEqual(groupTasks([task('Buy milk'), task('Call home')]).map((g) => g.name), ['']);
  assert.deepEqual(groupTasks([]), []);
});

test('subjects keep their order when one task moves to the top', () => {
  const list = [...chapters('A', 1, 10), ...chapters('B', 1, 10), ...chapters('C', 1, 10)];
  const names = (tasks) => groupTasks(tasks).map((g) => g.name);
  assert.deepEqual(names(list), ['A', 'B', 'C']);
  const last = list.pop();
  assert.deepEqual(names([last, ...list]), ['A', 'B', 'C']);
});

test('finished tasks keep their place, whatever day they were finished', () => {
  const list = [...chapters('A', 1, 3), task('A Ch 4 Old, pp. 1–9', 1), task('Milk', 1), task('Eggs')];
  const { spots } = arrange(list, { aspect: 1.8, tallest: 9 });
  assert.deepEqual([...spots.keys()].sort(), list.map((t) => t.id).sort());
});

test('every candle gets its own place, whatever the list and the window', () => {
  const long = [...chapters('Physics', 1, 60), ...chapters('Chemistry', 1, 35), ...chapters('Geography', 1, 120), ...Array.from({ length: 85 }, (_, i) => task(`Errand number ${i}`))];
  for (const list of [[], [task('One')], chapters('A', 1, 2), long.slice(0, 60), long]) {
    for (const aspect of [0.6, 1.3, 1.8, 3.2]) {
      const { spots, rows, groups, left, right } = arrange(list, { aspect, tallest: 9 });
      assert.equal(spots.size, list.length);
      const places = [...spots.values()];
      for (const p of places) assert.ok(p.x - GAP / 2 >= left - 1e-6 && p.x + GAP / 2 <= right + 1e-6, 'inside the steps');
      for (const row of rows) {
        const own = places.filter((p) => p.z === row.z).map((p) => p.x).sort((a, b) => a - b);
        assert.ok(own.length, 'no empty row');
        for (let i = 1; i < own.length; i++) assert.ok(own[i] - own[i - 1] >= GAP - 1e-6, 'neighbours do not touch');
      }
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].y > rows[i - 1].y && rows[i].z < rows[i - 1].z, 'each row stands higher and further back');
      // A subject starts on a row of its own.
      assert.equal(rows.filter((r) => r.first).length, groups.length);
      groups.forEach((g, i) => {
        const mine = new Set(rows.filter((r) => r.group === i).map((r) => r.z));
        for (const t of g.tasks) assert.ok(mine.has(spots.get(t.id).z));
      });
    }
  }
});

test('sittings of one chapter stand together on a row', () => {
  const list = [];
  for (let ch = 1; ch <= 30; ch++) for (let part = 1; part <= 1 + (ch % 4); part++) list.push(task(`History Ch ${ch} Topic (${part} of ${1 + (ch % 4)}), pp. 1–9`));
  const { spots } = arrange(list, { aspect: 1.8, tallest: 9 });
  for (let ch = 1; ch <= 30; ch++) {
    const rows = new Set(list.filter((t) => t.title.startsWith(`History Ch ${ch} `)).map((t) => spots.get(t.id).z));
    assert.equal(rows.size, 1, `chapter ${ch}`);
  }
});

test('three around the chosen one, which is always in the middle', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `${i}` }));
  const ids = (n, id) => threeAround(list(n), id).map((t) => t.id).join('');
  assert.equal(ids(9, '4'), '345');
  assert.equal(ids(9, '0'), '801');
  assert.equal(ids(9, '8'), '780');
  assert.equal(ids(3, '0'), '201');
  assert.equal(ids(2, '1'), '01');
  assert.equal(ids(1, '0'), '0');
  assert.equal(ids(0, '0'), '');
  for (let n = 3; n < 10; n++) for (let i = 0; i < n; i++) assert.equal(ids(n, `${i}`)[1], `${i}`.slice(0, 1));
});
