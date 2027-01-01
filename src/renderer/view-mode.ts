/**
 * The Simple / Advanced switch pages share (the price check, currency
 * exchange, ...): Simple for a new player, Advanced for every tool. Each page
 * remembers its own pick. The loot filter designer keeps its mode itself
 * (designer.ts) and draws the same switch; the Path of Building page and the
 * crafting overlay have one that looks the same.
 */
export type ViewMode = 'simple' | 'advanced';

const key = (page: string) => `view.${page}`;

/** The view a page opens in: what a test asks for (?view=), else the player's last pick, else Simple. */
export function readView(page: string): ViewMode {
  const asked = new URLSearchParams(location.search).get('view');
  if (asked === 'simple' || asked === 'advanced') return asked;
  try {
    return localStorage.getItem(key(page)) === 'advanced' ? 'advanced' : 'simple';
  } catch {
    return 'simple';
  }
}

export function saveView(page: string, mode: ViewMode): void {
  try {
    localStorage.setItem(key(page), mode);
  } catch {
    // No storage: it still holds until the page closes.
  }
}

/** Both views by name, the one on show lit. `hints` are the tooltips. */
export function drawSwitch(box: HTMLElement, mode: ViewMode, pick: (mode: ViewMode) => void, hints = { simple: 'Just the basics', advanced: 'Every option' }): void {
  if (box.dataset.mode === mode) return;
  box.dataset.mode = mode;
  box.classList.add('view-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Simple or Advanced');
  box.replaceChildren(
    ...(['simple', 'advanced'] as const).map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `view-option${id === mode ? ' on' : ''}`;
      b.dataset.view = id;
      b.textContent = id === 'simple' ? 'Simple' : 'Advanced';
      b.title = hints[id];
      b.setAttribute('aria-pressed', String(id === mode));
      b.addEventListener('click', () => pick(id));
      return b;
    }),
  );
}

/**
 * Draws the switch in `box` and gives `body` the class `simple` or
 * `advanced`. `onChange` runs after each switch.
 */
export function viewSwitch(page: string, box: HTMLElement, onChange: (mode: ViewMode) => void): { readonly mode: ViewMode } {
  const state = { mode: readView(page) };
  const show = () => {
    document.body.classList.toggle('simple', state.mode === 'simple');
    document.body.classList.toggle('advanced', state.mode === 'advanced');
    drawSwitch(box, state.mode, (next) => {
      if (next === state.mode) return;
      state.mode = next;
      saveView(page, next);
      show();
      box.querySelector<HTMLElement>('.view-option.on')?.focus();
      onChange(next);
    });
  };
  show();
  return state;
}
