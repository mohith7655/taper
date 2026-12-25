// The sounds of the room: rain, wind, thunder, birds, crickets, an owl and the wood heater.
// All of it is made here, so there are no audio files to ship.

import { soundsAt } from './room.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/* Building blocks */

// Noise that loops without a click. colour: 'pink' is even to the ear, 'brown' is a deep rumble.
function noise(ctx, seconds, colour) {
  const n = Math.round(seconds * ctx.sampleRate);
  const fade = Math.round(0.25 * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const raw = new Float32Array(n + fade);
    let [b0, b1, b2, low, before] = [0, 0, 0, 0, 0];
    for (let i = -8000; i < raw.length; i++) {
      const white = Math.random() * 2 - 1;
      let v;
      if (colour === 'brown') {
        low = low * 0.996 + white * 0.06;
        before = before * 0.9995 + low * 0.0005; // takes out what no speaker can play
        v = low - before;
      } else {
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        v = (b0 + b1 + b2 + white * 0.1848) * 0.16;
      }
      if (i >= 0) raw[i] = v;
    }
    const out = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const k = i < fade ? i / fade : 1;
      out[i] = raw[i] * Math.sqrt(k) + (k < 1 ? raw[n + i] * Math.sqrt(1 - k) : 0);
    }
  }
  return buffer;
}

// Many short sounds spread over a loop. each(add) is called once; add(at, pan, length, sample) wraps around the end.
function scatter(ctx, seconds, each) {
  const n = Math.round(seconds * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  each((at, pan, length, sample) => {
    const start = Math.round(at * ctx.sampleRate);
    const [l, r] = [Math.cos(pan * Math.PI / 2), Math.sin(pan * Math.PI / 2)];
    for (let i = 0, end = Math.round(length * ctx.sampleRate); i < end; i++) {
      const v = sample(i / ctx.sampleRate);
      const k = (start + i) % n;
      left[k] += v * l;
      right[k] += v * r;
    }
  });
  return buffer;
}

const tone = (f, t) => Math.sin(2 * Math.PI * f * t);

const drops = (ctx) => scatter(ctx, 9, (add) => {
  for (let i = 0; i < 9 * 110; i++) { // on the ground outside
    const [f, fall, loud] = [rnd(1800, 6500), rnd(0.0015, 0.005), 0.5 * Math.random() ** 4];
    add(rnd(0, 9), Math.random(), fall * 6, (t) => loud * tone(f, t) * Math.exp(-t / fall));
  }
  for (let i = 0; i < 9 * 11; i++) { // on the glass
    const [f, fall, loud] = [rnd(650, 1700), rnd(0.004, 0.011), 0.75 * Math.random() ** 2.5];
    add(rnd(0, 9), rnd(0.2, 0.7), fall * 6, (t) => loud * tone(f * (1 + t * 9), t) * Math.exp(-t / fall));
  }
});

const crackle = (ctx, seconds) => scatter(ctx, seconds, (add) => {
  const snap = (at, loud, fall, f) => add(at, rnd(0.35, 0.65), fall * 7, (t) => loud * ((Math.random() * 2 - 1) * 0.65 * Math.exp((-t / fall) * 2) + 0.5 * tone(f, t) * Math.exp(-t / fall)));
  for (let i = 0; i < seconds * 7; i++) snap(rnd(0, seconds), 0.45 * Math.random() ** 3, rnd(0.0006, 0.003), rnd(1400, 4800));
  for (let i = 0; i < seconds * 0.45; i++) { // a burst of small snaps
    let at = rnd(0, seconds);
    for (let k = rnd(4, 12); k > 0; k--) snap((at += rnd(0.004, 0.06)), rnd(0.08, 0.5), rnd(0.0008, 0.003), rnd(1100, 3600));
  }
  for (let i = 0; i < seconds * 0.22; i++) snap(rnd(0, seconds), rnd(0.55, 1), rnd(0.006, 0.014), rnd(260, 760)); // a knot in the wood pops
});

const crickets = (ctx, seconds, f, every, syllables) => scatter(ctx, seconds, (add) => {
  const chirps = Math.floor(seconds / every);
  const pan = rnd(0.1, 0.9);
  for (let i = 0; i < chirps; i++) {
    if (Math.random() < 0.12) continue; // now and then it rests
    const at = i * every + rnd(0, 0.03);
    for (let k = 0; k < syllables; k++) {
      const loud = 0.5 + (0.5 * k) / syllables;
      add(at + k * 0.034, pan, 0.022, (t) => loud * Math.sin((Math.PI * t) / 0.022) ** 2 * (tone(f, t) + 0.18 * tone(f * 2.01, t)));
    }
  }
});

function echo(ctx) {
  const n = Math.round(2.6 * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const out = buffer.getChannelData(c);
    let soft = 0;
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate;
      soft += ((Math.random() * 2 - 1) - soft) * (0.5 * Math.exp(-t * 1.6) + 0.06);
      out[i] = soft * Math.exp(-t * 2.6) * Math.min(1, t / 0.02);
    }
  }
  return buffer;
}

/* The mixer. Works in a normal and in an offline audio context, so its levels can be measured. */

export function createMix(ctx) {
  const gain = (value, to) => {
    const g = ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type, f, q, to) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  };
  const loop = (buffer, to, rate = 1) => {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start(0, Math.random() * buffer.duration);
    return s;
  };
  // Something that slowly comes and goes: a few very slow waves that never line up
  const sway = (param, depth, ...speeds) => {
    for (const f of speeds) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(gain(depth / speeds.length, null)).connect(param);
      o.start(0);
    }
  };

  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -9;
  limit.ratio.value = 8;
  limit.attack.value = 0.004;
  limit.release.value = 0.2;
  // Whatever comes out of it is rounded off, so nothing can ever clip.
  const round = ctx.createWaveShaper();
  round.curve = Float32Array.from({ length: 2049 }, (_, i) => {
    const v = Math.abs(i / 1024 - 1) * 2;
    return Math.sign(i - 1024) * (v < 0.6 ? v : 0.6 + 0.35 * Math.tanh((v - 0.6) / 0.35));
  });
  round.connect(ctx.destination);
  limit.connect(gain(0.5, round));
  const master = gain(0, limit);
  const groups = { weather: gain(0, master), nature: gain(0, master), heater: gain(0, master) };
  const far = ctx.createConvolver(); // the valley answers
  far.buffer = echo(ctx);
  const farOut = { weather: gain(1, groups.weather), nature: gain(1, groups.nature) };
  const farIn = {};
  for (const name of ['weather', 'nature']) {
    const c = ctx.createConvolver();
    c.buffer = far.buffer;
    c.connect(farOut[name]);
    farIn[name] = c;
  }

  const pink = noise(ctx, 7.3, 'pink');
  const brown = noise(ctx, 8.9, 'brown');
  const level = {};

  // Rain: a steady hush, and drops in it
  level.rain = gain(0, groups.weather);
  loop(pink, filter('highpass', 420, 0.5, filter('lowpass', 7800, 0.4, gain(0.42, level.rain))));
  loop(brown, filter('lowpass', 320, 0.5, gain(0.16, level.rain)));
  loop(drops(ctx), gain(0.34, level.rain));

  // Wind: two bands that swell and fall
  level.wind = gain(0, groups.weather);
  const low = gain(0.6, level.wind);
  const howl = gain(0.16, level.wind);
  const lowBand = filter('bandpass', 340, 0.7, low);
  const howlBand = filter('bandpass', 760, 5, howl);
  loop(pink, lowBand, 0.8);
  loop(pink, howlBand, 0.93);
  sway(low.gain, 0.44, 0.071, 0.113, 0.029);
  sway(lowBand.frequency, 170, 0.071, 0.113);
  sway(howl.gain, 0.15, 0.071, 0.047, 0.163);
  sway(howlBand.frequency, 260, 0.053, 0.097, 0.139);

  // Fire: the draught in the pipe, a soft hiss and two loops of crackling of different length
  level.fire = gain(0, groups.heater);
  const draught = gain(0.13, level.fire);
  loop(brown, filter('lowpass', 210, 0.6, draught), 0.9);
  sway(draught.gain, 0.06, 0.31, 0.19, 0.083);
  loop(pink, filter('bandpass', 2100, 0.5, gain(0.035, level.fire)), 1.05);
  loop(crackle(ctx, 11.9), gain(0.5, level.fire));
  loop(crackle(ctx, 17.3), gain(0.42, level.fire), 0.92);

  // Crickets, near and far
  level.crickets = gain(0, groups.nature);
  for (const [seconds, f, every, syllables, loud] of [[9.1, 4350, 0.7, 4, 0.2], [7.7, 4720, 0.55, 3, 0.11], [11.3, 4080, 0.94, 5, 0.08]]) {
    const near = gain(loud, level.crickets);
    loop(crickets(ctx, seconds, f, every, syllables), near);
  }
  level.crickets.connect(gain(0.25, farIn.nature));

  level.birds = gain(0, null);
  level.owl = gain(0, null);
  for (const [name, dry, wet] of [['birds', 0.7, 0.55], ['owl', 0.3, 0.8]]) {
    level[name].connect(gain(dry, groups.nature));
    level[name].connect(gain(wet, farIn.nature));
  }

  // One note that glides through these pitches
  function note(to, at, length, pitches, loud, soft = 0.3) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(pitches[0], at);
    pitches.slice(1).forEach((f, i) => o.frequency.exponentialRampToValueAtTime(f, at + (length * (i + 1)) / (pitches.length - 1)));
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + length * soft);
    g.gain.setValueAtTime(loud, at + length * (1 - soft));
    g.gain.linearRampToValueAtTime(0, at + length);
    o.connect(g).connect(to);
    o.start(at);
    o.stop(at + length + 0.01);
  }
  const aside = (to, spread) => {
    const p = ctx.createStereoPanner();
    p.pan.value = rnd(-spread, spread);
    p.connect(to);
    return p;
  };

  const songs = [
    (to, at) => { // two notes, over and over
      const [f, g, n] = [rnd(3900, 4600), rnd(3000, 3500), Math.round(rnd(3, 6))];
      for (let i = 0; i < n; i++) {
        note(to, at + i * 0.31, 0.11, [f, f * 0.98], 0.16);
        note(to, at + i * 0.31 + 0.14, 0.13, [g, g * 1.02], 0.13);
      }
      return n * 0.31;
    },
    (to, at) => { // a quick, wandering warble
      let t = at;
      for (let n = rnd(7, 15); n > 0; n--) {
        const [f, long] = [rnd(2700, 5600), rnd(0.035, 0.13)];
        note(to, t, long, [f, f * rnd(0.75, 1.35), f * rnd(0.8, 1.2)], rnd(0.05, 0.14));
        t += long + rnd(0.01, 0.09);
      }
      return t - at;
    },
    (to, at) => { // slow and like a flute
      let t = at;
      for (let n = rnd(3, 6); n > 0; n--) {
        const [f, long] = [pick([1760, 1980, 2090, 2350, 2640]) * rnd(0.98, 1.02), rnd(0.14, 0.36)];
        note(to, t, long, [f * rnd(0.94, 1), f, f * rnd(0.96, 1.1)], 0.15, 0.2);
        t += long + rnd(0.02, 0.1);
      }
      return t - at;
    },
    (to, at) => { // a dove, far away
      [[0, 0.22, 470], [0.32, 0.5, 520], [0.95, 0.24, 465], [1.3, 0.24, 465]].forEach(([d, long, f]) => note(to, at + d, long, [f * 0.94, f, f * 0.95], 0.13));
      return 1.6;
    },
  ];

  return {
    level, groups, master,
    // near: 0 far away to 1 right above
    thunder(at, near) {
      const s = ctx.createBufferSource();
      s.buffer = brown;
      s.loop = true;
      const g = ctx.createGain();
      const f = filter('lowpass', 180 + 2600 * near * near, 0.4, g);
      f.frequency.setValueAtTime(180 + 2600 * near * near, at);
      f.frequency.exponentialRampToValueAtTime(110, at + 1.1 + near);
      const long = rnd(4, 6.5);
      const steps = 40;
      const shape = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const rise = Math.min(1, t / (0.18 - 0.16 * near));
        shape[i] = i === steps - 1 ? 0 : rise * (1 - t) ** 1.7 * (0.35 + 0.65 * Math.random());
      }
      if (near > 0.5) shape[0] = 0;
      g.gain.setValueCurveAtTime(shape, at, long);
      const out = gain(0.45 + 0.55 * near, groups.weather);
      out.connect(gain(0.5, farIn.weather));
      g.connect(out);
      s.connect(f);
      s.start(at, Math.random() * 6);
      s.stop(at + long + 0.05);
      if (near > 0.55) { // the crack of a close one
        const c = ctx.createBufferSource();
        c.buffer = pink;
        const cg = ctx.createGain();
        const torn = Float32Array.from({ length: 24 }, (_, i) => (i === 23 ? 0 : (1 - i / 23) ** 2 * rnd(0.2, 1)));
        cg.gain.setValueCurveAtTime(torn, at, 0.5);
        c.connect(filter('highpass', 900, 0.4, cg));
        cg.connect(gain(0.8 * near, groups.weather));
        c.start(at, Math.random() * 5);
        c.stop(at + 0.52);
      }
    },
    bird: (at) => pick(songs)(aside(level.birds, 0.8), at),
    owl(at) {
      const to = aside(level.owl, 0.6);
      const f = rnd(330, 390);
      for (const [d, long] of [[0, 0.42], [1.5, 0.12], [1.72, 0.12], [1.95, 0.85]]) note(to, at + d, long, [f * 0.95, f, f * 0.96, f * 0.9], 0.3);
    },
  };
}

/* What plays now */

const LOUD = { rain: 0.85, wind: 0.8, fire: 0.9, crickets: 0.9, birds: 0.8, owl: 0.7 };

export function createSounds() {
  let ctx = null;
  let mix = null;
  let now = null; // what should be heard, or null
  let birdTimer = 0;
  let owlTimer = 0;
  let restTimer = 0;

  const later = (g, value, slow = 0.6) => {
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setTargetAtTime(value, ctx.currentTime, slow);
  };

  function sing() {
    birdTimer = 0;
    if (!now?.birds) return;
    const long = ctx.state === 'running' ? mix.bird(ctx.currentTime + 0.05) : 1;
    birdTimer = setTimeout(sing, (long + rnd(0.6, 6.5) / (0.35 + now.birds)) * 1000);
  }
  function hoot() {
    owlTimer = 0;
    if (!now?.owl) return;
    if (ctx.state === 'running') mix.owl(ctx.currentTime + 0.05);
    owlTimer = setTimeout(hoot, rnd(22, 60) * 1000);
  }

  return {
    // room: the settings, hour: 0 to 24. Call it as often as you like.
    set(room, hour) {
      const heard = room.sound && Object.values(room.sounds).some((s) => s.on && s.level > 0);
      if (!heard) {
        now = null;
        if (!mix || restTimer || ctx.state !== 'running') return;
        later(mix.master, 0, 0.25);
        restTimer = setTimeout(() => ctx.suspend(), 1500); // costs nothing while it is off
        return;
      }
      if (!mix) {
        ctx = new AudioContext();
        mix = createMix(ctx);
      }
      clearTimeout(restTimer);
      restTimer = 0;
      if (ctx.state !== 'running') {
        ctx.resume();
        // A browser waits for a click before it lets a page make sound.
        for (const event of ['pointerdown', 'keydown']) addEventListener(event, () => now && ctx.resume(), { once: true });
      }
      const s = soundsAt(hour, room.weather);
      const loud = (id) => (room.sounds[id].on ? room.sounds[id].level ** 2 : 0); // squared: even steps to the ear
      now = { ...s, birds: loud('nature') && s.birds, owl: loud('nature') && s.owl };
      later(mix.master, 1, 0.4);
      later(mix.groups.weather, loud('weather'), 0.12);
      later(mix.groups.nature, loud('nature'), 0.12);
      later(mix.groups.heater, room.heater ? loud('heater') : 0, 0.2);
      for (const name of ['rain', 'wind', 'crickets', 'birds', 'owl']) later(mix.level[name], s[name] * LOUD[name], 1);
      later(mix.level.fire, LOUD.fire);
      birdTimer ||= setTimeout(sing, 900);
      owlTimer ||= setTimeout(hoot, rnd(4, 14) * 1000);
    },
    thunder(seconds, near) {
      if (now?.thunder && ctx.state === 'running') mix.thunder(ctx.currentTime + seconds, near);
    },
    // For tests: is anything playing, and how loud is each part set?
    state: () => ({ playing: ctx?.state === 'running' && !!now, now }),
  };
}
