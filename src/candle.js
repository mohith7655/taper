// Draws one candle as an SVG whose origin is the middle of its base. Up is negative y.

const NS = 'http://www.w3.org/2000/svg';
export const CUP = 9; // height of the holder's cup; the visible wax starts above it
const BASE_W = 24;
const TIP_W = 15;

function node(name, attrs = {}, parent) {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
}

const r = (n) => Math.round(n * 100) / 100;

// The wax: a taper that narrows upward. Burning removes the narrow end first.
function waxPath(h, full, burned) {
  const top = -(h + CUP);
  const wb = BASE_W / 2;
  const wt = (BASE_W - (BASE_W - TIP_W) * Math.min(1, h / Math.max(full, 1))) / 2;
  if (burned) {
    const lip = Math.min(3, h / 2);
    return `M${-wb} 0L${r(-wt)} ${r(top + lip)}Q${r(-wt)} ${r(top)} ${r(-wt + 3)} ${r(top)}Q0 ${r(top + 3)} ${r(wt - 3)} ${r(top)}Q${r(wt)} ${r(top)} ${r(wt)} ${r(top + lip)}L${wb} 0Z`;
  }
  const s = Math.min(16, h * 0.5);
  return `M${-wb} 0L${r(-wt)} ${r(top + s)}C${r(-wt)} ${r(top + s * 0.35)} -3.5 ${r(top + 1)} -2 ${r(top)}L2 ${r(top)}C3.5 ${r(top + 1)} ${r(wt)} ${r(top + s * 0.35)} ${r(wt)} ${r(top + s)}L${wb} 0Z`;
}

function dripPath(side, wt, top, len) {
  const x = side * wt;
  const out = side * 2.1;
  const inn = side * -3.2;
  return `M${r(x + inn)} ${r(top + 1)}Q${r(x + out * 0.6)} ${r(top)} ${r(x + out * 0.7)} ${r(top + 6)}L${r(x + out)} ${r(top + len - 4)}Q${r(x + out)} ${r(top + len)} ${r(x)} ${r(top + len)}Q${r(x + inn * 0.7)} ${r(top + len)} ${r(x + inn * 0.7)} ${r(top + len - 5)}Z`;
}

function seedFrom(text) {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 1000) / 1000;
}

export function createCandle(id) {
  const seed = seedFrom(id);
  const svg = node('svg', { class: 'wax', width: 1, height: 1, 'aria-hidden': 'true', focusable: 'false' });

  const taper = node('g', {}, svg);
  node('ellipse', { cx: 0, cy: 3, rx: 34, ry: 5, class: 'contact' }, taper);
  node('path', { d: 'M-25 0Q-24 5 -14 5L14 5Q24 5 25 0Z', fill: 'url(#brass)' }, taper);
  const body = node('path', {}, taper);
  const shade = node('path', { fill: 'url(#wax-shade)' }, taper);
  const drips = [node('path', {}, taper), node('path', {}, taper)];
  const dripShades = drips.map(() => node('path', { fill: '#fff', opacity: 0.1 }, taper));
  const warm = node('path', { fill: 'url(#wax-warm)', class: 'warm' }, taper);
  const warmDrips = drips.map(() => node('path', { fill: 'url(#wax-warm)', class: 'warm' }, taper));
  node('path', { d: 'M-14 -9L14 -9L12.5 1L-12.5 1Z', fill: 'url(#brass)' }, taper);
  node('path', { d: 'M-25 0L25 0', stroke: '#fff', 'stroke-opacity': 0.35, 'stroke-width': 1 }, taper);

  // A task with no limit is a tealight: it stays the same height however long it burns.
  const glass = node('g', {}, svg);
  node('ellipse', { cx: 0, cy: 1, rx: 30, ry: 5, class: 'contact' }, glass);
  const pot = node('path', { d: 'M-18 -1L-18.6 -20L18.6 -20L18 -1Q18 1 16 1L-16 1Q-18 1 -18 -1Z' }, glass);
  node('path', { d: 'M-18 -1L-18.6 -20L18.6 -20L18 -1Q18 1 16 1L-16 1Q-18 1 -18 -1Z', fill: 'url(#wax-shade)' }, glass);
  node('path', { d: 'M-18.6 -20L18.6 -20L18.3 -9L-18.3 -9Z', fill: 'url(#wax-warm)', class: 'warm' }, glass);

  const top = node('g', {}, svg);
  node('path', { d: 'M0 1Q-0.8 -4 0.6 -8', class: 'wick' }, top);
  node('path', { d: 'M0 0C-7 -16 9 -28 1 -46C-7 -63 8 -76 2 -96', class: 'smoke' }, top);
  const flame = node('g', { class: 'flame' }, top);
  flame.style.animationDelay = `${-seed * 3}s`;
  node('path', { d: 'M0.5 -44C3 -31 9.5 -22 9.5 -12C9.5 -5 5 -1 0 -1C-5 -1 -9.5 -5 -9.5 -12C-9.5 -22 -2 -31 0.5 -44Z', fill: 'url(#flame-outer)' }, flame);
  node('path', { d: 'M0.3 -31C2 -23 5.4 -18 5.4 -11C5.4 -6 3 -3 0 -3C-3 -3 -5.4 -6 -5.4 -11C-5.4 -18 -1.4 -23 0.3 -31Z', fill: '#FFF8DC' }, flame);
  node('ellipse', { cx: 0, cy: -3.5, rx: 5.5, ry: 3, fill: '#5F86D8', opacity: 0.45 }, flame);

  const front = node('g', {}, svg);
  node('path', { d: 'M-20 0L-22 -50M20 0L22 -50', stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': 1.5, fill: 'none' }, front);
  node('path', { d: 'M-22 -50L22 -50L20 0Q20 3 17 3L-17 3Q-20 3 -20 0Z', fill: '#fff', 'fill-opacity': 0.13, stroke: '#fff', 'stroke-opacity': 0.45 }, front);
  node('path', { d: 'M-16 -44L-14.8 -6', stroke: '#fff', 'stroke-opacity': 0.55, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, front);

  let last = '';
  return {
    svg,
    // Returns how far above the base the flame sits.
    draw({ h, full, color, burned, openEnded }) {
      const wick = openEnded ? 20 : h + CUP;
      const key = `${r(h)}|${r(full)}|${color}|${burned}|${openEnded}`;
      if (key === last) return wick;
      last = key;
      taper.style.display = openEnded ? 'none' : '';
      glass.style.display = openEnded ? '' : 'none';
      front.style.display = openEnded ? '' : 'none';
      top.setAttribute('transform', `translate(0 ${r(-wick + (burned && !openEnded ? 1.5 : 0))})`);
      if (openEnded) {
        pot.setAttribute('fill', color);
        return wick;
      }
      const d = waxPath(h, full, burned);
      body.setAttribute('d', d);
      body.setAttribute('fill', color);
      shade.setAttribute('d', d);
      // The lit part of the wax: only the top stretch, so the glow hugs the flame.
      const glow = Math.min(h + CUP, 120);
      const wt = (BASE_W - (BASE_W - TIP_W) * Math.min(1, h / Math.max(full, 1))) / 2;
      const wLow = wt + ((BASE_W / 2 - wt) * glow) / Math.max(h + CUP, 1);
      warm.setAttribute('d', `M${r(-wt)} ${r(-wick + 1)}L${r(wt)} ${r(-wick + 1)}L${r(wLow)} ${r(-wick + glow)}L${r(-wLow)} ${r(-wick + glow)}Z`);
      const room = h - 8;
      const usedUp = Math.min(1, (full - h) / Math.max(full * 0.35, 1));
      const lens = [26 + seed * 40, 10 + (1 - seed) * 14].map((n) => Math.min(n * (0.45 + 0.55 * usedUp), room));
      const firstSide = seed > 0.5 ? 1 : -1;
      drips.forEach((el, i) => {
        const show = burned && lens[i] > 8;
        const path = show ? dripPath(i ? -firstSide : firstSide, wt, -wick, lens[i]) : '';
        el.setAttribute('d', path);
        el.setAttribute('fill', color);
        dripShades[i].setAttribute('d', path);
        warmDrips[i].setAttribute('d', path);
      });
      return wick;
    },
    smoke() {
      svg.classList.remove('smoking');
      void svg.getBoundingClientRect();
      svg.classList.add('smoking');
      setTimeout(() => svg.classList.remove('smoking'), 2600);
    },
  };
}

// Gradients shared by every candle on the page.
export function installPaint() {
  const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true' });
  svg.style.position = 'absolute';
  const defs = node('defs', {}, svg);
  const gradient = (id, vertical, stops) => {
    const g = node('linearGradient', { id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: vertical ? 1 : 0 }, defs);
    for (const [offset, color, opacity = 1] of stops) node('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, g);
  };
  gradient('wax-shade', false, [[0, '#0B1F2A', 0.34], [0.28, '#fff', 0.1], [0.42, '#fff', 0.3], [0.6, '#fff', 0], [1, '#0B1F2A', 0.42]]);
  gradient('wax-warm', true, [[0, '#FFE9A8', 0.95], [0.22, '#FFC468', 0.6], [0.6, '#FF9C48', 0.18], [1, '#FF9C48', 0]]);
  gradient('brass', false, [[0, '#6E5221'], [0.3, '#E3BF73'], [0.45, '#F6E0A6'], [0.7, '#A67C35'], [1, '#5C431A']]);
  gradient('flame-outer', true, [[0, '#FF9A3A', 0.75], [0.35, '#FFBE4A'], [0.75, '#FFE08A'], [1, '#FFD98A', 0.8]]);
  document.body.append(svg);
}
