/**
 * The crafting simulator (Ctrl+T over an item): a frame with two screens.
 * Craft (craft-view.ts) tries currencies on a copy of the hovered item;
 * Find a path (plan-view.ts) looks for the cheapest way to an item with the
 * stats the player wants, and goes along it step by step.
 *
 * Both open in the simple view, for someone new to crafting: "Try it"
 * (simple-craft.ts) and "Plan it" (simple-plan.ts). The switch at the top
 * right brings up the full screens, with the same craft and the same plan.
 * src/main/craft-overlay.ts sends the item's text and the prices over
 * `window.crafting`.
 */
import { bundledCraftPools, importItem, type CraftItem } from '../../core/crafting';
import { OVERLAY_SCALE } from '../../core/appearance';
import type { CraftingBridge, CraftingItemState } from '../../shared/crafting-ipc';
import { connectCraft, craftHeight, craftOn, craftTools, renderCraft, showSimple } from './craft-view';
import { button, el, pressed } from './dom';
import { keys } from './pictures';
import { PathScreen } from './plan-view';
import { setPrices } from './shared';
import { drawSimpleCraft, resetSimpleCraft } from './simple-craft';
import { drawSimplePlan, planProgress } from './simple-plan';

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
const simpleView = byId('simple');
const views = byId('views');

type View = 'simple' | 'advanced';
const VIEWS: [View, string, string][] = [
  ['simple', 'Simple', 'Just the basics, in pictures'],
  ['advanced', 'Advanced', 'Every currency, omen, weight and setting'],
];
const VIEW_KEY = 'crafting.view';
let view: View = localStorage.getItem(VIEW_KEY) === 'advanced' ? 'advanced' : 'simple';

type Mode = 'craft' | 'path';
/** With the name in each view, and what it's for. */
const MODES: [Mode, Record<View, string>, string][] = [
  ['craft', { simple: 'Try it', advanced: 'Craft' }, 'Try orbs on a copy of your item'],
  ['path', { simple: 'Plan it', advanced: 'Find a path' }, 'Pick the stats you want, see the cheapest way to them'],
];
const MODE_KEY = 'crafting.mode';
let mode: Mode = localStorage.getItem(MODE_KEY) === 'path' ? 'path' : 'craft';

let loadedText: string | undefined;
let loaded = false;
/** Why an item can't be crafted. */
let message = '';
let hotkey = 'Ctrl+T';

const path = new PathScreen({
  target: byId('target'),
  steps: byId('route'),
  rendered: fit,
  openInCraft(item) {
    craftOn(item);
    resetSimpleCraft();
    open('craft');
  },
});
connectCraft({ render: renderTop, fit });
applyView();

// ---------------------------------------------------------------- the frame

function open(next: Mode): void {
  mode = next;
  localStorage.setItem(MODE_KEY, next);
  render();
}

function look(next: View): void {
  view = next;
  localStorage.setItem(VIEW_KEY, next);
  applyView();
  render();
}

function applyView(): void {
  const simple = view === 'simple';
  resetSimpleCraft();
  if (!simple) simpleView.replaceChildren();
  showSimple(simple ? () => drawSimpleCraft(simpleView) : undefined);
  path.simple = simple ? { draw: (screen) => drawSimplePlan(simpleView, screen, { hotkey, advanced: () => look('advanced') }), progress: planProgress } : undefined;
}

function renderTop(): void {
  modes.replaceChildren(
    ...MODES.map(([id, names, what]) => {
      const b = button('mode', () => open(id), names[view]);
      b.setAttribute('aria-selected', String(id === mode));
      b.setAttribute('role', 'tab');
      b.title = what;
      return b;
    }),
  );
  views.replaceChildren(
    ...VIEWS.map(([id, name, what]) => {
      const b = pressed(button('view', () => id !== view && look(id), name), id === view);
      b.title = what;
      return b;
    }),
  );
  tools.replaceChildren(...(loaded && mode === 'craft' && view === 'advanced' ? craftTools() : []));
}

/** What to do when there's no item: point at one, press the keys. */
const howTo = () => el('div', 'how-to', el('span', 'how-pointer'), 'Point at an item in game, then press', keys(hotkey));

function render(): void {
  renderTop();
  app.classList.toggle('no-item', !loaded);
  app.dataset.mode = mode;
  app.dataset.view = view;
  messageLine.replaceChildren(...(loaded ? [] : [message && el('div', 'cannot-craft', message), howTo()].filter((n) => n !== '')));
  if (loaded) (mode === 'craft' ? renderCraft : () => path.render())();
  fit();
}

/** Asks main to size the window to the content. */
function fit(): void {
  requestAnimationFrame(() => {
    const gap = parseFloat(getComputedStyle(app).rowGap) || 0;
    const above = topbar.offsetHeight + gap;
    if (!loaded) return api.resize({ width: topbar.offsetWidth, height: above + messageLine.offsetHeight });
    const screen = view === 'simple' ? simpleView : mode === 'craft' ? sim : pathView;
    const columns = [...screen.children].filter((c): c is HTMLElement => (c as HTMLElement).offsetWidth > 0);
    const between = parseFloat(getComputedStyle(screen).columnGap) || 0;
    const width = columns.reduce((sum, c) => sum + c.offsetWidth, between * (columns.length - 1));
    const height = screen === sim ? craftHeight() : parseFloat(getComputedStyle(screen).getPropertyValue('--screen-height')) * textScale();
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
  hotkey = state.hotkey;
  if (!state.text) {
    if (!loaded) message = '';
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
    resetSimpleCraft();
    path.hover(item);
  }
  render();
}

api.onItem(load);
api.onPrices((next) => {
  setPrices(next);
  if (loaded) render();
});
