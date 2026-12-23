/**
 * The biome panel (Ctrl+Q over a map on the Atlas), in two views: what the
 * hovered map's biomes do for it with the player's Atlas passives, and the
 * picker where the player marks which of those passives they have.
 * src/main/biome-panel.ts sends a BiomePanelState over `window.biomes` and
 * saves the picks; the rules are in src/core/atlas/map-biomes.ts.
 */
import type { BiomePassive, BiomeSection } from '../../core/atlas/map-biomes';
import type { BiomePanelState, BiomesBridge } from '../../shared/biomes-ipc';

declare global {
  interface Window {
    biomes: BiomesBridge;
  }
}

const api = window.biomes;
const titlebar = document.getElementById('titlebar')!;
const title = document.getElementById('title')!;
const content = document.getElementById('content')!;
const footer = document.getElementById('footer')!;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) if (child) node.append(child);
  return node;
}

function button(cls: string, onClick: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** "Vaal City" to "vaal-city", for the biome's colour (biomes.css). */
const slug = (biome: string) => biome.toLowerCase().replace(/\s+/g, '-');

function biomeTag(biome: string, cls = ''): HTMLElement {
  return el('span', `biome b-${slug(biome)} ${cls}`.trim(), biome);
}

/** A passive's art. Without a connection it is left out and the name does the work. */
function art(icon: string | undefined): HTMLElement {
  const frame = el('span', 'passive-art');
  if (icon) {
    const img = el('img');
    img.alt = '';
    img.src = icon;
    img.addEventListener('error', () => img.remove());
    frame.append(img);
  }
  return frame;
}

/** An option's number, as the game shows it on the node. */
const optionNumber = (n: number) => el('span', 'option-number', String(n));

// ---------------------------------------------------------------- the hovered map

function sectionView(section: BiomeSection): HTMLElement {
  const head = el('div', 'section-head', biomeTag(section.biome), section.from ? el('span', 'from', `from ${section.from}`) : null);
  const effects = section.effects.map((e) =>
    el(
      'div',
      'effect',
      art(e.icon),
      el(
        'div',
        'effect-body',
        el('div', 'effect-name', e.node, e.option ? optionNumber(e.option.number) : null, e.option ? el('span', 'option-name', e.option.name) : null),
        ...e.lines.map((line) => el('div', 'effect-line', line)),
      ),
    ),
  );
  const missing = section.missing.length ? el('div', 'missing', `Not taken: ${section.missing.join(', ')}`) : null;
  // Oceans and islands: passives only give them a second biome.
  const none = !effects.length && !missing ? el('div', 'missing', 'No bonuses of its own.') : null;
  return el('section', 'card section', head, ...effects, missing, none);
}

function renderMap(state: BiomePanelState): void {
  title.textContent = state.map.name || 'Map biomes';
  const { sections, city } = state.report;
  if (!sections.length) {
    content.replaceChildren(el('div', 'missing', `Its biome was read as "${state.map.biomeText}", which isn't one the app knows.`));
  } else {
    content.replaceChildren(
      ...sections.map(sectionView),
      ...(city ? [el('div', 'missing', "If it's invaded, the invading faction's biome bonuses count too.")] : []),
    );
  }
  footer.replaceChildren(
    button('panel-button', () => api.setView('picker'), 'Edit my passives'),
    el('span', 'hint', `${state.hotkey} hides`),
  );
}

// ---------------------------------------------------------------- the picker

const keyOf = (p: BiomePassive, option?: string) => (option ? `${p.node}: ${option}` : p.node);

/** Marks or unmarks a passive; picking another option of a choice passive replaces the one before. */
function toggle(state: BiomePanelState, passive: BiomePassive, option?: string): void {
  const key = keyOf(passive, option);
  const others = state.taken.filter((t) => t !== passive.node && !t.startsWith(`${passive.node}: `));
  api.setTaken(state.taken.includes(key) ? others : [...others, key]);
}

/** What the picker calls a passive: just "Adept" or "Mastery" beside its biome's name, else its full name. */
function passiveLabel(passive: BiomePassive): string {
  return passive.group !== 'extra' && passive.node.startsWith(`${passive.group} `) ? passive.node.slice(passive.group.length + 1) : passive.node;
}

/** What the picker calls an option: its biome where that is what it picks, else its own name. */
function optionLabel(passive: BiomePassive, option: { name: string; lines: string[] }): string {
  return passive.group === 'extra' ? option.lines[0]! : option.name;
}

function passiveRow(state: BiomePanelState, passive: BiomePassive): HTMLElement {
  if (!passive.options) {
    const on = state.taken.includes(passive.node);
    const b = button(`pick${on ? ' on' : ''}`, () => toggle(state, passive), art(passive.icon), el('span', 'pick-name', passiveLabel(passive)));
    b.title = [passive.node, ...passive.lines].join('\n');
    b.setAttribute('aria-label', passive.node);
    b.setAttribute('aria-pressed', String(on));
    return b;
  }
  const taken = passive.options.some((o) => state.taken.includes(keyOf(passive, o.name)));
  const options = passive.options.map((o, i) => {
    const on = state.taken.includes(keyOf(passive, o.name));
    const label = optionLabel(passive, o);
    const b = button(
      `option${on ? ' on' : ''}${passive.group === 'extra' ? ` b-${slug(label)}` : ''}`,
      () => toggle(state, passive, o.name),
      optionNumber(i + 1),
      label,
    );
    b.title = passive.group === 'extra' ? `${o.name}: also counts as ${label}` : o.lines.join('\n');
    b.setAttribute('aria-pressed', String(on));
    return b;
  });
  const name = el('span', 'pick-name', passiveLabel(passive));
  name.title = [passive.node, ...passive.lines].join('\n');
  return el('div', `pick choice${taken ? ' on' : ''}`, art(passive.icon), name, el('div', 'options', ...options));
}

function group(name: string | HTMLElement, note: string, rows: HTMLElement[], cls = ''): HTMLElement {
  return el('section', `card group ${cls}`.trim(), el('div', 'group-head', name, note ? el('span', 'from', note) : null), el('div', 'group-rows', ...rows));
}

function renderPicker(state: BiomePanelState): void {
  title.textContent = 'Which of these Atlas passives do you have?';
  const rows = (g: BiomePassive['group']) => state.passives.filter((p) => p.group === g).map((p) => passiveRow(state, p));
  const terrains = [...new Set(state.passives.map((p) => p.group))].filter((g) => g !== 'extra' && g !== 'City');
  const scroll = content.scrollTop;
  content.replaceChildren(
    group('A second biome', 'Oceans, islands and cities then get its bonuses too', rows('extra'), 'extra'),
    ...terrains.map((t) => group(biomeTag(t), '', rows(t), 'terrain')),
    group('Cities', '', rows('City'), 'cities'),
  );
  content.scrollTop = scroll;
  footer.replaceChildren(
    button('panel-button primary', () => api.setView('map'), 'Done'),
    el('span', 'hint', 'Click the option number your tree shows. Saved as you click.'),
  );
}

// ---------------------------------------------------------------- shell

/** Asks main to size the window to the content. */
function fit(): void {
  requestAnimationFrame(() => {
    const border = 2;
    api.resize(titlebar.offsetHeight + content.scrollHeight + footer.offsetHeight + border);
  });
}

document.getElementById('close')!.addEventListener('click', () => api.close());

api.onState((state) => {
  document.body.dataset.view = state.view;
  if (state.view === 'picker') renderPicker(state);
  else renderMap(state);
  fit();
});
// The width changes with the view after the content is drawn, and rewraps it.
window.addEventListener('resize', fit);
