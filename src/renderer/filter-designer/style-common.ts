/**
 * What everything about filter styles shares (style-view.ts, style-editor.ts,
 * style-ai.ts): what they need from the designer, which style a filter is in,
 * and the drops a style is shown on.
 */
import {
  applyTheme,
  baseTypes,
  blocks,
  detectTheme,
  LOOK_INFO,
  readStyle,
  sameStyleName,
  slotOf,
  type CustomStyle,
  type FilterBlock,
  type FilterDocument,
  type FilterTheme,
  type ThemeLook,
  type ThemeSlot,
  type ThemeState,
} from '../../core/filter';
import { itemLabel } from './preview';

/** The player's style files. */
export interface StyleFiles {
  list(): CustomStyle[];
  folder(): string;
  /** Writes a style file and reads the folder again; false (with a status message) when it can't. */
  save(file: string, text: string): Promise<boolean>;
  /** To the recycle bin. */
  remove(style: CustomStyle): Promise<void>;
  openFolder(): void;
}

/** What the style page needs from the designer. */
export interface StyleHost {
  doc(): FilterDocument | null;
  edit(change: (doc: FilterDocument) => void, key?: string): void;
  status(message: string, warn?: boolean): void;
  rerender(): void;
  styles: StyleFiles;
}

/** Below this share of NeverSink's own colours, a style would only recolour part of the filter. */
const MIN_MATCH = 0.6;

/** Whether a filter's colours are mostly a theme's, so styles can recolour it. */
export const supported = (state: ThemeState) => state.styled > 0 && state.matched / state.styled >= MIN_MATCH;

/** Whether styles can recolour this filter (its colours are mostly a theme's). */
export function styleSupported(doc: FilterDocument): boolean {
  return supported(detectTheme(doc));
}

/** The filter's current style name, for the Home tile. */
export function styleName(doc: FilterDocument): string {
  const state = detectTheme(doc);
  return supported(state) ? state.theme.name : 'Custom';
}

/** Whether the filter is in this style, maybe from before its file changed. */
export const inUse = (theme: FilterTheme, state: ThemeState) =>
  supported(state) && (theme.custom ? !!state.theme.custom && sameStyleName(theme.name, state.theme.name) : theme.id === state.theme.id);

/** Puts a style on the open filter; false when its colours are its own. */
export function useStyle(host: StyleHost, theme: FilterTheme): boolean {
  const doc = host.doc();
  if (!doc || !styleSupported(doc)) return false;
  let restyled = 0;
  host.edit((d) => {
    restyled = applyTheme(d, theme).restyled;
  });
  host.status(`${theme.name} style: ${restyled} rules recoloured. Save to see it in game.`);
  return true;
}

// ---------------------------------------------------------------------------
// The drops a style is shown on: real ones from the open filter where it has
// them, so every preview is the player's own loot

export interface Sample {
  name: string;
  size: number;
}

/** Where to look first for a look's sample: currency looks on currency, unique looks on uniques… */
const SAMPLE_TYPES: [RegExp, string[]][] = [
  [/^(jackpot|currency)/, ['currency']],
  [/^unique/, ['uniques']],
  [/^(fragment|splinter)/, ['fragments->generic', 'maplike->special']],
  [/^xeno/, ['xenotiering']],
  [/^gem/, ['gems->uncut', 'gems->special']],
  [/^exotic/, ['exoticbases']],
  [/^map/, ['waystones']],
];

/** Names everyone knows, shown when a look's rules have them. */
const KNOWN = [
  'Mirror of Kalandra', 'Divine Orb', 'Orb of Annulment', 'Exalted Orb', 'Chaos Orb', 'Regal Orb', 'Vaal Orb',
  'Orb of Alchemy', 'Orb of Augmentation', 'Orb of Transmutation', "Gemcutter's Prism", "Artificer's Orb",
];

/** A real item from the filter for each look. */
export function samples(doc: FilterDocument, theme: FilterTheme): Map<ThemeSlot, Sample> {
  const bySlot = new Map<ThemeSlot, FilterBlock[]>();
  for (const block of blocks(doc)) {
    if (!block.enabled || block.visibility === 'Hide' || !baseTypes(block).length) continue;
    const slot = slotOf(block, theme);
    if (!slot) continue;
    const list = bySlot.get(slot) ?? [];
    list.push(block);
    bySlot.set(slot, list);
  }
  const used = new Set<string>();
  const found = new Map<ThemeSlot, Sample>();
  for (const [slot, list] of bySlot) {
    const types = SAMPLE_TYPES.find(([re]) => re.test(slot))?.[1] ?? [];
    const rank = (b: FilterBlock) => {
      const i = types.indexOf(b.type ?? '');
      return i === -1 ? types.length : i;
    };
    const ordered = [...list].sort((a, b) => rank(a) - rank(b));
    let pick: { block: FilterBlock; name: string } | undefined;
    for (const block of ordered) {
      const names = baseTypes(block);
      const known = KNOWN.find((k) => names.includes(k) && !used.has(k));
      if (known) {
        pick = { block, name: known };
        break;
      }
    }
    if (!pick) {
      for (const block of ordered) {
        const name = baseTypes(block).find((n) => !used.has(n));
        if (name) {
          pick = { block, name };
          break;
        }
      }
    }
    if (!pick) continue;
    used.add(pick.name);
    found.set(slot, { name: pick.name, size: readStyle(pick.block).fontSize ?? LOOK_INFO[slot].size });
  }
  return found;
}

/** A drop in a look, as it would sit on the ground. */
export function lookLabel(look: ThemeLook, slot: ThemeSlot, known: Map<ThemeSlot, Sample>, scale: number): HTMLElement {
  const { sample, size } = LOOK_INFO[slot];
  const drop = known.get(slot) ?? { name: sample, size };
  const el = itemLabel(
    { textColor: look.text?.rgba, borderColor: look.border?.rgba, backgroundColor: look.background?.rgba, fontSize: drop.size },
    drop.name,
    'Show',
    scale,
  );
  el.dataset.slot = slot;
  return el;
}
