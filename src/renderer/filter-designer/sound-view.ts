/**
 * Drop sounds the player picks: the picker (their own files, the sound files
 * already in the filter folder, or one of the game's alerts), the Sound line
 * on an item, a tier's own sound, and the Sounds page's list of items with a
 * sound of their own. Used by both modes. The rules behind it are in
 * core/filter/rule-sounds.ts (tiers) and item-sounds.ts (single items).
 */
import {
  ALERT_SOUND_IDS,
  blocks,
  clearRuleSound,
  defaultSound,
  isSoundChanged,
  itemShownBy,
  itemSoundFor,
  itemSounds,
  placeUnique,
  planItemSounds,
  removeItemSound,
  ruleSound,
  searchSounds,
  setItemSound,
  setRuleSound,
  sharedSound,
  soundLabel,
  startVolume,
  type FilterBlock,
  type FilterDocument,
  type ParentTier,
  type SoundChoice,
  type SoundGroup,
  type SoundTarget,
} from '../../core/filter';
import { icon } from './icons';
import { h, previewVolumeControl, stopClip } from './preview';

/** What picking sounds needs from the designer. */
export interface SoundHost {
  doc(): FilterDocument | null;
  edit(change: (doc: FilterDocument) => void): void;
  status(message: string, warn?: boolean): void;
  /** The sound files in the filter folder and the folders in it, sorted for the picker. */
  groups(): SoundGroup[];
  /** Whether a file is there (yes until the folder has been read). */
  has(file: string): boolean;
  play(sound: SoundChoice): void;
  /** Checks that a file plays, copies it into the sounds folder and returns its path there. */
  add(file: File): Promise<string>;
  /** The path for a tier's rules to name. A voice's reaction clip is copied first: those lines follow the chosen voice. */
  forRules(file: string): Promise<string>;
  /** Whether the item says its name where it drops now. */
  speaks(item: string): boolean;
  /** The items that say their name in place of these rules' sound. */
  speaking(rules: FilterBlock[]): string[];
  /** Whether the tier's spoken names are off because a sound picked for it plays instead. */
  namesReplaced(tier: ParentTier): boolean;
  /** Switches a tier's spoken names off for a sound picked for it, or on again. */
  replaceNames(tier: ParentTier, replace: boolean): Promise<void>;
  itemIcon(name: string): HTMLElement;
}

/** "air horn", "Sound 6" or "Silent". */
export function soundName(sound: SoundChoice | undefined): string {
  if (sound?.file) return soundLabel(sound.file);
  return sound?.alert ? `Sound ${sound.alert}` : 'Silent';
}

const sameSound = (a: SoundChoice | undefined, b: SoundChoice | undefined) => a?.file === b?.file && a?.alert === b?.alert;

// ---------------------------------------------------------------------------
// The picker

interface PickerOptions {
  title: string;
  /** What plays now; undefined while the default does. */
  current?: SoundChoice;
  /** The way back to what the filter plays by itself, such as "As its tier". */
  fallback: { label: string; title?: string; sound?: SoundChoice };
  volume: number;
  /** What the sound is for, when the title alone could be misread, with a way to pick for something narrower. */
  scope?: HTMLElement;
  /** Shown under the list while a sound is picked: what plays over it, and what to do about that. */
  over?: HTMLElement;
  /** Called with the pick, or undefined for the default. */
  use(sound: SoundChoice | undefined): Promise<void> | void;
}

/** Rows a group shows of a search before "+N more". */
const MATCHES = 40;

function openPicker(host: SoundHost, options: PickerOptions): void {
  let pick: SoundChoice | undefined = options.current;
  let volume = options.volume;
  const openGroups = new Set(['yours', 'folder']);

  const dialog = h('dialog', { id: 'sound-picker', class: 'sound-picker', 'aria-label': options.title });
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    stopClip();
    dialog.remove();
  });

  const use = h('button', { type: 'button', class: 'btn primary', id: 'sp-use' }, 'Use this sound');
  const error = h('div', { class: 'sp-error', id: 'sp-error', role: 'alert' });
  const search = h('input', { type: 'search', id: 'sp-search', placeholder: 'Search sounds', 'aria-label': 'Search sounds', autocomplete: 'off' });
  const list = h('div', { class: 'sp-list', id: 'sp-list' });
  const chips = h('div', { class: 'sp-chips', id: 'sp-chips' });

  const slider = h('input', { type: 'range', id: 'sp-volume', min: 0, max: 300, step: 10, value: volume, 'aria-label': 'Volume in game' });
  const sliderValue = h('span', { class: 'vv-value' });
  const loudness = h(
    'label',
    { class: 'voice-volume', title: 'Saved into the filter: 100% is the game\'s normal, 300% its loudest' },
    h('span', { class: 'vv-icon' }, icon('sound', 16)),
    h('span', { class: 'vv-label' }, 'Volume', h('span', { class: 'vv-where' }, 'in game')),
    slider,
    sliderValue,
  );
  const paintVolume = () => {
    sliderValue.textContent = `${volume}%`;
    loudness.style.setProperty('--vv', `${(volume / 300) * 100}%`);
  };
  slider.addEventListener('input', () => {
    volume = Number(slider.value);
    paintVolume();
  });
  slider.addEventListener('change', () => play());
  paintVolume();

  const play = () => {
    const sound = pick ? { ...pick, volume } : options.fallback.sound;
    stopClip();
    if (sound?.file || sound?.alert) host.play(sound);
  };
  const choose = (sound: SoundChoice | undefined) => {
    pick = sound;
    paint();
    play();
  };
  /** Marks the pick in the chips and the list, without rebuilding either. */
  const paint = () => {
    const chip = !pick ? 'default' : pick.file ? '' : (pick.alert ?? 'none');
    for (const el of chips.querySelectorAll<HTMLElement>('.sp-chip')) {
      el.classList.toggle('active', el.dataset.sound === chip);
      el.setAttribute('aria-pressed', String(el.dataset.sound === chip));
    }
    for (const el of list.querySelectorAll<HTMLElement>('.sp-row')) {
      el.classList.toggle('active', el.dataset.file === pick?.file);
      el.setAttribute('aria-pressed', String(el.dataset.file === pick?.file));
    }
    slider.disabled = !pick?.file && !pick?.alert;
    if (options.over) options.over.hidden = slider.disabled;
  };

  const chip = (key: string, label: string, sound: SoundChoice | undefined, title?: string) =>
    h('button', { type: 'button', class: 'sp-chip', 'data-sound': key, title, onclick: () => choose(sound) }, label);
  const { label, title, sound: usual } = options.fallback;
  chips.append(chip('default', label, undefined, title ?? (usual && soundName(usual))), chip('none', 'Silent', { volume }));
  for (const id of ALERT_SOUND_IDS) chips.append(chip(String(id), String(id), { alert: String(id), volume }, `The game's sound ${id}`));

  const row = (file: string) =>
    h(
      'button',
      { type: 'button', class: 'sp-row', 'data-file': file, title: file, onclick: () => choose({ file, volume }), ondblclick: () => use.click() },
      icon('play', 13),
      h('span', { class: 'sp-name' }, soundLabel(file)),
    );
  const fillList = () => {
    const query = search.value.trim();
    const groups = host.groups();
    list.replaceChildren();
    let shown = 0;
    for (const g of groups) {
      const files = query ? searchSounds(g.files, query) : g.files;
      if (!files.length) continue;
      shown += files.length;
      const body = h('div', { class: 'sp-rows' });
      const fill = () => {
        const some = query ? files.slice(0, MATCHES) : files;
        body.append(...some.map(row));
        if (files.length > some.length) body.append(h('div', { class: 'muted sp-more' }, `+${files.length - some.length} more: type more of the name`));
      };
      const open = !!query || openGroups.has(g.key) || (!!pick?.file && g.files.includes(pick.file));
      const details = h('details', { class: 'sp-group', 'data-group': g.key, open }, h('summary', {}, g.label, h('span', { class: 'sp-count' }, String(files.length))), body);
      // A voice's folder holds hundreds of clips: build its rows once it opens.
      if (open) fill();
      details.addEventListener('toggle', () => {
        if (!query) openGroups[details.open ? 'add' : 'delete'](g.key);
        if (!details.open || body.childElementCount) return;
        fill();
        paint();
      });
      list.append(details);
    }
    if (!shown) list.append(h('div', { class: 'sp-empty' }, query ? 'No sound by that name.' : 'No sound files in your PoE folder yet. Add some, or drop them here.'));
    paint();
  };
  search.addEventListener('input', fillList);

  const addFiles = async (files: Iterable<File>) => {
    const failed: string[] = [];
    let last: string | undefined;
    for (const file of files) {
      try {
        last = await host.add(file);
      } catch (err) {
        failed.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    error.textContent = failed.join(' ');
    if (!last) return;
    search.value = '';
    openGroups.add('yours');
    fillList();
    choose({ file: last, volume });
    list.querySelector('.sp-row.active')?.scrollIntoView({ block: 'nearest' });
  };
  const browse = h('input', { type: 'file', id: 'sp-files', accept: '.mp3,.wav', multiple: true, hidden: true });
  browse.addEventListener('change', () => {
    void addFiles([...(browse.files ?? [])]).finally(() => (browse.value = ''));
  });
  dialog.addEventListener('dragover', (e) => {
    e.preventDefault();
    dialog.classList.add('dropping');
  });
  dialog.addEventListener('dragleave', (e) => {
    if (!dialog.contains(e.relatedTarget as Node | null)) dialog.classList.remove('dropping');
  });
  dialog.addEventListener('drop', (e) => {
    e.preventDefault();
    dialog.classList.remove('dropping');
    void addFiles([...(e.dataTransfer?.files ?? [])]);
  });

  use.addEventListener('click', () => {
    if (use.disabled) return;
    use.disabled = true;
    Promise.resolve(options.use(pick ? { ...pick, volume } : undefined)).then(close, (err: Error) => {
      error.textContent = err.message;
      use.disabled = false;
    });
  });

  dialog.append(
    h('div', { class: 'sp-head' }, h('h2', {}, options.title), previewVolumeControl('sp-preview-volume'), h('button', { type: 'button', class: 'btn ghost icon', title: 'Close', onclick: close }, icon('close', 16))),
    ...(options.scope ? [options.scope] : []),
    chips,
    h(
      'div',
      { class: 'sp-tools' },
      search,
      h('button', { type: 'button', class: 'btn', id: 'sp-add', title: 'Pick .mp3 or .wav files; they are copied into the sounds folder of your PoE filter folder', onclick: () => browse.click() }, icon('folder', 16), 'Add sound files…'),
      browse,
    ),
    list,
    error,
    ...(options.over ? [options.over] : []),
    h('div', { class: 'sp-foot' }, loudness, h('span', { class: 'sp-gap' }), h('button', { type: 'button', class: 'btn ghost', id: 'sp-cancel', onclick: close }, 'Cancel'), use),
  );
  fillList();
  document.body.append(dialog);
  dialog.showModal();
  search.focus();
  list.querySelector('.sp-row.active')?.scrollIntoView({ block: 'center' });
}

// ---------------------------------------------------------------------------
// A tier's sound, or one rule's

const countItems = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** "67 items, Divine Orb among them,": `known` first, since that is the one the player has in mind. */
function whoSpeaks(names: string[], known: string | undefined): string {
  if (names.length === 1) return names[0]!;
  return `${countItems(names.length)}${known && names.includes(known) ? `, ${known} among them,` : ''}`;
}

/** What a status line adds after a tier's sound changed: spoken names that still play over it. */
export function stillSpeaking(host: SoundHost, rules: FilterBlock[], known?: string): string {
  const names = host.speaking(rules);
  return names.length ? ` ${whoSpeaks(names, known)} still say${names.length === 1 ? 's its' : ' their'} name.` : '';
}

/** "Default (Sound 6)": the option that puts back what the filter plays by itself. */
export function defaultLabel(rules: FilterBlock[]): string {
  const { mixed, sound } = sharedSound(rules, defaultSound);
  return `Default (${mixed ? 'Mixed' : soundName(sound)})`;
}

/** Whether a tier has a default to go back to: a rule's sound was changed, or a picked sound replaced its spoken names. */
export function tierSoundChanged(host: SoundHost, rules: FilterBlock[], tier?: ParentTier): boolean {
  return rules.some(isSoundChanged) || (!!tier && host.namesReplaced(tier));
}

/** Puts the filter's own sounds back on the rules in `ids`, and the spoken names a picked sound had replaced on `tiers`. */
export async function useDefaultSounds(host: SoundHost, label: string, ids: ReadonlySet<number>, tiers: ParentTier[] = []): Promise<void> {
  const changed = (d: FilterDocument) => blocks(d).filter((b) => ids.has(b.id) && isSoundChanged(b));
  if (changed(host.doc()!).length) host.edit((d) => changed(d).forEach(clearRuleSound));
  const silenced = tiers.filter((t) => host.namesReplaced(t));
  for (const tier of silenced) await host.replaceNames(tier, false);
  host.status(`${label} is back to its default sound${ids.size === 1 ? '' : 's'}${silenced.length ? ', spoken names too' : ''}. Save to hear it in game.`);
}

/**
 * Picks a sound for every rule in `ids`. `known` is an item the tier is shown
 * by: the picker offers a sound for that item alone too, so a sound meant for
 * the item doesn't end up on its whole tier.
 */
export function pickRuleSound(host: SoundHost, label: string, ids: ReadonlySet<number>, tier?: ParentTier, known?: string): void {
  const doc = host.doc();
  if (!doc) return;
  const rules = blocks(doc).filter((b) => ids.has(b.id));
  const now = sharedSound(rules);
  const own = sharedSound(rules, defaultSound);
  const names = host.speaking(rules);
  const says = names.length === 1 ? 'says its name' : 'say their name';
  // A spoken name plays over the tier's sound, so a sound for the tier goes to those items too unless the player keeps the names.
  const replace = h('input', { type: 'radio', name: 'sp-names', id: 'sp-names-replace', checked: true });
  const keep = h('input', { type: 'radio', name: 'sp-names', id: 'sp-names-keep' });
  const over = !names.length
    ? undefined
    : tier
      ? h(
          'div',
          { class: 'sp-over', id: 'sp-over', role: 'radiogroup', 'aria-label': 'Items that say their name' },
          h('span', {}, `${whoSpeaks(names, known)} ${says} now.`),
          h('label', { class: 'check' }, replace, 'Play this sound instead'),
          h('label', { class: 'check' }, keep, `Keep the spoken name${names.length === 1 ? '' : 's'}`),
        )
      : h('div', { class: 'sp-over', id: 'sp-over' }, `${whoSpeaks(names, known)} ${says} instead of this sound.`);
  openPicker(host, {
    title: `Sound for ${tier ? `all of ${label}` : label}`,
    scope:
      tier && known
        ? h(
            'div',
            { class: 'sp-scope' },
            h('span', {}, `Every item in ${label} gets it.`),
            h('button', { type: 'button', class: 'btn small', id: 'sp-only', onclick: () => { document.querySelector<HTMLDialogElement>('#sound-picker')?.close(); pickItemSound(host, { item: known }); } }, `Only ${known}…`),
          )
        : undefined,
    current: tierSoundChanged(host, rules, tier) ? (now.sound ?? (now.mixed ? now.usual : { volume: 300 })) : undefined,
    fallback: { label: 'Default', title: `What the filter plays by itself: ${own.mixed ? 'different sounds' : soundName(own.sound)}`, sound: own.usual },
    volume: startVolume(now.usual),
    over,
    use: async (sound) => {
      if (!sound) return tierSoundChanged(host, rules, tier) ? useDefaultSounds(host, label, ids, tier ? [tier] : []) : undefined;
      const pick = sound.file ? { ...sound, file: await host.forRules(sound.file) } : sound;
      host.edit((d) => blocks(d).forEach((b) => ids.has(b.id) && setRuleSound(b, pick)));
      const heard = !!pick.file || !!pick.alert;
      const namesGo = heard && !!tier && names.length > 0 && replace.checked;
      if (namesGo) await host.replaceNames(tier, true);
      const live = blocks(host.doc()!).filter((b) => ids.has(b.id));
      host.status(
        heard
          ? `${label} plays ${soundName(pick)}${namesGo ? ` instead of spoken names` : ''}.${stillSpeaking(host, live, known)} Save to hear it in game.`
          : `${label} is silent.`,
      );
    },
  });
}

/** Advanced: the sound file on a tier's rules, with buttons to hear, change and clear it. */
export function ruleSoundRow(host: SoundHost, label: string, rules: FilterBlock[], tier?: ParentTier, known?: string): HTMLElement[] {
  const ids = new Set(rules.map((b) => b.id));
  const { mixed, sound } = sharedSound(rules);
  const files = new Set(rules.flatMap((b) => ruleSound(b)?.file ?? []));
  const text = sound?.file ? soundName(sound) : mixed && files.size ? 'Mixed' : 'None';
  return [
    h('span', { class: `sound-file${text === 'None' ? ' muted' : ''}`, title: files.size ? [...files].join('\n') : undefined }, text),
    ...(sound?.file ? [playButton(host, sound)] : []),
    h('button', { type: 'button', class: 'btn small sound-choose', onclick: () => pickRuleSound(host, label, ids, tier, known) }, 'Choose…'),
    ...(files.size && tierSoundChanged(host, rules, tier)
      ? [
          h(
            'button',
            {
              type: 'button',
              class: 'btn ghost icon sound-clear',
              title: 'Back to the default sound',
              onclick: () => void useDefaultSounds(host, label, ids, tier ? [tier] : []),
            },
            icon('close', 14),
          ),
        ]
      : []),
  ];
}

function playButton(host: SoundHost, sound: SoundChoice | undefined): HTMLElement {
  return h('button', { type: 'button', class: 'btn icon sound-play', title: 'Play', disabled: !sound, onclick: () => sound && host.play(sound) }, icon('play', 14));
}

/** Why a picked sound won't be heard, if it won't. */
function warning(host: SoundHost, sound: SoundChoice, plays = true): string | undefined {
  if (sound.file && !host.has(sound.file)) return `${sound.file} isn't in your PoE folder, so the tier's sound plays instead.`;
  return plays ? undefined : 'The filter hides it, so its sound won\'t play.';
}

/** The warning for a tier's picked file that has gone from the folder. */
export function missingFile(host: SoundHost, rules: FilterBlock[]): string | undefined {
  const gone = rules.filter(isSoundChanged).map((b) => ruleSound(b)?.file).find((file) => file && !host.has(file));
  return gone && `${gone} isn't in your PoE folder, so the filter's own sound plays instead.`;
}

// ---------------------------------------------------------------------------
// One item's sound

const targetName = (t: SoundTarget) => (t.unique ? `every unique ${t.item}` : t.item);

/** What the item plays with no pick of its own. `sound` is its tier's, which a spoken name replaces. */
function tierSound(host: SoundHost, doc: FilterDocument, target: SoundTarget): { text: string; sound?: SoundChoice; speaks?: boolean } {
  const block = target.unique ? placeUnique(doc, target.item).block : itemShownBy(doc, target.item);
  const sound = block && ruleSound(block);
  if (block?.visibility === 'Hide') return { text: 'Hidden, so no sound', sound };
  if (!target.unique && host.speaks(target.item)) return { text: 'Says its name', sound, speaks: true };
  return { text: sound ? `As its tier: ${soundName(sound)}` : 'As its tier: silent', sound };
}

export function pickItemSound(host: SoundHost, target: SoundTarget): void {
  const doc = host.doc();
  if (!doc) return;
  const own = itemSoundFor(doc, target);
  const tier = tierSound(host, doc, target);
  openPicker(host, {
    title: `Sound for ${targetName(target)}`,
    current: own && { file: own.file, alert: own.alert, volume: own.volume },
    fallback: tier.speaks ? { label: 'Say its name' } : { label: 'As its tier', sound: tier.sound },
    volume: own ? own.volume : startVolume(tier.sound),
    use: (sound) => {
      if (!sound) return clearItemSound(host, target);
      host.edit((d) => setItemSound(d, { ...target, ...sound }));
      host.status(sound.file || sound.alert ? `${capital(targetName(target))} plays ${soundName(sound)}. Save to hear it in game.` : `${capital(targetName(target))} drops without a sound.`);
    },
  });
}

function clearItemSound(host: SoundHost, target: SoundTarget): void {
  host.edit((d) => void removeItemSound(d, target));
  host.status(`${capital(targetName(target))} sounds like its tier again.`);
}

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** The Sound line on an item: what plays, with buttons to hear, change and reset it. */
export function itemSoundField(host: SoundHost, target: SoundTarget): HTMLElement {
  const doc = host.doc()!;
  const own = itemSoundFor(doc, target);
  const tier = tierSound(host, doc, target);
  const warn = own && warning(host, own, planItemSounds(doc, [own])[0]!.plays);
  return h(
    'div',
    { class: `item-sound${own ? ' own' : ''}`, id: 'item-sound' },
    playButton(host, own ? (own.file || own.alert ? own : undefined) : tier.speaks ? undefined : tier.sound),
    h(
      'div',
      { class: 'item-sound-text' },
      h('span', { class: 'item-sound-name' }, own ? soundName(own) : 'Sound'),
      h('span', { class: 'muted' }, own ? (target.unique ? `Own sound of every unique ${target.item}` : 'Its own sound') : tier.text),
    ),
    h('button', { type: 'button', class: 'btn', id: 'item-sound-choose', onclick: () => pickItemSound(host, target) }, own ? 'Change…' : 'Choose…'),
    own ? h('button', { type: 'button', class: 'btn ghost icon', id: 'item-sound-clear', title: 'Back to its tier\'s sound', onclick: () => clearItemSound(host, target) }, icon('close', 14)) : null,
    warn ? h('div', { class: 'sound-warn' }, warn) : null,
  );
}

/** Whether the item has a sound of its own. */
export function hasItemSound(doc: FilterDocument, target: SoundTarget): boolean {
  return !!itemSoundFor(doc, target);
}

/** An item the search offers a sound for. A unique's sound is its base's: a filter can't tell uniques on one base apart. */
export interface SoundItem {
  label: string;
  target: SoundTarget;
  icon: HTMLElement;
}

/** The Sounds page's items: every pick with buttons, and a search to add one. */
export function itemSoundList(host: SoundHost, find: (query: string) => SoundItem[]): HTMLElement[] {
  const doc = host.doc()!;
  const results = h('div', { class: 'item-sound-results', id: 'item-sound-results' });
  const search = h('input', { type: 'search', class: 's-search', id: 'item-sound-search', placeholder: 'Give an item or unique its own sound', 'aria-label': 'Find an item', autocomplete: 'off' });
  search.addEventListener('input', () => {
    const query = search.value.trim();
    const found = query ? find(query) : [];
    results.replaceChildren(
      ...found.map((item) =>
        h(
          'button',
          { type: 'button', class: 's-result', 'data-item': item.target.item, 'data-unique': item.target.unique, onclick: () => pickItemSound(host, item.target) },
          item.icon,
          h('span', { class: 's-result-name' }, item.label),
          item.target.unique ? h('span', { class: 'muted' }, item.target.item) : null,
        ),
      ),
      ...(query && !found.length ? [h('div', { class: 's-note' }, 'No match')] : []),
    );
  });
  const rows = planItemSounds(doc, itemSounds(doc)).map(({ sound, plays }) => {
    const { item, unique, ...choice } = sound;
    const target: SoundTarget = unique ? { item, unique } : { item };
    const warn = warning(host, choice, plays);
    return h(
      'div',
      { class: 's-sound-row item-sound-row', 'data-item': item, 'data-unique': unique },
      host.itemIcon(item),
      h('div', { class: 'item-sound-text' }, h('span', { class: 'item-sound-name' }, unique ? `Unique ${item}` : item), warn ? h('span', { class: 'sound-warn' }, warn) : null),
      h('span', { class: 'sound-file', title: choice.file }, soundName(choice)),
      playButton(host, choice.file || choice.alert ? choice : undefined),
      h('button', { type: 'button', class: 'btn', onclick: () => pickItemSound(host, target) }, 'Change…'),
      h('button', { type: 'button', class: 'btn ghost icon', title: 'Back to its tier\'s sound', onclick: () => clearItemSound(host, target) }, icon('close', 14)),
    );
  });
  return [
    h('label', { class: 's-search-wrap' }, icon('search', 18), search),
    results,
    ...(rows.length ? [h('div', { class: 's-sound-rows', id: 'item-sound-rows' }, ...rows)] : []),
  ];
}
