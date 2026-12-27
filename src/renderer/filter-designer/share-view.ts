/**
 * Share codes (core/filter/share-code.ts) in the designer: "Share" shows the
 * open filter's code to copy, "Paste code" opens one from a friend. Used by
 * both modes.
 */
import {
  blocks,
  buildSupport,
  currentBuild,
  currentStrictness,
  DISCORD_MESSAGE_LENGTH,
  hasStrictness,
  ownSoundFiles,
  parseFilter,
  soundLabel,
  STRICTNESS_LEVELS,
  type SharedFilter,
} from '../../core/filter';
import { icon } from './icons';
import { h } from './preview';
import { styleName } from './style-common';

/** What sharing needs from the designer. */
export interface ShareHost {
  /** The open filter as it would be shared, unsaved edits included. */
  current(): SharedFilter | null;
  encode(shared: SharedFilter): Promise<string>;
  /** Rejects with the reason, in the player's words, when there is no code in the text that opens. */
  decode(pasted: string): Promise<SharedFilter>;
  /** Saves a friend's filter under a name of its own in the game's folder and opens it; false when it didn't. */
  add(shared: SharedFilter): Promise<boolean>;
}

/** A dialog in the designer's look, open and gone from the page once closed. */
export function openDialog(id: string, title: string, ...body: (Node | null)[]): HTMLDialogElement {
  const dialog = h('dialog', { id, class: 'share-dialog', 'aria-label': title });
  dialog.append(
    h(
      'header',
      { class: 'sh-head' },
      h('h2', {}, title),
      h('button', { type: 'button', class: 'btn ghost icon', id: `${id}-close`, title: 'Close', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('close', 18)),
    ),
    ...body.filter((n): n is Node => !!n),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** "air horn, song and 2 more". */
function nameFiles(files: string[]): string {
  const names = files.slice(0, 3).map(soundLabel);
  const more = files.length - names.length;
  if (more) return `${names.join(', ')} and ${more} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

// ---------------------------------------------------------------------------
// Share

export async function openShare(host: ShareHost): Promise<void> {
  const shared = host.current();
  if (!shared) return;
  const code = h('textarea', { id: 'share-code', class: 'sh-code', readonly: true, rows: 6, spellcheck: 'false', 'aria-label': 'Share code' });
  code.value = 'Making the code…';
  code.addEventListener('focus', () => code.select());
  const size = h('span', { class: 'sh-size', id: 'share-size' });
  const copy = h('button', { type: 'button', class: 'btn primary big', id: 'share-copy', disabled: true }, icon('copy'), 'Copy code');
  const files = ownSoundFiles(shared.text);
  openDialog(
    'share-dialog',
    `Share ${shared.name}`,
    code,
    h('div', { class: 'sh-row' }, copy, size),
    files.length
      ? h('p', { class: 'sh-note', id: 'share-sounds' }, `Your own sound files stay on your PC (${nameFiles(files)}). Your friend hears the game's sound there, unless they have the same file.`)
      : null,
    h('p', { class: 'sh-note' }, 'Your friend opens it in their Loot Filter Designer: ', h('b', {}, 'Change'), ', then ', h('b', {}, 'Paste code'), '.'),
  );
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.value);
    } catch {
      // The clipboard can be held by another app: selected, it takes one Ctrl+C.
      code.select();
      size.textContent = 'Press Ctrl+C to copy it.';
      return;
    }
    copy.replaceChildren(icon('check'), 'Copied');
    window.setTimeout(() => copy.replaceChildren(icon('copy'), 'Copy code'), 2000);
  });
  try {
    code.value = await host.encode(shared);
    copy.disabled = false;
    copy.focus();
    const length = code.value.length;
    size.textContent =
      length <= DISCORD_MESSAGE_LENGTH
        ? 'Fits in one Discord message.'
        : `${length.toLocaleString('en-US')} characters. Discord sends a paste this long as a text file, which works too.`;
  } catch (err) {
    code.value = '';
    size.textContent = `Could not make a code: ${(err as Error).message}`;
    size.classList.add('warn');
  }
}

// ---------------------------------------------------------------------------
// Paste

/** "Very Strict · Shadow · Blossom · 612 rules" */
function describe(shared: SharedFilter): string {
  const doc = parseFilter(shared.text);
  const support = buildSupport(doc);
  const build = support.campaign || support.maps ? currentBuild(doc).className : undefined;
  const rules = blocks(doc).filter((b) => b.enabled).length;
  return [hasStrictness(doc) ? STRICTNESS_LEVELS[currentStrictness(doc)]!.name : '', build, styleName(doc), `${rules} rules`].filter(Boolean).join(' · ');
}

/** Opens the box to paste a code in. `added` runs once its filter is open. */
export function openPaste(host: ShareHost, added?: () => void): void {
  const input = h('textarea', { id: 'paste-code', class: 'sh-code', rows: 6, spellcheck: 'false', placeholder: 'BUDDY1-…', 'aria-label': 'Share code' });
  const result = h('div', { class: 'sh-result', id: 'paste-result', role: 'status' });
  const add = h('button', { type: 'button', class: 'btn primary big', id: 'paste-add', disabled: true }, icon('download'), 'Add filter');
  let found: SharedFilter | undefined;
  /** Goes up with every change to the box, so a slow answer to an older text is dropped. */
  let asked = 0;

  const read = async () => {
    const mine = ++asked;
    found = undefined;
    add.disabled = true;
    if (!input.value.trim()) {
      result.replaceChildren();
      return;
    }
    let shown: Node;
    let shared: SharedFilter | undefined;
    try {
      shared = await host.decode(input.value);
      const files = ownSoundFiles(shared.text);
      shown = h(
        'div',
        { class: 'sh-found' },
        icon('file', 26),
        h(
          'div',
          {},
          h('div', { class: 'sh-found-name' }, shared.name),
          h('div', { class: 'sh-note' }, describe(shared)),
          files.length ? h('div', { class: 'sh-note' }, `Uses ${files.length === 1 ? 'a sound file' : 'sound files'} of theirs (${nameFiles(files)}): without ${files.length === 1 ? 'it' : 'them'} you hear the game's sound.`) : null,
        ),
      );
    } catch (err) {
      shown = h('p', { class: 'sh-note warn' }, (err as Error).message);
    }
    if (mine !== asked) return;
    found = shared;
    add.disabled = !shared;
    result.replaceChildren(shown);
  };
  input.addEventListener('input', () => void read());

  const dialog = openDialog(
    'paste-dialog',
    'Paste a share code',
    input,
    result,
    h('div', { class: 'sh-row' }, add, h('span', { class: 'sh-size' }, 'It becomes a new filter. Yours stay as they are.')),
  );
  // Discord turns a long code into message.txt: dropping that file works like pasting what is in it.
  dialog.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  dialog.addEventListener('drop', async (e) => {
    const file = e.dataTransfer?.files[0];
    if (!file) return;
    e.preventDefault();
    input.value = await file.text();
    void read();
  });
  add.addEventListener('click', async () => {
    if (!found) return;
    add.disabled = true;
    if (await host.add(found)) {
      dialog.close();
      added?.();
    } else {
      add.disabled = false;
    }
  });
  input.focus();
}
