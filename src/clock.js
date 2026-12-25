// Shows a time with one fixed-width cell per digit, so it does not wobble as it counts.
export function setClock(el, text, words = false) {
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  el.setAttribute('aria-label', text);
  el.classList.toggle('words', words);
  if (words) {
    el.textContent = text;
    return;
  }
  el.replaceChildren(...[...text].map((c) => {
    const cell = document.createElement('span');
    cell.textContent = c;
    cell.setAttribute('aria-hidden', 'true');
    if (c === ':') cell.className = 'colon';
    return cell;
  }));
}
