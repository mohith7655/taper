// Saves a file without making the rest of Taper wait for the drive, however slow that is.
// Only the newest text matters: what comes in during a write is written right after it.

import fs from 'node:fs';
import path from 'node:path';

export function createStore(file, disk = fs) {
  let want = null; // the newest text that is not on the drive yet
  let busy = null; // the writing under way

  async function put(text) {
    const tmp = `${file}.tmp`;
    try {
      await disk.promises.writeFile(tmp, text);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      await disk.promises.mkdir(path.dirname(file), { recursive: true });
      await disk.promises.writeFile(tmp, text);
    }
    await disk.promises.rename(tmp, file); // so there is always a whole file, the old one or the new one
  }

  async function work() {
    while (want !== null) {
      const text = want;
      try {
        await put(text);
        if (want === text) want = null;
      } catch (err) {
        console.error(`Could not save ${path.basename(file)}:`, err.message);
        if (want === text) return false; // kept, for the next try
      }
    }
    return true;
  }

  const flush = () => (busy ??= work().finally(() => (busy = null)));

  return {
    // Resolves to whether the newest text is safely on the drive.
    save(text) {
      want = text;
      return flush();
    },
    flush,
    pending: () => want,
    // Windows is shutting down: there is no later.
    saveNow() {
      if (want === null) return;
      try {
        const tmp = `${file}.last.tmp`;
        disk.writeFileSync(tmp, want);
        disk.renameSync(tmp, file);
        if (!busy) want = null; // a write under way could still put an older text over it, so it goes again
      } catch (err) {
        console.error(`Could not save ${path.basename(file)}:`, err.message);
      }
    },
  };
}
