import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Model, parseQuickAdd, formatClock, formatElapsed, formatDuration, MIN, HOUR } from '../src/model.js';

const NOON = new Date(2026, 11, 25, 12, 0, 0).getTime();

test('quick add reads a duration only at the end', () => {
  const cases = [
    ['Read chapter 4, 40 min', 'Read chapter 4', 40 * MIN],
    ['Read chapter 4 25m', 'Read chapter 4', 25 * MIN],
    ['Write report 1h', 'Write report', HOUR],
    ['Write report 1h30', 'Write report', 90 * MIN],
    ['Write report 1 h 15 min', 'Write report', 75 * MIN],
    ['Write report 1.5 hours', 'Write report', 90 * MIN],
    ['Gym for 45 minutes', 'Gym', 45 * MIN],
    ['Stretch 30s', 'Stretch', 30_000],
    ['5 min standup notes', '5 min standup notes', null],
    ['Buy 12 eggs', 'Buy 12 eggs', null],
    ['Read chapter 12', 'Read chapter 12', null],
    ['Test RAM15m', 'Test RAM15m', null],
    ['Nap 0 min', 'Nap 0 min', null],
    ['Nap 99 h', 'Nap 99 h', null],
    ['25 min', '', 25 * MIN],
  ];
  for (const [input, title, planMs] of cases) assert.deepEqual(parseQuickAdd(input), { title, planMs }, input);
});

test('clock and duration formats', () => {
  assert.equal(formatClock(25 * MIN), '25:00');
  assert.equal(formatClock(25 * MIN - 1), '25:00');
  assert.equal(formatClock(25 * MIN - 1000), '24:59');
  assert.equal(formatClock(1), '0:01');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(HOUR + 5000), '1:00:05');
  assert.equal(formatElapsed(1999), '0:01');
  assert.equal(formatDuration(90 * MIN), '1 h 30 min');
  assert.equal(formatDuration(2 * HOUR), '2 h');
  assert.equal(formatDuration(40_000), '40 sec');
});

test('time runs out exactly at the plan, however late the tick is', () => {
  const m = new Model();
  const t = m.add('A', 10 * MIN, NOON);
  assert.equal(m.start(t.id, NOON), true);
  assert.equal(m.tick(9 * MIN, NOON + 9 * MIN), null);
  assert.equal(m.tick(5 * MIN, NOON + 14 * MIN), t);
  assert.equal(t.spentMs, 10 * MIN);
  assert.equal(m.sessions[0].ms, 10 * MIN);
  assert.equal(m.status(t), 'up');
  assert.equal(m.runningId, null);
  assert.equal(m.start(t.id, NOON), false, 'a finished timer cannot restart without more time');
  m.extend(t.id, 5 * MIN);
  assert.equal(Model.remaining(t), 5 * MIN);
  assert.equal(m.start(t.id, NOON), true);
});

test('only one timer runs at a time', () => {
  const m = new Model();
  const a = m.add('A', 10 * MIN, NOON);
  const b = m.add('B', 10 * MIN, NOON);
  m.start(a.id, NOON);
  m.tick(MIN, NOON);
  m.start(b.id, NOON);
  m.tick(2 * MIN, NOON);
  assert.deepEqual([a.spentMs, b.spentMs], [MIN, 2 * MIN]);
  assert.equal(m.status(a), 'paused');
});

test('a task with no limit never runs out', () => {
  const m = new Model();
  const t = m.add('Open', 0, NOON);
  m.start(t.id, NOON);
  assert.equal(m.tick(20 * HOUR, NOON), null);
  assert.equal(t.spentMs, 20 * HOUR);
  assert.equal(m.status(t), 'running');
});

test('a very short run leaves no history', () => {
  const m = new Model();
  const t = m.add('A', 10 * MIN, NOON);
  m.start(t.id, NOON);
  m.tick(300, NOON);
  m.pause();
  assert.equal(m.sessions.length, 0);
});

test('time across midnight is split between days', () => {
  const m = new Model();
  const before = new Date(2026, 11, 25, 23, 59, 0).getTime();
  const after = new Date(2026, 11, 26, 0, 1, 0).getTime();
  const t = m.add('Late', HOUR, before);
  m.start(t.id, before);
  m.tick(MIN, before + 59_000);
  m.tick(MIN, after);
  const h = m.history();
  assert.deepEqual(h.map((d) => [d.key, d.totalMs]), [['2026-12-26', MIN], ['2026-12-25', MIN]]);
});

test('complete, reopen, delete and undo', () => {
  const m = new Model();
  const [a, b, c] = ['A', 'B', 'C'].map((x) => m.add(x, MIN, NOON));
  m.start(b.id, NOON);
  m.complete(b.id, NOON);
  assert.equal(m.runningId, null);
  assert.deepEqual(m.open.map((t) => t.title), ['A', 'C']);
  assert.deepEqual(m.doneOn(NOON).map((t) => t.title), ['B']);
  m.reopen(b.id);
  assert.deepEqual(m.open.map((t) => t.title), ['A', 'C', 'B']);
  m.move(b.id, 0);
  assert.deepEqual(m.open.map((t) => t.title), ['B', 'A', 'C']);
  const gone = m.remove(a.id);
  assert.deepEqual(m.open.map((t) => t.title), ['B', 'C']);
  m.restore(gone);
  assert.deepEqual(m.open.map((t) => t.title), ['B', 'A', 'C']);
  assert.ok(c);
});

test('saved data survives a round trip and bad data is dropped', () => {
  const m = new Model();
  const t = m.add('A', 10 * MIN, NOON);
  m.start(t.id, NOON);
  m.tick(MIN, NOON);
  const again = new Model(JSON.parse(JSON.stringify(m)));
  assert.equal(again.runningId, null, 'reopening the app never resumes a timer by itself');
  assert.equal(again.get(t.id).spentMs, MIN);
  assert.equal(again.trackedOn(NOON), MIN);
  const messy = new Model({ tasks: [null, { id: 1 }, { id: 'x', title: 'ok', planMs: -5, spentMs: 'q', color: 'nope' }], sessions: 'no' });
  assert.equal(messy.tasks.length, 1);
  assert.equal(messy.tasks[0].planMs, 0);
});

test('plan can be shortened but keeps at least a minute', () => {
  const m = new Model();
  const t = m.add('A', 10 * MIN, NOON);
  m.extend(t.id, -5 * MIN);
  assert.equal(t.planMs, 5 * MIN);
  m.extend(t.id, -5 * MIN);
  assert.equal(t.planMs, MIN);
});

test('neighbouring candles get different colours', () => {
  const m = new Model();
  const colors = Array.from({ length: 20 }, (_, i) => m.add(String(i), MIN, NOON).color);
  for (let i = 1; i < colors.length; i++) assert.notEqual(colors[i], colors[i - 1]);
  assert.equal(new Set(colors.slice(0, 7)).size, 7);
});
