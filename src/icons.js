const paths = {
  play: '<path d="M7 4.8v10.4c0 .6.7 1 1.2.6l7.6-5.2a.75.75 0 0 0 0-1.2L8.2 4.2C7.7 3.8 7 4.2 7 4.8Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="5.5" y="4.5" width="3.2" height="11" rx="1.2" fill="currentColor" stroke="none"/><rect x="11.3" y="4.5" width="3.2" height="11" rx="1.2" fill="currentColor" stroke="none"/>',
  check: '<path d="m5 10.5 3.4 3.4L15 7"/>',
  edit: '<path d="M4.5 15.5 5.3 12l7.9-7.9a1.5 1.5 0 0 1 2.1 0l.6.6a1.5 1.5 0 0 1 0 2.1L8 14.7l-3.5.8Z"/>',
  plus: '<path d="M10 4.5v11M4.5 10h11"/>',
  soundOn: '<path d="M4 8v4h2.5l3.5 3V5L6.5 8H4Z"/><path d="M12.8 7.5a3.6 3.6 0 0 1 0 5M15 5.5a6.5 6.5 0 0 1 0 9"/>',
  soundOff: '<path d="M4 8v4h2.5l3.5 3V5L6.5 8H4Z"/><path d="m13 8 4 4m0-4-4 4"/>',
  dim: '<path d="M15.5 11.8A6 6 0 0 1 8.2 4.5a6 6 0 1 0 7.3 7.3Z"/>',
  mini: '<rect x="3" y="4" width="14" height="12" rx="2"/><rect x="10" y="9.5" width="5" height="4.5" rx="1" fill="currentColor" stroke="none"/>',
  expand: '<path d="M11.5 4.5h4v4M8.5 15.5h-4v-4M15.5 4.5l-4.7 4.7M4.5 15.5l4.7-4.7"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
