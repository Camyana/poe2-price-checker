/**
 * The controls for setting the item up by hand: the row under a picked
 * modifier (its tier and values) and the one for rarity and item level. What
 * they change goes through core/crafting/hand.ts, in crafting.ts.
 *
 * Everything is a click or a drag: the overlay never takes the keyboard from
 * the game.
 */
import { fitsRarity, modRanges, type Affix, type CraftItem, type CraftRarity } from '../../core/crafting';
import { button, el, pressed } from './dom';

/** A slider that reports while it moves and once it's let go. */
function slider(label: string, min: number, max: number, step: number, value: number, onMove: (v: number) => void, onDone: (v: number) => void): HTMLInputElement {
  const input = el('input', 'value-slider');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => onMove(input.valueAsNumber));
  input.addEventListener('change', () => onDone(input.valueAsNumber));
  return input;
}

export interface AffixEditor {
  /** "T3"; none for a modifier without tiers. */
  tier?: string;
  /** One tier up or down, where there is one. */
  better?: () => void;
  worse?: () => void;
  /** While a slider moves, and once it's let go. */
  preview(values: number[]): void;
  change(values: number[]): void;
  /** None when it can't be fractured by hand (it's hidden or a mark). */
  fracture?: () => void;
}

export function affixEditor(affix: Affix, on: AffixEditor): HTMLElement {
  const values = [...affix.values];
  const ranges = affix.mod ? modRanges(affix.mod) : [];
  const stepper = (label: string, title: string, run?: () => void) => {
    const b = button('tier-step', () => run?.(), label);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.disabled = !run;
    return b;
  };
  const sliders = ranges.map((r, i) =>
    r.max > r.min
      ? slider(`Value from ${r.min} to ${r.max}`, r.min, r.max, 1 / 10 ** r.decimals, values[i] ?? r.min, (v) => ((values[i] = v), on.preview(values)), (v) => ((values[i] = v), on.change(values)))
      : null,
  );
  const movable = sliders.some(Boolean);
  return el(
    'div',
    'affix-editor',
    on.tier && el('span', 'tier-steps', stepper('−', 'One tier worse', on.worse), el('span', 'tier-now', on.tier), stepper('+', 'One tier better', on.better)),
    movable ? el('span', 'sliders', ...sliders) : el('span', 'editor-note', affix.mod ? 'Its value is fixed.' : 'Pick another from the list to replace it.'),
    on.fracture && pressed(button('chip-button', on.fracture, 'Fractured'), !!affix.fractured),
  );
}

const RARITIES: CraftRarity[] = ['Normal', 'Magic', 'Rare'];
export const MAX_ITEM_LEVEL = 100;

/** Rarity and item level, in place of the line that shows them. */
export function baseEditor(item: CraftItem, on: { rarity(r: CraftRarity): void; level(n: number): void; done(): void }): HTMLElement {
  const level = el('span', 'level-now', String(item.itemLevel));
  return el(
    'div',
    'item-level base-editor',
    el(
      'span',
      'rarities',
      ...RARITIES.map((r) => {
        const b = pressed(button(`chip-button rarity-${r}`, () => on.rarity(r), r), item.rarity === r);
        b.disabled = !fitsRarity(item, r);
        if (b.disabled) b.title = r === 'Rare' ? 'Flasks and charms can’t be Rare.' : 'It has too many modifiers for that.';
        return b;
      }),
    ),
    'Item level',
    slider('Item level', 1, MAX_ITEM_LEVEL, 1, item.itemLevel, (n) => (level.textContent = String(n)), on.level),
    level,
    button('chip-button', on.done, 'Done'),
  );
}
