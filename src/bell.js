// A small brass bell, made on the spot so there is no audio file to ship.
let ctx = null;

export function ring() {
  ctx ??= new AudioContext();
  ctx.resume();
  const out = ctx.createGain();
  out.gain.value = 0.22;
  out.connect(ctx.destination);
  for (const [when, pitch] of [[0, 587], [0.55, 784]]) {
    const start = ctx.currentTime + 0.03 + when;
    for (const [ratio, level, decay] of [[1, 1, 2.8], [2, 0.45, 1.9], [2.76, 0.3, 1.2], [5.4, 0.12, 0.5]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = pitch * ratio;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      osc.connect(gain).connect(out);
      osc.start(start);
      osc.stop(start + decay);
    }
  }
}
