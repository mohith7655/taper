import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../store.js';

// A drive that takes its time, and can be told to fail
function slowDisk(ms = 15) {
  const files = new Map();
  const log = [];
  const wait = () => new Promise((r) => setTimeout(r, ms));
  const disk = {
    files, log, broken: false, folder: true,
    promises: {
      async writeFile(name, text) {
        await wait();
        if (disk.broken) throw Object.assign(new Error('gone'), { code: 'EIO' });
        if (!disk.folder) throw Object.assign(new Error('no folder'), { code: 'ENOENT' });
        files.set(name, text);
        log.push(text);
      },
      async rename(a, b) {
        await wait();
        files.set(b, files.get(a));
        files.delete(a);
      },
      async mkdir() {
        disk.folder = true;
      },
    },
    writeFileSync: (name, text) => files.set(name, text),
    renameSync(a, b) {
      files.set(b, files.get(a));
      files.delete(a);
    },
  };
  return disk;
}
const quiet = async (fn) => {
  const { error } = console;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = error;
  }
};

test('saving gives control back at once and ends with the newest text', async () => {
  const disk = slowDisk();
  const store = createStore('d/tasks.json', disk);
  const all = ['1', '2', '3', '4'].map((t) => store.save(t));
  assert.equal(disk.files.size, 0);
  assert.equal(store.pending(), '4');
  assert.deepEqual(await Promise.all(all), [true, true, true, true]);
  assert.deepEqual([...disk.files], [['d/tasks.json', '4']]);
  assert.deepEqual(disk.log, ['1', '4']); // those in between were already out of date
  assert.equal(store.pending(), null);
});

test('a failed save is reported, kept and caught up', () => quiet(async () => {
  const disk = slowDisk(2);
  const store = createStore('d/tasks.json', disk);
  disk.broken = true;
  assert.equal(await store.save('a'), false);
  assert.equal(store.pending(), 'a');
  disk.broken = false;
  assert.equal(await store.flush(), true);
  assert.equal(disk.files.get('d/tasks.json'), 'a');
}));

test('a missing folder is made', async () => {
  const disk = slowDisk(1);
  disk.folder = false;
  assert.equal(await createStore('d/tasks.json', disk).save('x'), true);
  assert.equal(disk.files.get('d/tasks.json'), 'x');
});

test('a shutdown in the middle of a write leaves the newest text', async () => {
  const disk = slowDisk(5);
  const store = createStore('d/tasks.json', disk);
  store.save('old');
  await new Promise((r) => setTimeout(r, 7)); // written, not yet in its place
  store.save('new');
  store.saveNow();
  assert.equal(disk.files.get('d/tasks.json'), 'new');
  await store.flush();
  assert.equal(disk.files.get('d/tasks.json'), 'new');
});
