/**
 * The simple view's side panel and "Fix first" list: the character as a
 * picture, its damage, life, energy shield and mana as the game's globes,
 * the four resistances as rings that fill up to their cap, and what's worth
 * fixing, worst first (core/pob/health.ts). Every number of Path of
 * Building's is behind "All the numbers".
 */
import { buildHealth, type HealthNote } from '../../core/pob/health';
import { ELEMENTS, RES_CAP, shortNumber, type Element } from '../../core/pob/vitals';
import type { BuildState, BuildView } from '../../shared/trade-market-ipc';
import { activeGem, gemIcon } from '../trade-market/compare-view';
import { el, glyph, glyphFor } from '../trade-market/doll';
import { icon } from '../trade-market/icons';

const ELEMENT_NAMES: Record<Element, string> = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' };

/** The build's damage: its skill's picture and the number, big. */
export function damageBox(b: BuildState): HTMLElement | undefined {
  const skill = b.skills?.find((s) => s.id === b.damage?.id) ?? b.skills?.find((s) => s.main);
  const dps = b.damage?.dps ?? b.view?.vitals?.dps;
  const working = b.engine.state === 'starting' || b.engine.state === 'downloading' || b.engine.state === 'idle';
  if (!skill && !dps && !working) return undefined;
  const box = el('div', 'ov-damage');
  if (skill) box.append(gemIcon(activeGem(skill), 'big'));
  const words = el('div', 'ov-damage-words');
  if (dps) {
    words.append(el('b', 'ov-dps', shortNumber(dps)), el('span', undefined, 'damage a second'));
    box.title = `${Math.round(dps).toLocaleString('en-GB')} a second, as Path of Building works it out`;
  } else words.append(el('b', `ov-dps ${working ? 'shimmer' : 'none'}`, working ? '\u00a0' : 'No damage'), el('span', undefined, working ? 'working it out...' : 'from this skill'));
  if (skill) words.append(el('small', undefined, b.damage?.part && b.damage.part !== skill.name ? `${skill.name}: ${b.damage.part}` : skill.name));
  box.append(words);
  return box;
}

function globe(kind: 'life' | 'es' | 'mana', label: string, value: number, hint: string): HTMLElement {
  const box = el('div', `ov-globe ${kind}`);
  box.title = `${label}: ${value.toLocaleString('en-GB')}. ${hint}`;
  const ball = el('span', 'ov-ball');
  ball.append(el('b', undefined, shortNumber(value)));
  box.append(ball, el('small', undefined, label));
  return box;
}

/** A resistance as a ring that's full at its cap. */
function ring(element: Element, value: number): HTMLElement {
  const low = element !== 'chaos' && value < RES_CAP;
  const box = el('div', `ov-ring ${element}${low ? ' low' : ''}${value < 0 ? ' minus' : ''}`);
  const name = ELEMENT_NAMES[element];
  box.title =
    value < 0
      ? `${name} damage hits you ${-value}% harder.`
      : `${name} damage you take is cut by ${value}%.${low ? ` Get it to ${RES_CAP}%.` : element === 'chaos' ? ' Most builds get by with little of it.' : ''}`;
  const dial = el('span', 'ov-dial');
  dial.style.setProperty('--fill', String(Math.max(0, Math.min(1, value / RES_CAP))));
  dial.append(icon(element));
  box.append(dial, el('b', undefined, `${value}%`));
  return box;
}

/** Life, energy shield and mana as globes, then the resistances as rings. */
export function vitalsBox(v: BuildView): HTMLElement[] {
  const n = v.vitals;
  if (!n) return [];
  const globes = el('div', 'ov-globes');
  if (n.life) globes.append(globe('life', 'Life', n.life, 'You die when it runs out.'));
  if (n.es) globes.append(globe('es', 'Energy shield', n.es, 'Goes before your life, and comes back by itself.'));
  if (n.mana) globes.append(globe('mana', 'Mana', n.mana, 'What your skills cost.'));
  const rings = el('div', 'ov-rings');
  for (const e of ELEMENTS) if (n.res[e] !== undefined) rings.append(ring(e, n.res[e]!));
  return [globes, rings].filter((x) => x.childElementCount);
}

function notePicture(n: HealthNote): HTMLElement {
  const box = el('span', `fix-pic ${n.kind}`);
  box.append(n.kind === 'slot' && n.slot ? glyph(glyphFor(n.slot)) : icon(n.kind === 'slot' ? 'slot' : n.kind));
  return box;
}

/**
 * What to fix first, a few at a time; a note about a slot opens it. With
 * nothing to fix, it says so.
 */
export function fixList(b: BuildState, o: { open(slot: string): void; all: boolean; showAll(): void }): HTMLElement {
  const v = b.view!;
  // A character off poe.ninja is one that's played.
  const played = v.source?.kind === 'text' && v.source.text.includes('poe.ninja/');
  const own = b.edits?.own ?? (b.edits ? undefined : v.vitals);
  const notes = buildHealth({ ...v, played, ...(own ? { own } : {}) });
  const box = el('section', 'fix-first');
  const urgent = notes.some((n) => n.tone === 'bad');
  box.append(el('h3', undefined, !notes.length ? 'All good' : urgent ? 'Fix first' : 'Worth a look'));
  if (!notes.length) {
    const ok = el('div', 'fix-row good');
    const pic = el('span', 'fix-pic good');
    pic.append(icon('check'));
    const words = el('span', 'fix-words');
    words.append(el('b', undefined, 'Nothing to fix'), el('small', undefined, 'Resistances, attributes and slots are fine.'));
    ok.append(pic, words);
    box.append(ok);
    return box;
  }
  const shown = o.all ? notes : notes.slice(0, 4);
  for (const n of shown) {
    const row = el(n.slot ? 'button' : 'div', `fix-row ${n.tone}`);
    if (row instanceof HTMLButtonElement) {
      row.type = 'button';
      row.addEventListener('click', () => o.open(n.slot!));
    }
    row.dataset.fix = n.id;
    const words = el('span', 'fix-words');
    words.append(el('b', undefined, n.title), el('small', undefined, n.fix));
    row.append(notePicture(n), words);
    box.append(row);
  }
  if (notes.length > shown.length) {
    const more = el('button', 'link fix-more', `${notes.length - shown.length} more`);
    more.type = 'button';
    more.addEventListener('click', o.showAll);
    box.append(more);
  }
  return box;
}
