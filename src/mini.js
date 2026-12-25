import { createCandle, installPaint } from './candle.js';
import { setClock } from './clock.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const TALL = 104;

installPaint();
const art = createCandle('mini');
$('candle').append(art.svg);
$('expand').innerHTML = icon('expand');

let status = 'none';

function show(s) {
  const was = status;
  status = s?.status ?? 'none';
  document.documentElement.classList.toggle('dusk', !!s?.dusk);
  $('wall').classList.toggle('lit', status === 'running');
  $('candle').classList.toggle('burning', status === 'running');
  $('candle').hidden = !s;
  $('toggle').hidden = $('done').hidden = !s;
  $('title').textContent = s ? s.title : 'Nothing left to do';
  $('title').title = $('title').textContent;
  setClock($('clock'), s ? s.clock : 'All done', !s || status === 'up');
  if (!s) return;
  $('toggle').textContent = { running: 'Pause', paused: 'Resume', up: 'Add 5 min', fresh: 'Start' }[status];
  const wick = art.draw({ h: Math.max(3, s.left * TALL), full: TALL, color: s.color, burned: status !== 'fresh', openEnded: s.openEnded });
  $('halo').style.transform = `translate(${$('wall').clientWidth / 2}px, ${$('wall').clientHeight - 32 - wick}px)`;
  if (was === 'running' && status !== 'running') art.smoke();
}

$('toggle').addEventListener('click', () => desktop.sendMiniCommand(status === 'up' ? 'more' : 'toggle'));
$('done').addEventListener('click', () => desktop.sendMiniCommand('done'));
$('expand').addEventListener('click', () => desktop.closeMini());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'm')) desktop.closeMini();
  if (e.key === ' ' && document.activeElement === document.body) {
    e.preventDefault();
    desktop.sendMiniCommand(status === 'up' ? 'more' : 'toggle');
  }
});

desktop.onMiniState(show);
show(await desktop.miniHello());
