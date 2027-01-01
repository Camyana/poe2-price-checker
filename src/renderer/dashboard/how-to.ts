/**
 * The in-game tools as pictures: a card each on the dashboard, and the
 * how-to that opens from one (point at this, press that, get this). The
 * same how-to, with a hello before it and the apps after it, is the
 * welcome a new player sees once. The scenes are drawn here in HTML, so
 * they follow the app's look and need no network.
 */
import { tileIcon, type FeatureId, type FeatureTile } from '../../core/dashboard';
import type { ArtName, InGameTool, SceneId } from '../../core/in-game-tools';
import { el, makeButton } from './dom';

const WELCOME_KEY = 'dashboard.welcomed';

export function artImage(name: ArtName | FeatureId | 'home' | 'logo', cls: string, app = false): HTMLImageElement {
  const img = el('img', cls);
  img.src = app ? (name === 'logo' ? 'icons/logo.png' : tileIcon(name as FeatureId)) : `../art/${name}.png`;
  img.alt = '';
  img.draggable = false;
  img.decoding = 'sync';
  return img;
}

// ---------------------------------------------------------------- scenes

/** A grey bar standing in for a line of text. */
function bar(width: number, cls = ''): HTMLElement {
  const b = el('span', `sc-bar ${cls}`);
  b.style.width = `${width}%`;
  return b;
}

function itemCard(): HTMLElement {
  const card = el('div', 'sc-item');
  card.append(el('span', 'sc-name', 'Sapphire Ring'), bar(62, 'blue'), bar(78, 'blue'), bar(54, 'blue'));
  return card;
}

function coins(amount: string): HTMLElement {
  const c = el('span', 'sc-coins');
  c.append(amount, artImage('currencyExchange', 'sc-coin', true));
  return c;
}

const SCENES: Record<SceneId, () => HTMLElement[]> = {
  item: () => [itemCard(), artImage('pointer', 'sc-pointer')],
  list: () => {
    const list = el('div', 'sc-list');
    for (const w of [70, 52, 62]) {
      const row = el('div', 'sc-row');
      row.append(el('span', 'sc-dot'), bar(w));
      list.append(row);
    }
    return [list];
  },
  camp: () => [artImage('camp', 'sc-art')],
  price: () => {
    const card = el('div', 'sc-item priced');
    const more = el('div', 'sc-prices');
    more.append(coins('6'), coins('7'), coins('9'));
    card.append(el('span', 'sc-name', 'Sapphire Ring'), coins('5'), more);
    return [card];
  },
  tags: () => {
    const list = el('div', 'sc-list');
    [
      [70, '2'],
      [52, '45'],
      [62, '1'],
    ].forEach(([w, price], i) => {
      const row = el('div', `sc-row${i === 1 ? ' best' : ''}`);
      row.append(el('span', 'sc-dot'), bar(w as number), coins(price as string));
      list.append(row);
    });
    return [list];
  },
  crafting: () => {
    const card = el('div', 'sc-item');
    card.append(el('span', 'sc-name', 'Sapphire Ring'), bar(62, 'blue'), bar(84, 'gold'), bar(54, 'blue'));
    return [card, artImage('craft', 'sc-corner')];
  },
  steps: () => {
    const box = el('div', 'sc-guide');
    const map = el('span', 'sc-minimap');
    const list = el('div', 'sc-steps');
    for (const [i, w] of [80, 64, 72].entries()) {
      const row = el('div', `sc-step${i === 0 ? ' done' : ''}`);
      row.append(el('span', 'sc-tick'), bar(w));
      list.append(row);
    }
    box.append(list, map);
    return [box];
  },
  grades: () => {
    const card = el('div', 'sc-item graded');
    card.append(el('span', 'sc-name', 'Sapphire Ring'));
    for (const [grade, w] of [['T1', 90], ['T3', 60], ['T7', 25]] as const) {
      const row = el('div', 'sc-grade');
      row.append(el('span', `sc-tier ${grade.toLowerCase()}`, grade), bar(w, 'blue'));
      card.append(row);
    }
    return [card];
  },
};

function scene(id: SceneId, text: string): HTMLElement {
  const box = el('figure', 'how-step');
  const picture = el('div', `how-scene s-${id}`);
  picture.append(...SCENES[id]());
  box.append(picture, el('figcaption', undefined, text));
  return box;
}

function keyStep(key: string): HTMLElement {
  const box = el('figure', 'how-step key');
  const caps = el('div', 'how-scene how-keys');
  key.split('+').forEach((k, i) => {
    if (i) caps.append(el('span', 'how-plus', '+'));
    caps.append(el('kbd', 'how-key', k));
  });
  box.append(caps, el('figcaption', undefined, 'Press'));
  return box;
}

// ---------------------------------------------------------------- the cards

/** One card per tool: its picture, name and key. */
export function toolCards(tools: InGameTool[], open: (id: string) => void): HTMLElement[] {
  return tools.map((t) => {
    const card = el('button', 'tool');
    card.type = 'button';
    card.dataset.tool = t.id;
    card.title = `${t.before.text}, press ${t.key}: ${t.after.text.toLowerCase()}`;
    card.append(artImage(t.art, 'tool-art'), el('span', 'tool-name', t.name), el('kbd', 'keycap', t.key));
    card.addEventListener('click', () => open(t.id));
    return card;
  });
}

// ---------------------------------------------------------------- the how-to

export interface HowToOptions {
  tools: InGameTool[];
  tiles: FeatureTile[];
  /** The tool to start on; without one it's the welcome, from its hello. */
  start?: string;
  launch(id: FeatureId): void;
}

let open: HTMLElement | null = null;

export function closeHowTo(): void {
  open?.remove();
  open = null;
}

export function openHowTo({ tools, tiles, start, launch }: HowToOptions): void {
  closeHowTo();
  const welcome = !start;
  type Page = { id: string; draw(): HTMLElement[] };
  const pages: Page[] = tools.map((t) => ({
    id: t.id,
    draw: () => {
      const steps = el('div', 'how-steps');
      steps.append(scene(t.before.scene, t.before.text), el('span', 'how-arrow'), keyStep(t.key), el('span', 'how-arrow'), scene(t.after.scene, t.after.text));
      return [el('h1', 'how-title', t.name), steps];
    },
  }));
  if (welcome) {
    pages.unshift({
      id: 'hello',
      draw: () => [artImage('logo', 'how-logo', true), el('h1', 'how-title', 'PoE2 Buddy'), el('p', 'how-line', 'Your helper for Path of Exile 2.')],
    });
    pages.push({
      id: 'apps',
      draw: () => {
        const grid = el('div', 'how-apps');
        for (const t of tiles.filter((x) => x.group !== 'settings' && !x.unavailable)) {
          const app = el('button', 'how-app');
          app.type = 'button';
          app.dataset.app = t.id;
          app.append(artImage(t.id, 'how-app-art', true), el('strong', undefined, t.name), el('span', undefined, t.blurb));
          app.addEventListener('click', () => {
            finish();
            launch(t.id);
          });
          grid.append(app);
        }
        return [el('h1', 'how-title', 'And in this window'), grid];
      },
    });
  }

  let at = Math.max(0, pages.findIndex((p) => p.id === start));
  const root = el('div', 'how-back');
  const card = el('section', `how${welcome ? ' welcome' : ''}`);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  root.append(card);

  const finish = () => {
    if (welcome) rememberWelcome();
    window.removeEventListener('keydown', onKey, true);
    closeHowTo();
  };
  const go = (to: number) => {
    at = to;
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') finish();
    else if (e.key === 'ArrowRight' && at < pages.length - 1) go(at + 1);
    else if (e.key === 'ArrowLeft' && at > 0) go(at - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const draw = () => {
    const page = pages[at]!;
    card.dataset.page = page.id;
    const last = at === pages.length - 1;
    const body = el('div', 'how-body');
    body.append(...page.draw());
    const dots = el('div', 'how-dots');
    pages.forEach((p, i) => {
      const dot = makeButton('', () => go(i), `how-dot${i === at ? ' on' : ''}`);
      dot.setAttribute('aria-label', `Page ${i + 1} of ${pages.length}`);
      dot.dataset.page = p.id;
      dots.append(dot);
    });
    const foot = el('div', 'how-foot');
    const back = at > 0 ? makeButton('Back', () => go(at - 1), 'btn big ghost') : makeButton(welcome ? 'Skip' : 'Close', finish, 'btn big ghost');
    const next = makeButton(last ? 'Done' : at === 0 && welcome ? 'Show me' : 'Next', () => (last ? finish() : go(at + 1)), 'btn big primary');
    foot.append(back, dots, next);
    card.setAttribute('aria-label', page.id === 'hello' ? 'Welcome' : 'How it works');
    card.replaceChildren(body, foot);
    next.focus();
  };

  root.addEventListener('mousedown', (e) => {
    // A press beside the card closes a tool's how-to; the welcome waits for its buttons.
    if (e.target === root && !welcome) finish();
  });
  window.addEventListener('keydown', onKey, true);
  document.body.append(root);
  open = root;
  draw();
}

// ---------------------------------------------------------------- once

/** Whether the welcome has yet to be seen (never in e2e runs that don't ask for it: page-query.ts). */
export function needsWelcome(): boolean {
  if (new URLSearchParams(location.search).get('welcome') === 'off') return false;
  try {
    return localStorage.getItem(WELCOME_KEY) !== '1';
  } catch {
    return false;
  }
}

function rememberWelcome(): void {
  try {
    localStorage.setItem(WELCOME_KEY, '1');
  } catch {
    // No storage: it shows again next time.
  }
}
