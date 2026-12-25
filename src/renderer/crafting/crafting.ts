/**
 * The crafting simulator (Ctrl+T over an item): a frame with two screens.
 * Craft (craft-view.ts) tries currencies on a copy of the hovered item;
 * Find a path (plan-view.ts) looks for the cheapest way to an item with the
 * stats the player wants, and goes along it step by step.
 * src/main/craft-overlay.ts sends the item's text and the prices over
 * `window.crafting`.
 */
import { bundledCraftPools, importItem, type CraftItem } from '../../core/crafting';
import { OVERLAY_SCALE } from '../../core/appearance';
import type { CraftingBridge, CraftingItemState } from '../../shared/crafting-ipc';
import { connectCraft, craftHeight, craftOn, craftTools, renderCraft } from './craft-view';
import { button } from './dom';
import { PathScreen } from './plan-view';
import { setPrices } from './shared';

declare global {
  interface Window {
    crafting: CraftingBridge;
  }
}

const api = window.crafting;
const byId = (id: string) => document.getElementById(id)!;
const app = byId('app');
const topbar = byId('topbar');
const modes = byId('modes');
const tools = byId('tools');
const messageLine = byId('message');
const sim = byId('sim');
const pathView = byId('path');

type Mode = 'craft' | 'path';
const MODES: [Mode, string, string][] = [
  ['craft', 'Craft', 'Try currencies on a copy of your item'],
  ['path', 'Find a path', 'Pick the stats you want and get the cheapest way to them'],
];
const MODE_KEY = 'crafting.mode';
let mode: Mode = localStorage.getItem(MODE_KEY) === 'path' ? 'path' : 'craft';

let loadedText: string | undefined;
let loaded = false;
let message = '';

const path = new PathScreen({
  target: byId('target'),
  steps: byId('route'),
  rendered: fit,
  openInCraft(item) {
    craftOn(item);
    open('craft');
  },
});
connectCraft({ render: renderTop, fit });

// ---------------------------------------------------------------- the frame

function open(next: Mode): void {
  mode = next;
  localStorage.setItem(MODE_KEY, next);
  render();
}

function renderTop(): void {
  modes.replaceChildren(
    ...MODES.map(([id, name, what]) => {
      const b = button('mode', () => open(id), name);
      b.setAttribute('aria-selected', String(id === mode));
      b.setAttribute('role', 'tab');
      b.title = what;
      return b;
    }),
  );
  tools.replaceChildren(...(loaded && mode === 'craft' ? craftTools() : []));
}

function render(): void {
  renderTop();
  app.classList.toggle('no-item', !loaded);
  app.dataset.mode = mode;
  messageLine.textContent = loaded ? '' : message;
  if (loaded) (mode === 'craft' ? renderCraft : () => path.render())();
  fit();
}

/** Asks main to size the window to the content. */
function fit(): void {
  requestAnimationFrame(() => {
    const gap = parseFloat(getComputedStyle(app).rowGap) || 0;
    const above = topbar.offsetHeight + gap;
    if (!loaded) return api.resize({ width: topbar.offsetWidth, height: above + messageLine.offsetHeight });
    const screen = mode === 'craft' ? sim : pathView;
    const columns = [...screen.children].filter((c): c is HTMLElement => (c as HTMLElement).offsetWidth > 0);
    const between = parseFloat(getComputedStyle(screen).columnGap) || 0;
    const width = columns.reduce((sum, c) => sum + c.offsetWidth, between * (columns.length - 1));
    const height = mode === 'craft' ? craftHeight() : parseFloat(getComputedStyle(screen).getPropertyValue('--path-height')) * textScale();
    api.resize({ width, height: above + height });
  });
}

const textScale = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) || 1;

byId('close').addEventListener('click', () => api.close());

// ---------------------------------------------------------------- the size slider

const sizeSlider = byId('size') as HTMLInputElement;
const sizeValue = byId('size-value');
sizeSlider.min = String(OVERLAY_SCALE.min);
sizeSlider.max = String(OVERLAY_SCALE.max);
sizeSlider.step = String(OVERLAY_SCALE.step);

function showScale(scale: number): void {
  sizeSlider.value = String(scale);
  sizeValue.textContent = `${Math.round(scale * 100)}%`;
}

// The size follows once the slider is let go: resizing under the pointer would move the slider away from it.
sizeSlider.addEventListener('input', () => showScale(sizeSlider.valueAsNumber));
sizeSlider.addEventListener('change', () => api.setScale(sizeSlider.valueAsNumber));
sizeValue.addEventListener('click', () => {
  showScale(OVERLAY_SCALE.default);
  api.setScale(OVERLAY_SCALE.default);
});

// ---------------------------------------------------------------- loading an item

function load(state: CraftingItemState): void {
  showScale(state.scale);
  if (!state.text) {
    if (!loaded) message = `Hover an item in game and press ${state.hotkey} to craft on a copy of it.`;
    return render();
  }
  // The same item again: carry on where the player left off.
  if (state.text === loadedText && loaded) return render();
  loadedText = state.text;
  let item: CraftItem | undefined;
  try {
    item = importItem(bundledCraftPools(), state.text);
  } catch (err) {
    message = err instanceof Error ? err.message : String(err);
  }
  loaded = !!item;
  if (item) {
    craftOn(item);
    path.hover(item);
  }
  render();
}

api.onItem(load);
api.onPrices((next) => {
  setPrices(next);
  if (loaded) render();
});
