import {
  addChase,
  availableLooks,
  baseGroupLabel,
  baseGroups,
  CHASE_ITEM_LEVELS,
  CHASE_RARITIES,
  CHASE_STYLE,
  chaseRules,
  currentBuild,
  currentChaseLook,
  findBase,
  findGroup,
  groupChaseName,
  lookStyle,
  hasRarityBorder,
  readChase,
  readChaseRule,
  removeChase,
  searchBases,
  searchGroups,
  setChaseLook,
  setRarityBorder,
  updateChase,
  WEAPONS,
  type BaseGroup,
  type ChaseBase,
  type ChaseLook,
  type FilterDocument,
  type GearBase,
} from '../../core/filter';
import { h, itemLabel, rarityCheck, ruleLabel } from './preview';

/**
 * "Chase bases": pick gear bases (say, Warmonger Bow) to stand out. Shown on
 * the Build & strictness page and on Simple mode's Class page; the caller
 * puts it in a card. Each pick is a rule at the top of the filter (see
 * core/filter/chase-bases.ts), so it shows at every strictness.
 */

export interface ChaseHost {
  doc(): FilterDocument | null;
  /** Runs a change as one undo step and redraws. */
  edit(change: (doc: FilterDocument) => void, key?: string): void;
  status(message: string, warn?: boolean): void;
}

const LOOK_NAMES: Record<ChaseLook, string> = { chase: 'Chase', s: 'S tier', a: 'A tier', b: 'B tier' };
const RARITY_SHORT: Record<string, string> = { Normal: 'Normal', Magic: 'Magic', Rare: 'Rare' };

const ui = {
  query: '',
  group: localStorage.getItem('fd.chase.group') ?? '',
  /** Look for the first pick, before any chase rule exists. */
  look: 'chase' as ChaseLook,
  refocus: false,
};

const groups = baseGroups();

/** The group to browse first: the one picked last, else the first weapon of the build. */
function defaultGroup(doc: FilterDocument): string {
  if (groups.some((g) => g.key === ui.group)) return ui.group;
  const build = currentBuild(doc);
  const weapon = build.className ? WEAPONS.find((w) => build.gear.includes(w.id) && groups.some((g) => g.key === w.itemClass)) : undefined;
  return weapon?.itemClass ?? groups[0]?.key ?? '';
}

/** Scroll boxes around an element, innermost first. */
function scrollers(el: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (/(auto|scroll|overlay)/.test(overflowY) || p === document.scrollingElement) out.push(p);
  }
  return out;
}

/**
 * Runs an edit (which redraws the whole page) and puts the view back where
 * it was: the control that was used stays under the pointer, the list of
 * bases keeps its own scroll, and nothing jumps to the top.
 */
export function keepPlace(from: Element | null, run: () => void): void {
  const card = from?.closest<HTMLElement>('.ch, .gt, .gm');
  if (!from || !card) {
    run();
    return;
  }
  const inWizard = !!card.closest('.s-wizard');
  const key = from.closest('[data-place]')?.getAttribute('data-place') ?? '';
  const top = from.getBoundingClientRect().top;
  const cardTop = card.getBoundingClientRect().top;
  const resultsTop = card.querySelector('.ch-results')?.scrollTop ?? 0;
  const outer = scrollers(card).map((el) => [el, el.scrollTop] as const);
  run();
  const restore = () => {
    const next = [...document.querySelectorAll<HTMLElement>('.ch, .gt, .gm')].find((c) => !!c.closest('.s-wizard') === inWizard && c.id === card.id);
    if (!next) return;
    const results = next.querySelector<HTMLElement>('.ch-results');
    if (results) results.scrollTop = resultsTop;
    // Same boxes still on screen (only the card was redrawn): their scroll first.
    for (const [el, y] of outer) if (el.isConnected) el.scrollTop = y;
    const target = key ? next.querySelector(`[data-place="${CSS.escape(key)}"]`) : null;
    let delta = target ? target.getBoundingClientRect().top - top : next.getBoundingClientRect().top - cardTop;
    for (const el of scrollers(next)) {
      if (Math.abs(delta) < 1) break;
      const before = el.scrollTop;
      el.scrollTop = before + delta;
      delta -= el.scrollTop - before;
    }
  };
  restore();
  // Some pages redraw on the next frame.
  requestAnimationFrame(restore);
}

export function chaseCard(host: ChaseHost): HTMLElement {
  const doc = host.doc();
  if (!doc) return h('div');
  const chased = readChase(doc);
  const look = currentChaseLook(doc) ?? ui.look;

  const isChased = (name: string) => chased.some((c) => c.name === name);
  /** An edit started from `from`, keeping the page where it is. */
  const run = (from: EventTarget | null, change: (d: FilterDocument) => void) =>
    keepPlace(from instanceof Element ? from : null, () => host.edit(change));
  const toggle = (base: GearBase, from: EventTarget | null) => {
    if (isChased(base.name)) {
      run(from, (d) => removeChase(d, base.name));
      host.status(`${base.name} is no longer chased.`);
    } else {
      run(from, (d) => addChase(d, { name: base.name, rarity: [...CHASE_RARITIES] }, ui.look));
      host.status(`${base.name} will stand out, at any strictness.`);
    }
  };
  const toggleGroup = (g: BaseGroup, from: EventTarget | null) => {
    const name = groupChaseName(g);
    if (isChased(name)) {
      run(from, (d) => removeChase(d, name));
      host.status(`${name}: no longer chased.`);
    } else {
      run(from, (d) => addChase(d, { name, group: g.key, rarity: [...CHASE_RARITIES] }, ui.look));
      host.status(`${name} will stand out, at any strictness. Pick an item level to keep only crafting bases.`);
    }
  };

  // Look -------------------------------------------------------------------
  const looks = availableLooks(doc);
  const lookRow = h(
    'div',
    { class: 'ch-looks', title: 'How chased bases look' },
    ...looks.map((l) => {
      const active = look === l;
      return h(
        'button',
        {
          class: `ch-look${active ? ' active' : ''}`,
          'data-chase-look': l,
          'data-place': `look:${l}`,
          'aria-pressed': active ? 'true' : 'false',
          title: l === 'chase' ? 'Their own green look' : `Look like your ${LOOK_NAMES[l]}`,
          onclick: (e) => {
            ui.look = l;
            if (chased.length) {
              run(e.currentTarget, (d) => setChaseLook(d, l));
              host.status(`Chase bases now look like ${l === 'chase' ? 'their own green' : `your ${LOOK_NAMES[l]}`}.`);
            } else host.status(`New chase bases will look like ${l === 'chase' ? 'their own green' : `your ${LOOK_NAMES[l]}`}.`);
          },
        },
        itemLabel(lookStyle(doc, l) ?? CHASE_STYLE, LOOK_NAMES[l], 'Show', 0.3),
      );
    }),
  );

  // Picked bases -----------------------------------------------------------
  const row = (c: ChaseBase) => {
    const rule = chaseRules(doc).find((b) => readChaseRule(b).name === c.name)!;
    const bordered = hasRarityBorder(rule);
    const base = c.group ? undefined : findBase(c.name);
    const group = c.group ? findGroup(c.group) : undefined;
    const meta = base ? `${baseGroupLabel(base)} · ${base.level}` : group ? `${group.bases.length} bases` : c.group ? 'Group' : '';
    const level = h(
      'select',
      {
        class: 'ch-ilvl',
        title: 'Item level',
        'data-place': `ilvl:${c.name}`,
        onchange: (e) => {
          const v = Number((e.target as HTMLSelectElement).value);
          run(e.currentTarget, (d) => updateChase(d, c.name, { itemLevel: v || undefined }));
          host.status(`${c.name}: ${v ? `item level ${v}+` : 'any item level'}.`);
        },
      },
      h('option', { value: '0' }, 'Any ilvl'),
      ...CHASE_ITEM_LEVELS.map((n) => h('option', { value: String(n) }, `ilvl ${n}+`)),
    );
    level.value = String(c.itemLevel && (CHASE_ITEM_LEVELS as readonly number[]).includes(c.itemLevel) ? c.itemLevel : 0);
    if (c.itemLevel && level.value === '0') {
      level.append(h('option', { value: String(c.itemLevel) }, `ilvl ${c.itemLevel}+`));
      level.value = String(c.itemLevel);
    }
    return h(
      'div',
      { class: `ch-row${c.group ? ' ch-row-group' : ''}${bordered ? ' bordered' : ''}`, 'data-chase': c.name },
      h('div', { class: 'ch-name' }, ruleLabel(rule, c.name, 'Show', 0.36), meta ? h('span', { class: 'ch-meta' }, meta) : null),
      h(
        'div',
        { class: 'ch-quality' },
        h(
          'div',
          { class: 's-chips ch-rarities' },
          ...CHASE_RARITIES.map((r) => {
            const on = c.rarity.includes(r);
            return h(
              'button',
              {
                class: `s-chip ch-rarity rarity-${r.toLowerCase()}${on ? ' active' : ''}`,
                'data-chase-rarity': r,
                'data-place': `rarity:${c.name}:${r}`,
                'aria-pressed': on ? 'true' : 'false',
                onclick: (e) => {
                  const next = on ? c.rarity.filter((x) => x !== r) : [...c.rarity, r];
                  if (!next.length) {
                    host.status('Keep at least one rarity, or remove the base.', true);
                    return;
                  }
                  run(e.currentTarget, (d) => updateChase(d, c.name, { rarity: CHASE_RARITIES.filter((x) => next.includes(x)) }));
                  host.status(`${c.name}: ${CHASE_RARITIES.filter((x) => next.includes(x)).join(', ')}.`);
                },
              },
              RARITY_SHORT[r] ?? r,
            );
          }),
        ),
        rarityCheck(bordered, (on, box) => {
          run(box, (d) => {
            const found = chaseRules(d).find((b) => readChaseRule(b).name === c.name);
            if (found) setRarityBorder(found, on);
          });
          host.status(on ? `${c.name}: border in its rarity colour. Save to see it in game.` : `${c.name}: the chase border.`);
        }, `border:${c.name}`),
      ),
      level,
      h(
        'button',
        {
          class: 'btn ghost ch-remove',
          title: `Stop chasing ${c.name}`,
          onclick: (e) => {
            run(e.currentTarget, (d) => removeChase(d, c.name));
            host.status(`${c.name} is no longer chased.`);
          },
        },
        '×',
      ),
    );
  };
  const list = chased.length
    ? h('div', { class: 'ch-list' }, ...chased.map(row))
    : h('p', { class: 'ch-empty' }, 'None yet. Find one below.');

  // Find and browse --------------------------------------------------------
  const chip = (b: GearBase, withGroup: boolean) => {
    const on = isChased(b.name);
    return h(
      'button',
      {
        class: `s-chip ch-base${on ? ' active' : ''}`,
        'data-chase-base': b.name,
        'data-place': `base:${b.name}`,
        'aria-pressed': on ? 'true' : 'false',
        title: `${baseGroupLabel(b)}, level ${b.level}`,
        onclick: (e) => {
          ui.refocus = !!ui.query;
          ui.query = '';
          toggle(b, e.currentTarget);
        },
      },
      b.name,
      h('span', { class: 'ch-lvl' }, withGroup ? `${baseGroupLabel(b)} · ${b.level}` : String(b.level)),
    );
  };
  /** A whole group: "All Rings". */
  const groupChip = (g: BaseGroup) => {
    const name = groupChaseName(g);
    const on = isChased(name);
    return h(
      'button',
      {
        class: `s-chip ch-group-chip${on ? ' active' : ''}`,
        'data-chase-group': g.key,
        'data-place': `group:${g.key}`,
        'aria-pressed': on ? 'true' : 'false',
        title: on ? `Stop chasing ${name.toLowerCase()}` : `Every ${g.label.replace(/ · All$/, '')} base, ${g.bases.length} in all`,
        onclick: (e) => {
          ui.refocus = !!ui.query;
          ui.query = '';
          toggleGroup(g, e.currentTarget);
        },
      },
      name,
      h('span', { class: 'ch-lvl' }, `${g.bases.length} bases`),
    );
  };
  const results = h('div', { class: 's-chips ch-results' });
  const group = defaultGroup(doc);
  const groupSlot = h('div', { class: 'ch-group-slot' });
  const fill = () => {
    results.replaceChildren();
    if (ui.query.trim()) {
      const found = searchBases(ui.query);
      const kinds = searchGroups(ui.query);
      results.append(...kinds.map(groupChip), ...found.map((b) => chip(b, true)));
      if (!found.length && !kinds.length) results.append(h('span', { class: 'ch-empty' }, 'No base by that name.'));
      return;
    }
    const g = groups.find((x) => x.key === group);
    results.append(...(g?.bases ?? []).filter((b) => !b.name.startsWith('Runeforged ')).map((b) => chip(b, false)));
  };
  const search = h('input', {
    type: 'search',
    class: 'ch-search',
    'data-place': 'search',
    placeholder: 'Find a base or group, e.g. Warmonger Bow, Rings',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  search.value = ui.query;
  search.addEventListener('input', () => {
    ui.query = search.value;
    fill();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const first = searchBases(ui.query)[0];
    const kind = first ? undefined : searchGroups(ui.query)[0];
    if (!first && !kind) return;
    e.preventDefault();
    ui.query = '';
    ui.refocus = true;
    const name = first ? first.name : groupChaseName(kind!);
    if (isChased(name)) host.status(`${name} is already chased.`);
    else if (first) toggle(first, search);
    else toggleGroup(kind!, search);
  });
  const browse = h(
    'select',
    {
      class: 'ch-group',
      title: 'Browse a kind of base',
      onchange: (e) => {
        ui.group = (e.target as HTMLSelectElement).value;
        localStorage.setItem('fd.chase.group', ui.group);
        ui.query = '';
        search.value = '';
        // Redraw just the chips and the group button.
        const g = groups.find((x) => x.key === ui.group);
        results.replaceChildren(...(g?.bases ?? []).filter((b) => !b.name.startsWith('Runeforged ')).map((b) => chip(b, false)));
        groupSlot.replaceChildren(...(g ? [groupChip(g)] : []));
      },
    },
    ...['Weapons', 'Off-hands', 'Armour', 'Jewellery'].map((section) =>
      h('optgroup', { label: section }, ...groups.filter((g) => g.section === section).map((g) => h('option', { value: g.key }, g.label))),
    ),
  );
  browse.value = group;
  const browsed = groups.find((x) => x.key === group);
  if (browsed) groupSlot.append(groupChip(browsed));
  fill();
  if (ui.refocus) {
    ui.refocus = false;
    requestAnimationFrame(() => search.focus({ preventScroll: true }));
  }

  return h(
    'div',
    { class: 'ch' },
    h(
      'div',
      { class: 'ch-head' },
      h('div', {}, h('h2', { class: 'ch-title' }, 'Chase bases'), h('div', { class: 'ch-hint' }, 'Bases, or whole groups like all Rings, that stand out at any strictness.')),
      lookRow,
    ),
    list,
    h('div', { class: 'ch-find' }, h('div', { class: 'ch-search-wrap' }, search), browse, groupSlot),
    results,
  );
}
