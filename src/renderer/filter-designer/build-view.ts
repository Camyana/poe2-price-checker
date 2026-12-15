import {
  applyBuild,
  applyLevel,
  ARMOURS,
  buildForClass,
  buildSupport,
  CLASSES,
  currentBuild,
  currentStrictness,
  GEAR_KINDS,
  hasStrictness,
  isBuildRule,
  OFFHANDS,
  readBuild,
  strictnessChanges,
  strictnessCounts,
  STRICTNESS_LEVELS,
  VENDOR,
  WEAPONS,
  type BuildSettings,
  type FilterDocument,
  type GearKind,
} from '../../core/filter';
import { h } from './preview';

/**
 * "Build & strictness": FilterBlade's build wizard and strictness choice,
 * inside the designer. Pick a class (or the gear you use), then slide the
 * strictness while you play; every change is one undo step, and "Save as
 * I slide" writes the filter straight away.
 */
export interface BuildViewContext {
  doc: FilterDocument;
  /** Runs a change as one undo step and redraws. */
  edit(change: (doc: FilterDocument) => void): void;
  save(): Promise<void>;
  status(message: string, warn?: boolean): void;
}

const AUTOSAVE_KEY = 'fd.buildAutosave';
export const RELOAD_COMMAND = '/reloaditemfilter';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The sidebar entry, showing the filter's strictness. */
export function buildNavButton(doc: FilterDocument, active: boolean, open: () => void): HTMLElement {
  const level = hasStrictness(doc) ? STRICTNESS_LEVELS[currentStrictness(doc)]!.name : '';
  const build = readBuild(doc);
  return h(
    'button',
    {
      class: `category build-entry${active ? ' active' : ''}`,
      id: 'build-view',
      title: 'Pick your class and gear, and how strict the filter is',
      onclick: open,
    },
    h('span', { class: 'category-name' }, 'Build & strictness'),
    h('span', { class: 'category-count' }, [build?.className, level].filter(Boolean).join(' · ')),
  );
}

export function renderBuildView(main: HTMLElement, ctx: BuildViewContext): void {
  const { doc } = ctx;
  const build = currentBuild(doc);
  const support = buildSupport(doc);
  main.append(
    h(
      'div',
      { class: 'bx' },
      h(
        'div',
        { class: 'tiers-head' },
        h('h1', {}, 'Build & strictness'),
        h('span', { class: 'muted' }, 'Pick your class and gear, then how much to show.'),
      ),
      strictnessCard(ctx),
      support.campaign || support.maps ? classCard(ctx, build) : null,
      support.campaign || support.maps
        ? gearCard(ctx, build)
        : h('section', { class: 'bx-card' }, h('h2', {}, 'Class and gear'), h('p', { class: 'muted' }, 'This filter has no NeverSink class rules to switch.')),
      support.vendor ? vendorCard(ctx, build) : null,
      support.maps ? mapsCard(ctx, build) : null,
    ),
  );
}

// ---------------------------------------------------------------------------
// Strictness

function strictnessCard(ctx: BuildViewContext): HTMLElement {
  const { doc } = ctx;
  if (!hasStrictness(doc)) {
    return h(
      'section',
      { class: 'bx-card' },
      h('h2', {}, 'Strictness'),
      h('p', { class: 'muted' }, 'This filter has no strictness marks (NeverSink and FilterBlade filters have them), so there is nothing to slide.'),
    );
  }
  const level = currentStrictness(doc);
  const counts = strictnessCounts(doc);
  const skip = readBuild(doc) ? isBuildRule : undefined;
  const name = h('span', { class: 'bx-level-name', id: 'bx-level-name' }, STRICTNESS_LEVELS[level]!.name);
  const hint = h('p', { class: 'bx-hint', id: 'bx-level-hint' }, STRICTNESS_LEVELS[level]!.hint);
  const preview = h('p', { class: 'bx-preview', id: 'bx-preview' }, nowText(counts));

  const slider = h('input', {
    type: 'range',
    id: 'bx-strictness',
    min: 0,
    max: STRICTNESS_LEVELS.length - 1,
    step: 1,
    value: level,
    'aria-label': 'Strictness',
  });
  const describe = (to: number) => {
    name.textContent = STRICTNESS_LEVELS[to]!.name;
    hint.textContent = STRICTNESS_LEVELS[to]!.hint;
    preview.textContent = to === level ? nowText(counts) : changeText(doc, to, skip);
    ticks.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === to));
  };
  const commit = (to: number) => {
    if (to === level) return describe(to);
    let changed = 0;
    ctx.edit((d) => {
      const r = applyLevel(d, to);
      changed = r.strictness.length + r.build.length;
    });
    ctx.status(`${STRICTNESS_LEVELS[to]!.name}: ${plural(changed, 'rule')} changed.`);
    if (autosave()) void ctx.save();
  };
  slider.addEventListener('input', () => describe(Number(slider.value)));
  slider.addEventListener('change', () => commit(Number(slider.value)));

  const ticks = h(
    'div',
    { class: 'bx-ticks' },
    ...STRICTNESS_LEVELS.map((l) =>
      h(
        'button',
        { class: l.id === level ? 'active' : '', 'data-level': l.id, title: l.hint, onclick: () => commit(l.id) },
        l.name.replace('Uber Plus', 'Uber+'),
      ),
    ),
  );

  const save = h('input', { type: 'checkbox', id: 'bx-autosave', checked: autosave() });
  save.addEventListener('change', () => {
    localStorage.setItem(AUTOSAVE_KEY, (save as HTMLInputElement).checked ? '1' : '0');
    if ((save as HTMLInputElement).checked) void ctx.save();
  });
  const copy = h(
    'button',
    {
      class: 'btn ghost small',
      id: 'bx-copy-reload',
      title: 'Copy it, then in game: Enter, Ctrl+V, Enter',
      onclick: () => {
        void navigator.clipboard.writeText(RELOAD_COMMAND).then(
          () => ctx.status(`Copied ${RELOAD_COMMAND}. In game: Enter, Ctrl+V, Enter.`),
          () => ctx.status(`Type ${RELOAD_COMMAND} in game chat to reload the filter.`),
        );
      },
    },
    `Copy ${RELOAD_COMMAND}`,
  );

  return h(
    'section',
    { class: 'bx-card bx-strict' },
    h('div', { class: 'bx-card-head' }, h('h2', {}, 'Strictness'), name),
    slider,
    ticks,
    hint,
    preview,
    h(
      'div',
      { class: 'bx-row' },
      h('label', { class: 'bx-check' }, save, ' Save as I slide'),
      h('span', { class: 'muted' }, 'then reload in game:'),
      copy,
    ),
  );
}

function autosave(): boolean {
  return localStorage.getItem(AUTOSAVE_KEY) === '1';
}

function nowText(counts: { show: number; off: number; hide: number }): string {
  return `${plural(counts.show, 'rule')} show, ${counts.off} off, ${counts.hide} hide.`;
}

function changeText(doc: FilterDocument, to: number, skip?: Parameters<typeof strictnessChanges>[2]): string {
  const changes = strictnessChanges(doc, to, skip);
  const more = (s: string) => changes.filter((c) => c.to === s).length;
  const parts = [
    more('show') && `${more('show')} more show`,
    more('off') && `${more('off')} switch off`,
    more('hide') && `${more('hide')} hide`,
  ].filter(Boolean);
  return parts.length ? `Moving here: ${parts.join(', ')}.` : 'Nothing changes.';
}

// ---------------------------------------------------------------------------
// Class and gear

function classCard(ctx: BuildViewContext, build: BuildSettings): HTMLElement {
  const labelOf = (id: string) => GEAR_KINDS.find((g) => g.id === id)?.label ?? id;
  return h(
    'section',
    { class: 'bx-card' },
    h('div', { class: 'bx-card-head' }, h('h2', {}, 'Class'), h('span', { class: 'muted' }, build.className ? '' : build.gear.length === GEAR_KINDS.length ? 'Every class' : 'Custom gear')),
    h(
      'div',
      { class: 'bx-classes' },
      ...CLASSES.map((c) =>
        h(
          'button',
          {
            class: `bx-class${build.className === c.name ? ' active' : ''}`,
            'data-class': c.name,
            title: `Starts with: ${c.gear.map(labelOf).join(', ')}`,
            // The first time, vendor and map settings start from FilterBlade's defaults; after that they are kept.
            onclick: () => change(ctx, buildForClass(c.name, readBuild(ctx.doc) ? build : undefined), `${c.name}: gear for the class picked.`),
          },
          h('span', { class: 'bx-class-name' }, c.name),
          h('span', { class: 'bx-class-gear' }, c.gear.filter((g) => !ARMOURS.some((a) => a.id === g)).map((g) => labelOf(g).replace('One Hand ', '1H ').replace('Two Hand ', '2H ')).join(', ')),
        ),
      ),
    ),
  );
}

function gearCard(ctx: BuildViewContext, build: BuildSettings): HTMLElement {
  const group = (title: string, kinds: GearKind[]) =>
    h(
      'div',
      { class: 'bx-group' },
      h('h3', {}, title),
      h(
        'div',
        { class: 'chips' },
        ...kinds.map((k) => {
          const on = build.gear.includes(k.id);
          return h(
            'button',
            {
              class: `chip bx-gear${on ? ' active' : ''}`,
              'data-gear': k.id,
              'aria-pressed': on ? 'true' : 'false',
              onclick: () => {
                const gear = on ? build.gear.filter((g) => g !== k.id) : [...build.gear, k.id];
                change(ctx, { ...build, gear: GEAR_KINDS.map((g) => g.id).filter((id) => gear.includes(id)) }, `${k.label} ${on ? 'off' : 'on'}.`);
              },
            },
            k.label,
          );
        }),
      ),
    );
  const all = build.gear.length === GEAR_KINDS.length;
  return h(
    'section',
    { class: 'bx-card' },
    h(
      'div',
      { class: 'bx-card-head' },
      h('h2', {}, 'Gear you use'),
      h('span', { class: 'muted' }, all ? 'Everything' : `${build.gear.length} of ${GEAR_KINDS.length}`),
      h(
        'button',
        {
          class: 'btn ghost small bx-all',
          id: 'bx-all-gear',
          disabled: all,
          title: 'Pick every kind of gear again (NeverSink default)',
          onclick: () => change(ctx, { ...build, gear: GEAR_KINDS.map((g) => g.id) }, 'All gear picked.'),
        },
        'All',
      ),
    ),
    h('p', { class: 'muted bx-note' }, 'Campaign: gear you don’t pick is switched off. Maps: see below.'),
    group('Weapons', WEAPONS),
    group('Off-hands', OFFHANDS),
    group('Armour', ARMOURS),
  );
}

function vendorCard(ctx: BuildViewContext, build: BuildSettings): HTMLElement {
  return h(
    'section',
    { class: 'bx-card' },
    h('div', { class: 'bx-card-head' }, h('h2', {}, 'Campaign vendor items'), h('span', { class: 'muted' }, 'Any rare or magic gear, to sell')),
    h(
      'div',
      { class: 'chips' },
      ...VENDOR.map((v) => {
        const on = build.vendor.includes(v.id);
        return h(
          'button',
          {
            class: `chip bx-vendor${on ? ' active' : ''}`,
            'data-vendor': v.id,
            'aria-pressed': on ? 'true' : 'false',
            title: on ? 'Shown' : v.off === 'hide' ? 'Hidden' : 'Not highlighted',
            onclick: () => {
              const vendor = on ? build.vendor.filter((x) => x !== v.id) : [...build.vendor, v.id];
              change(ctx, { ...build, vendor: VENDOR.map((x) => x.id).filter((id) => vendor.includes(id)) }, `${v.label} ${on ? 'off' : 'on'}.`);
            },
          },
          v.label,
        );
      }),
    ),
  );
}

function mapsCard(ctx: BuildViewContext, build: BuildSettings): HTMLElement {
  const toggle = (id: string, on: boolean, label: string, flip: (on: boolean) => BuildSettings, disabled = false) => {
    const input = h('input', { type: 'checkbox', id, checked: on, disabled });
    input.addEventListener('change', () => change(ctx, flip((input as HTMLInputElement).checked), `${label}: ${(input as HTMLInputElement).checked ? 'on' : 'off'}.`));
    return h('label', { class: `bx-toggle${disabled ? ' disabled' : ''}` }, h('span', { class: 'switch' }, input, h('span', { class: 'slider' })), label);
  };
  return h(
    'section',
    { class: 'bx-card' },
    h('div', { class: 'bx-card-head' }, h('h2', {}, 'Maps')),
    toggle('bx-hide-other', build.hideOtherGear, 'Hide gear I don’t use', (on) => ({ ...build, hideOtherGear: on })),
    toggle(
      'bx-hide-bases',
      build.hideOtherBases,
      'Normal and magic bases too',
      (on) => ({ ...build, hideOtherBases: on }),
      !build.hideOtherGear,
    ),
    h(
      'p',
      { class: 'muted bx-note' },
      'Uses NeverSink’s own hiding rules. Items with sockets, quality or a high mod tier still show, and so does anything rarer (uniques, exceptional bases).',
    ),
  );
}

function change(ctx: BuildViewContext, next: BuildSettings, message: string): void {
  let changed = 0;
  ctx.edit((d) => {
    changed = applyBuild(d, next).length;
  });
  ctx.status(`${message} ${plural(changed, 'rule')} changed.`);
}
