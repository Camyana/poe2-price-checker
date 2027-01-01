/**
 * The steps to load a build, shared by the Trade market's build drawer and
 * the Path of Building page: a character copied on poe.ninja's own page (which
 * opens over the app), a link or a PoB code, or a build from Path of
 * Building's own folder on this PC.
 */
import type { BuildSource, LocalBuild, TradeMarketBridge } from '../../shared/trade-market-ipc';
import { el } from './doll';
import { icon, type IconName } from './icons';
import { ago, button, POB_DOWNLOAD } from './ui';

export interface WizardOptions {
  api: TradeMarketBridge;
  /** A big line at the top, and a sentence under it. */
  title?: string;
  intro?: string;
  onLoad(source: BuildSource): void;
}

/** PoB's builds, read once per page. */
let localBuilds: { folder: string; builds: LocalBuild[] } | undefined;

export function buildWizard(opts: WizardOptions): HTMLElement {
  const { api } = opts;
  const box = el('div', 'wizard');
  if (opts.title) {
    const words = el('header', 'wiz-head');
    words.append(el('h3', undefined, opts.title));
    if (opts.intro) words.append(el('p', undefined, opts.intro));
    box.append(words);
  }
  /** One way in: a picture, its name, a line about it. */
  const way = (cls: string, picture: IconName, title: string, line: string) => {
    const card = el('section', `wiz-way ${cls}`);
    const pic = el('div', 'wiz-pic');
    pic.append(icon(picture));
    const words = el('div', 'wiz-words');
    words.append(el('h3', undefined, title), el('p', undefined, line));
    card.append(pic, words);
    box.append(card);
    return words;
  };

  // The easy way: the character as poe.ninja has it, copied on its own page.
  const ninja = way('best', 'globe', 'From poe.ninja', 'Your character, with its real items.');
  const how = el('ol', 'wiz-how');
  how.append(el('li', undefined, 'Find your character'), el('li', undefined, 'Press \u201cCopy PoB code\u201d'), el('li', undefined, 'It loads here by itself'));
  ninja.append(how, button('Open poe.ninja', 'btn gold', () => opts.onLoad({ kind: 'text', text: 'https://poe.ninja/poe2/builds' })));

  const link = way('', 'link', 'Paste a link or code', 'poe.ninja, pobb.in or Path of Building.');
  const row = el('div', 'wiz-input');
  const input = el('input');
  input.id = 'build-link';
  input.placeholder = 'Paste it here';
  input.title = 'Your character\u2019s address on poe.ninja, a pobb.in link, or a Path of Building code (Import/Export Build > Generate)';
  input.spellcheck = false;
  const go = () => {
    if (input.value.trim()) opts.onLoad({ kind: 'text', text: input.value });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
  row.append(input, button('Load', 'btn', go));
  link.append(row);

  const local = way('local', 'folder', 'From this PC', 'Builds saved in Path of Building.');
  const list = el('div', 'local-list');
  const fill = () => {
    list.replaceChildren();
    if (!localBuilds) {
      list.append(el('p', 'muted', 'Looking...'));
      return;
    }
    list.title = localBuilds.folder;
    if (!localBuilds.builds.length) {
      const p = el('p', 'muted');
      p.append('None saved here. ');
      p.append(button('Get Path of Building ↗', 'link', () => api.openExternal(POB_DOWNLOAD)));
      list.append(p);
      return;
    }
    for (const b of localBuilds.builds) {
      const item = button('', 'local-build', () => opts.onLoad({ kind: 'file', file: b.file }), b.file);
      item.append(el('span', 'local-name', b.name), el('span', 'local-date', ago(b.modified)));
      list.append(item);
    }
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
  setTimeout(() => input.focus());
  return box;
}
