// The room around the candles: what the light is like at an hour of the day and in a kind of weather.
// No drawing here, so it can be tested with plain Node.

export const WEATHERS = [
  { id: 'clear', name: 'Clear', cloud: 0.18, wind: 0.15 },
  { id: 'cloudy', name: 'Cloudy', cloud: 0.8, wind: 0.35 },
  { id: 'rain', name: 'Rain', cloud: 0.94, wind: 0.35, rain: 0.6 },
  { id: 'storm', name: 'Storm', cloud: 1, wind: 1, rain: 1 },
  { id: 'snow', name: 'Snow', cloud: 0.86, wind: 0.3, snow: 1 },
  { id: 'fog', name: 'Fog', cloud: 0.6, wind: 0.08, fog: 1 },
];

export const CANDLES = ['three', 'all', 'none']; // three: the current one between its neighbours
export const SOUNDS = ['weather', 'nature', 'heater'];
export const SCREENS = ['main', 'second', 'both'];

export const defaultRoom = () => ({
  desktop: false, // shown behind the windows of the PC
  screen: 'main',
  timer: true, // the running task is written on the desktop
  candles: 'three',
  play: true, // starting a task brings up the room
  heater: true,
  hour: null, // null follows the clock
  weather: 'clear',
  sound: false,
  sounds: Object.fromEntries(SOUNDS.map((id) => [id, { on: true, level: 0.7 }])),
});

// Take over what makes sense from a saved file and leave the rest as it is.
export function readRoom(saved) {
  const room = defaultRoom();
  if (!saved || typeof saved !== 'object') return room;
  for (const key of ['desktop', 'timer', 'play', 'heater', 'sound']) if (typeof saved[key] === 'boolean') room[key] = saved[key];
  if (SCREENS.includes(saved.screen)) room.screen = saved.screen;
  if (CANDLES.includes(saved.candles)) room.candles = saved.candles;
  if (WEATHERS.some((w) => w.id === saved.weather)) room.weather = saved.weather;
  if (Number.isFinite(saved.hour) && saved.hour >= 0 && saved.hour <= 24) room.hour = saved.hour;
  for (const id of SOUNDS) {
    const s = saved.sounds?.[id];
    if (typeof s?.on === 'boolean') room.sounds[id].on = s.on;
    if (Number.isFinite(s?.level)) room.sounds[id].level = Math.min(1, Math.max(0, s.level));
  }
  return room;
}

export const hourOf = (room, now) => {
  if (room.hour !== null) return room.hour % 24;
  const d = new Date(now);
  return d.getHours() + d.getMinutes() / 60;
};

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const linear = (hex) => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => mix(v, b[i], k)) : a + (b - a) * k);
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// hour: sky above, sky at the horizon, wall, desk, window frame, light on the candles
const HOURS = [
  [0, '#0A1430', '#1C2E52', '#17343A', '#33241C', '#3A5055', [0.3, 0.36, 0.45]],
  [4.8, '#101E40', '#33416B', '#1A383E', '#38281F', '#3E555A', [0.32, 0.38, 0.47]],
  [6.2, '#5E80B4', '#F4B48C', '#80968F', '#85603F', '#B9B2A2', [0.74, 0.68, 0.64]],
  [8, '#78AEDD', '#F2E4C8', '#BFD0C4', '#B48659', '#EDE7D8', [0.97, 0.95, 0.9]],
  [12.5, '#5B9DDA', '#CDE5F1', '#CCDBD0', '#BC9064', '#F2EEE2', [1, 1, 1]],
  [16.3, '#6AA2D3', '#F1DFB8', '#CBD2BE', '#BD8C5C', '#F0E6D0', [1, 0.95, 0.86]],
  [18, '#5D6DA3', '#F79A5C', '#A59A86', '#94633F', '#D9B898', [0.86, 0.68, 0.54]],
  [19.1, '#2B3868', '#A8637A', '#42555E', '#55392A', '#7A7278', [0.5, 0.46, 0.5]],
  [20.6, '#0D1834', '#24365C', '#19363C', '#36261D', '#3D5358', [0.32, 0.37, 0.46]],
  [24, '#0A1430', '#1C2E52', '#17343A', '#33241C', '#3A5055', [0.3, 0.36, 0.45]],
].map(([hour, ...looks]) => [hour, looks.map((v) => (typeof v === 'string' ? linear(v) : v))]);

const grey = (c) => c[0] * 0.25 + c[1] * 0.6 + c[2] * 0.15;

// Everything the picture needs to know about an hour (0 to 24) and a weather. All colours are linear.
export function airAt(hour, weatherId) {
  const w = { rain: 0, snow: 0, fog: 0, ...(WEATHERS.find((x) => x.id === weatherId) ?? WEATHERS[0]) };
  const i = Math.max(1, HOURS.findIndex(([h]) => h >= hour));
  const [[h0, a], [h1, b]] = [HOURS[i - 1], HOURS[i]];
  let [top, low, wall, desk, frame, light] = mix(a, b, (hour - h0) / (h1 - h0));
  const day = smooth(5, 7.6, hour) * (1 - smooth(17.2, 19.8, hour));

  // Clouds take the colour out of the sky, and some of the light out of the room.
  const cover = smooth(0.3, 1, w.cloud);
  const tint = mix([0.66, 0.92, 1.5], [0.94, 1, 1.08], day); // clouds stay blue at night
  const dull = [grey(top), grey(low)].map((g) => tint.map((v) => v * g));
  top = mix(top, mix(dull[0], dull[1], 0.45), cover * 0.86);
  low = mix(low, dull[1], cover * 0.72);
  const heavy = w.rain * 0.34 + w.fog * 0.05;
  top = top.map((v) => v * (1 - heavy));
  low = low.map((v) => v * (1 - heavy * 0.8));
  const less = 1 - cover * 0.14 - w.rain * 0.2 + w.snow * 0.08;
  const cool = [1 - cover * 0.03, 1, 1 + cover * 0.03];
  const inside = (c) => c.map((v, k) => v * less * cool[k]);

  // The sun crosses the window during the day, the moon at night. x and y: from the middle of the window, in half heights.
  const sunWay = (hour - 6) / 12;
  const moonWay = ((hour + 24 - 18.6) % 24) / 11;
  const seen = 1 - smooth(0.35, 0.8, w.cloud);
  return {
    top, low,
    wall: inside(wall), desk: inside(desk), frame: inside(frame), light: inside(light),
    night: 1 - day,
    sun: [-1.35 + 2.7 * sunWay, -0.62 + 1.42 * Math.sin(Math.PI * Math.min(1, Math.max(0, sunWay))), sunWay > -0.06 && sunWay < 1.06 ? seen : 0],
    sunColor: mix([1, 0.5, 0.2], [1, 0.93, 0.78], smooth(0, 0.35, Math.sin(Math.PI * Math.min(1, Math.max(0, sunWay))))),
    moon: [-1.2 + 2.2 * moonWay, -0.25 + 0.95 * Math.sin(Math.PI * Math.min(1, moonWay)), moonWay < 1.05 ? seen * (1 - day) : 0],
    stars: (1 - day) * seen,
    cloud: w.cloud, rain: w.rain, snow: w.snow, fog: w.fog, wind: w.wind,
  };
}

// Which sounds belong to an hour and a weather. Each is 0 to 1.
export function soundsAt(hour, weatherId) {
  const w = { rain: 0, snow: 0, fog: 0, ...(WEATHERS.find((x) => x.id === weatherId) ?? WEATHERS[0]) };
  const dry = w.rain || w.snow ? 0 : 1 - w.fog * 0.45;
  const day = smooth(4.8, 6.2, hour) * (1 - smooth(17.8, 19.2, hour));
  const morning = smooth(4.6, 5.8, hour) * (1 - smooth(9, 12, hour));
  return {
    rain: w.rain,
    wind: w.wind,
    thunder: weatherId === 'storm' ? 1 : 0,
    birds: dry * day * (0.45 + 0.55 * morning),
    crickets: dry * smooth(18.3, 20.2, hour) + dry * (1 - smooth(3.5, 5.4, hour)),
    owl: dry * (smooth(20.5, 22, hour) + 1 - smooth(3, 4.6, hour)),
  };
}
