/**
 * The steps to load a build, shared by the Trade market's build drawer and
 * the Path of Building page: a character copied on poe.ninja's own page (which
 * opens over the app), a link or a PoB code, or a build from Path of
 * Building's own folder on this PC.
 */
import type { BuildSource, LocalBuild, TradeMarketBridge } from '../../shared/trade-market-ipc';
import { el } from './doll';
import { ago, button, POB_DOWNLOAD } from './ui';

export interface WizardOptions {
  api: TradeMarketBridge;
  /** The big line at the top, and the sentence under it. */
  title: string;
  intro: string;
  onLoad(source: BuildSource): void;
}

/** PoB's builds, read once per page. */
let localBuilds: { folder: string; builds: LocalBuild[] } | undefined;

export function buildWizard(opts: WizardOptions): HTMLElement {
  const { api } = opts;
  const box = el('div', 'wizard');
  const hero = el('div', 'wiz-hero');
  const sigil = el('div', 'wiz-sigil');
  sigil.innerHTML =
    '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" /><circle cx="60" cy="60" r="38" /><path d="M60 8v18M60 94v18M8 60h18M94 60h18" /><path d="M60 30 86 60 60 90 34 60z" /><path d="M60 44 72 60 60 76 48 60z" /></svg>';
  hero.append(sigil);
  const words = el('div');
  words.append(el('h3', undefined, opts.title));
  words.append(el('p', undefined, opts.intro));
  hero.append(words);
  box.append(hero);

  const steps = el('ol', 'wiz-steps');
  const step1 = el('li', 'wiz-step');
  step1.append(el('span', 'wiz-num', '1'));
  const s1 = el('div', 'wiz-text');
  s1.append(el('b', undefined, 'Get your character from poe.ninja'));
  s1.append(el('p', undefined, 'poe.ninja opens over the app. Find your character there, click it, and press \u201cCopy PoB code\u201d on its page: it loads here by itself, with your items\u2019 pictures.'));
  s1.append(button('Open poe.ninja', 'btn gold', () => opts.onLoad({ kind: 'text', text: 'https://poe.ninja/poe2/builds' })));
  step1.append(s1);
  const step2 = el('li', 'wiz-step');
  step2.append(el('span', 'wiz-num', '2'));
  const s2 = el('div', 'wiz-text');
  s2.append(el('b', undefined, 'Or paste a link or a code'));
  const row = el('div', 'wiz-input');
  const input = el('input');
  input.id = 'build-link';
  input.placeholder = 'https://poe.ninja/poe2/builds/.../character/...';
  input.spellcheck = false;
  const go = () => {
    if (input.value.trim()) opts.onLoad({ kind: 'text', text: input.value });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
  row.append(input, button('Load build', 'btn', go));
  s2.append(row);
  s2.append(el('p', 'muted small', 'Your character\u2019s address on poe.ninja, a pobb.in link, or a Path of Building code (PoB: Import/Export Build > Generate).'));
  step2.append(s2);
  steps.append(step1, step2);
  box.append(steps);

  const local = el('div', 'wiz-local');
  local.append(el('div', 'wiz-or', 'or from Path of Building on this PC'));
  const list = el('div', 'local-list');
  const fill = () => {
    list.replaceChildren();
    if (!localBuilds) {
      list.append(el('p', 'muted', "Looking in Path of Building's folder..."));
      return;
    }
    if (!localBuilds.builds.length) {
      const p = el('p', 'muted');
      p.append(`No builds in ${localBuilds.folder}. `);
      p.append(button('Get Path of Building (PoE2) ↗', 'link', () => api.openExternal(POB_DOWNLOAD)));
      list.append(p);
      return;
    }
    for (const b of localBuilds.builds) {
      const item = button('', 'local-build', () => opts.onLoad({ kind: 'file', file: b.file }), b.file);
      item.append(el('span', 'local-name', b.name), el('span', 'local-date', ago(b.modified)));
      list.append(item);
    }
    list.append(el('p', 'muted small', localBuilds.folder));
  };
  fill();
  if (!localBuilds) {
    void api
      .localBuilds()
      .then((r) => (localBuilds = r))
      .catch(() => (localBuilds = { folder: "Path of Building's folder", builds: [] }))
      .then(fill);
  }
  local.append(list);
  box.append(local);
  setTimeout(() => input.focus());
  return box;
}
