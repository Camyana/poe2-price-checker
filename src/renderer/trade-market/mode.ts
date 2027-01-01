/**
 * The Path of Building page's two faces, and Compare's on both pages: Simple
 * (pictures, one answer, few words; what everyone starts with) and Advanced
 * (every number and tool). The choice is kept, and shared between the pages.
 */
import { el } from './doll';

export type PageMode = 'simple' | 'advanced';

const KEY = 'pob-mode';
const read = (raw: string | null): PageMode | undefined => (raw === 'simple' || raw === 'advanced' ? raw : undefined);

// Tests read the pages' modules without a page.
const page = typeof window !== 'undefined';
let mode: PageMode = (page ? (read(new URLSearchParams(location.search).get('mode')) ?? read(localStorage.getItem(KEY))) : undefined) ?? 'simple';
const listeners: (() => void)[] = [];

export const isSimple = (): boolean => mode === 'simple';

/** The page's class, for the style sheets: `mode-simple` or `mode-advanced`. */
export function paintMode(): void {
  document.body.classList.toggle('mode-simple', mode === 'simple');
  document.body.classList.toggle('mode-advanced', mode === 'advanced');
}

export function setMode(next: PageMode): void {
  if (next === mode) return;
  mode = next;
  localStorage.setItem(KEY, next);
  paintMode();
  for (const fn of listeners) fn();
}

export function onMode(fn: () => void): void {
  listeners.push(fn);
}

// The other page switched.
if (page) {
  addEventListener('storage', (e) => {
    const next = e.key === KEY ? read(e.newValue) : undefined;
    if (next) setMode(next);
  });
}

/** The switch, for a page's top right corner. */
export function modeSwitch(): HTMLElement {
  const box = el('div', 'mode-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'How much to show');
  const buttons = (
    [
      ['simple', 'Simple', 'The easy view: pictures and one clear answer'],
      ['advanced', 'Advanced', 'Every number and every tool'],
    ] as const
  ).map(([id, label, hint]) => {
    const b = el('button', 'mode-option', label);
    b.type = 'button';
    b.dataset.mode = id;
    b.title = hint;
    b.addEventListener('click', () => setMode(id));
    return b;
  });
  const paint = () => {
    for (const b of buttons) {
      const on = b.dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  onMode(paint);
  paint();
  box.append(...buttons);
  return box;
}
