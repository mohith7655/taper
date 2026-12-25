// Decides where every candle stands when all of them are shown at once: rows of steps, one or more per subject.
// Lengths are in candle widths. No drawing here, so it can be tested with plain Node.

export const GAP = 2.2; // between neighbours
const CHAPTER_GAP = 0.9; // a little extra where a new chapter starts
const TREAD = 3.1; // how deep a step is
const SUBJECT_TREAD = 0.7; // extra depth behind the last row of a subject
const RISE = 1.15;
const SUBJECT_RISE = 1.75; // a taller step where a new subject starts
const AISLE = 0.1; // the share of the width kept clear on the left for the subject names

// "Biology Ch 3 Evolution (1 of 2), pp. 41–60": subject "Biology", chapter "Biology Ch 3 Evolution".
const NUMBERED = /^(.+?)[\s,:;–-]+(?:ch|chapter|unit|theme|module|lesson|part)\.?\s*\d/i;
const AFTER_CHAPTER = /\s*(?:\(\d+ of \d+\)|,\s*pp?\.).*$/i;
const chapterOf = (title) => title.replace(AFTER_CHAPTER, '');

// Returns a function that names a task's subject, or gives null when it has none.
function subjectNamer(tasks) {
  const count = new Map();
  for (const { title } of tasks) {
    const name = title.match(NUMBERED)?.[1];
    if (name) count.set(name, (count.get(name) ?? 0) + 1);
  }
  const names = [...count.keys()].filter((n) => count.get(n) > 1);
  return (title) => {
    const own = title.match(NUMBERED)?.[1];
    return names.includes(own) ? own : names.find((n) => title.startsWith(`${n} `)) ?? null;
  };
}

// Subjects in the order of the list, each with its tasks split into chapters.
export function groupTasks(tasks) {
  const subject = subjectNamer(tasks);
  const groups = new Map();
  tasks.forEach((task, place) => {
    const name = subject(task.title);
    if (!groups.has(name)) groups.set(name, { name, tasks: [], places: [], chapters: [], last: null });
    const g = groups.get(name);
    const chapter = chapterOf(task.title);
    if (name === null || chapter !== g.last) g.chapters.push([]);
    g.last = chapter;
    g.chapters.at(-1).push(task);
    g.tasks.push(task);
    if (!task.doneAt) g.places.push(place);
  });
  // The average place, so moving one task to the top does not drag its whole subject along. Finished subjects come first.
  const place = (g) => (g.places.length ? g.places.reduce((a, b) => a + b, 0) / g.places.length : -1);
  const list = [...groups.values()].sort((a, b) => place(a) - place(b));
  return list.map(({ name, tasks: own, chapters }) => ({
    name: name ?? (list.length > 1 ? 'Everything else' : ''),
    tasks: own,
    // Tasks without a subject have no chapters, so they stand evenly spaced.
    chapters: name === null ? [chapters.flat()] : chapters,
  }));
}

// Fill rows like lines of text, keeping a chapter together when it fits on a row.
function wrap(chapters, width) {
  const rows = [];
  let row = null;
  const perRow = Math.max(1, Math.floor(width / GAP + 1e-6));
  for (const chapter of chapters) {
    for (let at = 0; at < chapter.length; at += perRow) {
      const part = chapter.slice(at, at + perRow);
      const size = part.length * GAP;
      const lead = row?.spots.length ? CHAPTER_GAP : 0;
      if (!row || row.width + lead + size > width + 1e-6) rows.push((row = { spots: [], width: 0 }));
      else row.width += lead;
      part.forEach((task, i) => row.spots.push({ task, x: row.width + (i + 0.5) * GAP }));
      row.width += size;
    }
  }
  return rows;
}

// The narrowest rows that need no more lines, so a subject does not end in one lonely candle.
function balanced(chapters, width) {
  const best = wrap(chapters, width);
  let low = GAP;
  let high = width;
  while (high - low > GAP / 4) {
    const mid = (low + high) / 2;
    if (wrap(chapters, mid).length <= best.length) high = mid;
    else low = mid;
  }
  return wrap(chapters, high);
}

// The chosen one with the one before and the one after it. At either end the list goes round, so it stays in the middle.
export function threeAround(items, id) {
  const at = items.findIndex((t) => t.id === id);
  const n = items.length;
  return at < 0 || n < 3 ? items.slice(0, 3) : [items[(at + n - 1) % n], items[at], items[(at + 1) % n]];
}

// aspect: width over height of the picture. tallest: height of the tallest candle.
export function arrange(tasks, { aspect, tallest }) {
  const groups = groupTasks(tasks);
  const aisle = groups.some((g) => g.name) ? AISLE : 0.02;
  const total = groups.reduce((n, g) => n + g.tasks.length, 0);

  // Try row lengths and keep the one that shows the candles largest.
  let best = null;
  for (let n = 4; n <= Math.max(4, total + 4); n++) {
    const layout = groups.map((g) => balanced(g.chapters, n * GAP));
    const rows = layout.reduce((k, r) => k + r.length, 0);
    const wide = Math.max(1, ...layout.flat().map((r) => r.width));
    const high = rows * (TREAD * 0.55 + RISE * 0.83) + groups.length * 0.9 + tallest * 0.83;
    const size = Math.min((aspect * (1 - aisle)) / wide, 1 / high);
    if (!best || size > best.size * 1.001) best = { size, layout, wide };
    if (rows <= groups.length) break; // longer rows cannot save any more lines
  }

  const spots = new Map();
  const rows = [];
  const left = best ? -best.wide / 2 : 0;
  let front = 0;
  let y = 0;
  (best?.layout ?? []).forEach((own, g) => {
    own.forEach((row, i) => {
      if (rows.length) y += i ? RISE : SUBJECT_RISE;
      const back = front - TREAD - (i === own.length - 1 ? SUBJECT_TREAD : 0);
      const z = front - TREAD / 2;
      for (const s of row.spots) spots.set(s.task.id, { x: left + s.x, y, z });
      rows.push({ y, front, back, z, left, right: left + row.width, group: g, first: i === 0 });
      front = back;
    });
  });
  return { groups, spots, rows, left, right: -left };
}
