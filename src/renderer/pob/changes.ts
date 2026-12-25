/**
 * "What your changes do": the gems and items changed in the app, one line
 * each, and Path of Building's numbers for the build as imported against the
 * build as it is now. Any tab of the Path of Building page can show it.
 */
import type { GemChange } from '../../core/pob/gems';
import type { BuildEditPart, BuildEditResult, BuildState, TradeMarketBridge, TradeMarketState } from '../../shared/trade-market-ipc';
import { gemIcon, sheetPanel } from '../trade-market/compare-view';
import { el, glyph, glyphFor } from '../trade-market/doll';
import { button, POB_DOWNLOAD, toast } from '../trade-market/ui';

export interface ChangesOptions {
  api: TradeMarketBridge;
  apply(state: TradeMarketState): void;
  /** Another set of skills to show the DPS of. */
  pickSkills(ids: string[]): void;
  /** The picture of a gem that isn't in the build any more. */
  gemPicture?(name: string): string | undefined;
  /** What Undo's tooltip says, where Ctrl+Z does something else. */
  undoHint?: string;
}

/** How many gems and items are changed. */
export function changeCounts(b: BuildState): { gems: number; items: number; all: number } {
  const gems = b.edits?.gems.length ?? 0;
  const items = Object.keys(b.edits?.items ?? {}).length;
  return { gems, items, all: gems + items };
}

export function countWords(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? '' : 's'}`;
}

/** Shows an edit's answer: the new state, or why it didn't happen. */
export function editDone(res: BuildEditResult, apply: (s: TradeMarketState) => void): boolean {
  if (res.ok) apply(res.state);
  else toast(res.message);
  return res.ok;
}

const WORDS: Record<GemChange['kind'], (c: GemChange) => [string, string]> = {
  swap: (c) => [c.to ?? '', `in place of ${c.from}`],
  add: (c) => [c.to ?? '', 'added'],
  remove: (c) => [c.from ?? '', 'taken out'],
  tune: (c) => [c.to ?? '', c.detail ?? 'changed'],
  on: (c) => [c.to ?? c.skill, 'turned on'],
  off: (c) => [c.to ?? c.skill, 'turned off'],
  newSkill: (c) => [c.skill, ['new skill', c.detail].filter(Boolean).join(' ')],
  goneSkill: (c) => [c.skill, 'skill taken out'],
};
const TONES: Partial<Record<GemChange['kind'], string>> = { add: 'up', newSkill: 'up', on: 'up', remove: 'down', goneSkill: 'down', off: 'down' };

function gemRow(c: GemChange, b: BuildState, picture: ChangesOptions['gemPicture']): HTMLElement {
  const [name, what] = WORDS[c.kind](c);
  const row = el('div', `change-row ${TONES[c.kind] ?? ''}`.trim());
  const gem = b.gems?.groups.flatMap((g) => g.gems).find((g) => g.name === name);
  const icon = gem?.icon ?? picture?.(name);
  row.append(gemIcon({ name, support: gem?.support ?? false, ...(icon ? { icon } : {}), ...(gem?.colour ? { colour: gem.colour } : {}) }, 'mid'));
  const words = el('span', 'change-words');
  words.append(el('b', undefined, name));
  const skill = name !== c.skill && c.kind !== 'swap' ? ` · ${c.skill}` : c.kind === 'swap' && c.to !== c.skill ? ` · ${c.skill}` : '';
  words.append(el('small', undefined, `${what}${skill}`));
  row.append(words);
  return row;
}

function itemRow(slot: string, text: string, b: BuildState): HTMLElement {
  const row = el('div', `change-row ${text ? '' : 'down'}`.trim());
  const worn = b.view?.slots.find((s) => s.slot === slot);
  const art = el('span', 'change-art');
  if (worn?.item.icon) {
    const img = el('img');
    img.src = worn.item.icon;
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(glyph(glyphFor(slot, worn.item.itemClass))));
    art.append(img);
  } else art.append(glyph(glyphFor(slot, worn?.item.itemClass)));
  const words = el('span', 'change-words');
  words.append(el('b', undefined, worn && text ? (worn.item.name ?? worn.item.base) : 'Emptied'), el('small', undefined, worn?.label ?? slot));
  row.append(art, words);
  return row;
}

/** The changes, the buttons that take them back, and what they do. */
export function buildChanges(b: BuildState, part: BuildEditPart, o: ChangesOptions): HTMLElement[] {
  const edits = b.edits;
  const counts = changeCounts(b);
  const out: HTMLElement[] = [];
  const undone = (p: Promise<BuildEditResult>) => void p.then((r) => editDone(r, o.apply));
  const tools = el('div', 'change-tools');
  const undo = button('↶ Undo', 'btn ghost small', () => undone(o.api.undoBuildEdit(part)), o.undoHint ?? 'Take the last change back (Ctrl+Z)');
  undo.disabled = !edits?.undo[part] || !!edits.working;
  tools.append(undo);
  if (counts[part]) {
    const back = button(part === 'gems' ? "Put my build's gems back" : "Put my build's items back", 'btn ghost small', () => undone(o.api.resetBuildEdits(part)), 'Undo brings your changes back');
    back.disabled = !!edits?.working;
    tools.append(back);
  }
  out.push(tools);
  if (!edits || !counts.all) {
    out.push(el('p', 'muted change-none', 'Nothing is changed: this is your build as you imported it.'));
    return out;
  }
  if (counts.gems) {
    const box = el('section', 'edit-list');
    box.append(el('h3', undefined, 'Gems'));
    for (const c of edits.gems) box.append(gemRow(c, b, o.gemPicture));
    out.push(box);
  }
  if (counts.items) {
    const box = el('section', 'edit-list');
    box.append(el('h3', undefined, 'Items'));
    for (const [slot, text] of Object.entries(edits.items)) box.append(itemRow(slot, text, b));
    out.push(box);
  }
  const effect = el('section', 'change-effect');
  const head = el('h3', undefined, counts.gems && counts.items ? 'What all of it does together' : 'What it does');
  if (edits.working) head.append(el('span', 'spinner'));
  effect.append(head);
  const panel = sheetPanel(edits.sheet ?? { state: 'working' }, { engine: b.engine, ...(b.skills ? { skills: b.skills } : {}), picked: b.picked }, {
    onSlot: () => undefined,
    onClose: () => undefined,
    onPickSkills: o.pickSkills,
    onRetryPob: () => void o.api.retryPob().then(o.apply),
    onGetPob: () => o.api.openExternal(POB_DOWNLOAD),
  });
  panel.classList.toggle('stale', !!edits.working);
  effect.append(panel);
  out.push(effect);
  return out;
}
