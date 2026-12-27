/**
 * "Make with AI" on the Style page: instructions to paste into any AI, and a
 * box for the answer of one that can't write files. One that can saves the
 * style in the styles folder, and the page picks it up by itself.
 */
import { readFilterStyle, sameStyleName, stylePrompt, themeLook, writeStyleFile, type CustomStyle, type ThemeSlot } from '../../core/filter';
import { styleFileName } from '../../core/style-file';
import { icon } from './icons';
import { h } from './preview';
import { openDialog } from './share-view';
import { lookLabel, useStyle, type StyleHost } from './style-common';

const SHOWN: ThemeSlot[] = ['jackpot', 'currencyA', 'currencyB', 'currencyC', 'uniqueA', 'fragmentA', 'mapHighest', 'gem'];

export function openStyleAi(host: StyleHost): void {
  const wish = h('textarea', { id: 'style-wish', class: 'sh-code s-ai-wish', rows: 2, placeholder: 'Deep reds and gold, with jackpots in bright white', 'aria-label': 'What the style should look like' });
  const copy = h('button', { type: 'button', class: 'btn primary big', id: 'style-copy' }, icon('copy'), 'Copy AI instructions');
  const copied = h('span', { class: 'sh-size', id: 'style-copied' }, 'Paste them into Claude, ChatGPT or any other AI.');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(stylePrompt(wish.value, host.styles.folder()));
    } catch {
      copied.textContent = 'Could not copy: another app is holding the clipboard. Try again.';
      return;
    }
    copy.replaceChildren(icon('check'), 'Copied');
    window.setTimeout(() => copy.replaceChildren(icon('copy'), 'Copy AI instructions'), 2000);
  });

  const answer = h('textarea', { id: 'style-answer', class: 'sh-code', rows: 5, spellcheck: 'false', placeholder: '{ "name": …', 'aria-label': 'The AI\'s answer' });
  const result = h('div', { class: 'sh-result', id: 'style-answer-result', role: 'status' });
  const add = h('button', { type: 'button', class: 'btn primary', id: 'style-add', disabled: true }, icon('download', 18), 'Add and use');
  let found: { style: CustomStyle; file: string } | undefined;
  answer.addEventListener('input', () => {
    found = undefined;
    add.disabled = true;
    result.replaceChildren();
    if (!answer.value.trim()) return;
    const style = readFilterStyle('', answer.value);
    const notes = [...style.problems, ...style.notes];
    if (style.theme) {
      const list = host.styles.list();
      // The same name again is the AI's next go at it.
      const old = list.find((s) => sameStyleName(s.name, style.name));
      found = { style, file: old?.file ?? styleFileName(style.name, list.map((s) => s.file)) };
      if (old) notes.unshift(`You have a style called ${old.name}. This one takes its place.`);
      add.disabled = false;
      result.append(
        h('div', { class: 's-style-preview s-ai-found' }, h('div', { class: 'sh-found-name' }, style.name), h('div', { class: 's-style-row-labels' }, ...SHOWN.map((slot) => lookLabel(themeLook(style.theme!, slot), slot, new Map(), 0.32)))),
      );
    }
    result.append(...notes.slice(0, 5).map((p) => h('p', { class: `sh-note${style.theme ? '' : ' warn'}` }, p)));
    if (notes.length > 5) result.append(h('p', { class: 'sh-note' }, `and ${notes.length - 5} more`));
  });
  add.addEventListener('click', async () => {
    if (!found) return;
    add.disabled = true;
    const { style, file } = found;
    if (!(await host.styles.save(file, writeStyleFile(style.source!)))) {
      add.disabled = false;
      return;
    }
    dialog.close();
    const saved = host.styles.list().find((s) => s.file === file)?.theme;
    if (!saved || !useStyle(host, saved)) host.status(`Added ${style.name}. This filter has its own colours, so open a NeverSink or FilterBlade one to use it.`);
  });

  const step = (n: string, title: string, ...body: HTMLElement[]) => h('section', { class: 's-ai-step' }, h('h3', {}, h('span', { class: 's-dot' }, n), title), ...body);
  const dialog = openDialog(
    'style-ai',
    'Make a style with your AI',
    step('1', 'What should it look like?', wish, h('div', { class: 'sh-row' }, copy, copied)),
    step(
      '2',
      'Get it back',
      h('p', { class: 'sh-note' }, 'An AI that can work with files on your PC saves the style by itself, and it shows up under Your styles. If yours answers in chat, paste the answer here:'),
      answer,
      result,
      h('div', { class: 'sh-row' }, add, h('button', { type: 'button', class: 'btn ghost', id: 'style-ai-folder', onclick: () => host.styles.openFolder() }, 'Open folder')),
    ),
  );
  wish.focus();
}
