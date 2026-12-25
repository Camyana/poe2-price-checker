/**
 * Changes made to a loaded build in the app: its gems (the Path of Building
 * page's Skills tab) and the items it wears (the item creator). The build as
 * imported is kept as it was, and the changes are put into its XML here, so
 * Path of Building, Compare, the passive tree and the page itself all read
 * one build: the changed one. Pure.
 *
 * Passive tree edits aren't here: the tree keeps its own (TreeState in
 * src/main/trade-market.ts), worked out on top of the changed build.
 */
import { decodeEntities } from './xml';

export interface GemEdits {
  /** The <Skills> section as Path of Building saves it, with the changes in it. */
  skills: string;
  /** The main skill's group, counted from 1 (it moves when a skill before it goes). */
  main: number;
}

export interface BuildEdits {
  gems?: GemEdits;
  /**
   * Items worn instead of the build's own: PoB's slot name ("Body Armour",
   * "Weapon 1 Swap") -> the item's text, or '' for an empty slot. A slot not
   * here has the build's own item.
   */
  items?: Record<string, string>;
}

/** Slots an item can be put in, in a fixed order: an item's id in the build comes from its slot's place here. */
export const EDIT_SLOTS = [
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Belt',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Ring 3',
  'Flask 1',
  'Flask 2',
  'Charm 1',
  'Charm 2',
  'Charm 3',
  'Charm 4',
  'Charm 5',
  'Charm 6',
] as const;

export function isEditSlot(slot: string): boolean {
  return (EDIT_SLOTS as readonly string[]).includes(slot);
}

export function hasEdits(edits: BuildEdits | undefined): boolean {
  return !!edits && (!!edits.gems || Object.keys(edits.items ?? {}).length > 0);
}

/** Puts item changes on top of the ones there: text wears it, '' empties the slot, null puts the build's own item back. */
export function mergeItems(items: Record<string, string> | undefined, change: Record<string, string | null>): Record<string, string> | undefined {
  const out = { ...items };
  for (const [slot, text] of Object.entries(change)) {
    if (!isEditSlot(slot)) continue;
    if (text === null) delete out[slot];
    else out[slot] = text.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

/** Edits read back from disk (or from a page): only what makes sense is kept. */
export function readEdits(raw: unknown): BuildEdits {
  const out: BuildEdits = {};
  if (!raw || typeof raw !== 'object') return out;
  const { gems, items } = raw as { gems?: unknown; items?: unknown };
  if (gems && typeof gems === 'object') {
    const { skills, main } = gems as Partial<GemEdits>;
    if (typeof skills === 'string' && /^\s*<Skills\b/.test(skills)) out.gems = { skills, main: Number.isInteger(main) && main! > 0 ? main! : 1 };
  }
  if (items && typeof items === 'object') {
    const texts = Object.entries(items).filter((e): e is [string, string] => typeof e[1] === 'string');
    const kept = mergeItems(undefined, Object.fromEntries(texts));
    if (kept) out.items = kept;
  }
  return out;
}

/** The build's XML with the changes in it. */
export function applyEdits(xml: string, edits: BuildEdits | undefined): string {
  let out = xml;
  if (edits?.gems) out = withGems(out, edits.gems);
  if (edits?.items && Object.keys(edits.items).length) out = withItems(out, edits.items);
  return out;
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const escapeAttr = (text: string) => escapeXml(text).replace(/"/g, '&quot;');

/** A section of the build ("Skills", "Items"): where it starts and ends in the XML, its own tag included. */
function section(xml: string, name: string): { start: number; end: number; open: number } | undefined {
  // Item text has its < escaped, so a tag is a tag wherever it stands.
  const tag = new RegExp(`<${name}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`).exec(xml);
  if (!tag) return undefined;
  const open = tag.index + tag[0].length;
  if (tag[0].endsWith('/>')) return { start: tag.index, end: open, open };
  const close = xml.indexOf(`</${name}>`, open);
  return close < 0 ? undefined : { start: tag.index, end: close + name.length + 3, open };
}

function setAttr(tag: string, name: string, value: string): string {
  const at = new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*')`);
  if (at.test(tag)) return tag.replace(at, (_m, lead: string) => `${lead}"${escapeAttr(value)}"`);
  return tag.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${name}="${escapeAttr(value)}"${slash}>`);
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? '') : undefined;
}

function withGems(xml: string, gems: GemEdits): string {
  const at = section(xml, 'Skills');
  let out: string;
  if (at) out = xml.slice(0, at.start) + gems.skills.trim() + xml.slice(at.end);
  else out = xml.replace(/<\/PathOfBuilding2?>\s*$/, (close) => `${gems.skills.trim()}${close}`);
  const build = /<Build(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(out);
  if (!build) return out;
  return out.slice(0, build.index) + setAttr(build[0], 'mainSocketGroup', String(gems.main)) + out.slice(build.index + build[0].length);
}

function withItems(xml: string, items: Record<string, string>): string {
  const at = section(xml, 'Items');
  if (!at) return xml;
  let body = xml.slice(at.start, at.end);
  const root = xml.slice(at.start, at.open);
  if (root.endsWith('/>')) body = `${root.replace(/\s*\/>$/, '>')}</Items>`;
  let top = 0;
  for (const m of body.matchAll(/<Item(?=\s)(?:[^>"']|"[^"]*"|'[^']*')*>/g)) top = Math.max(top, Number(attr(m[0], 'id')) || 0);
  const added: string[] = [];
  const ids: [string, number][] = [];
  EDIT_SLOTS.forEach((slot, i) => {
    const text = items[slot];
    if (text === undefined) return;
    // The same id whatever else is worn: a skill the item grants is tied to it in the gems section.
    const id = text ? top + 1 + i : 0;
    if (text) added.push(`<Item id="${id}">\n${escapeXml(text)}\n</Item>`);
    ids.push([slot, id]);
  });

  // The item set in use, or (old files) the slots right under <Items>.
  const active = attr(root, 'activeItemSet');
  const sets = [...body.matchAll(/<ItemSet(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/g)];
  const set = sets.find((m) => attr(m[0], 'id') === active) ?? sets[0];
  const rootEnd = /^<Items(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(body)![0].length;
  if (!set) {
    const inner = setSlots(body.slice(rootEnd, body.lastIndexOf('</Items>')), ids);
    body = `${body.slice(0, rootEnd)}${added.join('')}${inner}</Items>`;
  } else {
    let open = set[0];
    let start = set.index!;
    let end = start + open.length;
    let inner = '';
    if (open.endsWith('/>')) open = open.replace(/\s*\/>$/, '>');
    else {
      const close = body.indexOf('</ItemSet>', end);
      if (close < 0) return xml;
      inner = body.slice(end, close);
      end = close + '</ItemSet>'.length;
    }
    body = `${body.slice(0, start)}${open}${setSlots(inner, ids)}</ItemSet>${body.slice(end)}`;
    // PoB reads the items before the sets that wear them.
    start = body.search(/<ItemSet(?=[\s/>])/);
    body = body.slice(0, start) + added.join('') + body.slice(start);
  }
  return xml.slice(0, at.start) + body + xml.slice(at.end);
}

/** The slots of an item set with these items in them. */
function setSlots(inner: string, ids: [string, number][]): string {
  let out = inner;
  for (const [slot, id] of ids) {
    let found = false;
    out = out.replace(/<Slot(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/g, (tag) => {
      if (found || attr(tag, 'name') !== slot) return tag;
      found = true;
      // The old item's page address isn't the new one's.
      return setAttr(tag.replace(/\sitemPbURL\s*=\s*("[^"]*"|'[^']*')/, ''), 'itemId', String(id));
    });
    // PoB counts a flask or charm only when it's switched on.
    if (!found && id) out += `<Slot name="${slot}" itemId="${id}"${/^(Flask|Charm)/.test(slot) ? ' active="true"' : ''}/>`;
  }
  return out;
}
