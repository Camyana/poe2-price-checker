/**
 * The last step of "Find a path": following it, on the item from the game or
 * on a base of its own, white or blue. It says what to do with the item as it is now,
 * and can do it here, one move at a time or until an item is finished. The
 * craft on the Craft screen isn't touched.
 */
import {
  affixLimits,
  CraftSession,
  bundledCraftPools,
  modText,
  omen,
  percent,
  wellChoices,
  takeWellChoice,
  type Affix,
  type CraftItem,
  type PlanModel,
  type PlannedMove,
  type RoutePlayer,
  type Side,
} from '../../core/crafting';
import { button, el, type Child } from './dom';
import { hiddenGlyphs } from './glyphs';
import { affixRows, affixStyle, affixText, banner, baseName, fixedRows, icon, itemFlags, lineRow, priceText, socketRow, stepCost, stepList } from './shared';

/** How long a run may take before it gives up. */
const RUN_MS = 3000;

export interface FollowHost {
  render(): void;
  /** Goes on with the item on the Craft screen. */
  openInCraft(item: CraftItem): void;
}

export class Follow {
  private session: CraftSession;
  /** Whether the item came from the game, rather than from a base here. */
  private own = false;
  /** Bases started here, the one being worked on included. */
  private bases = 0;
  /** What the ones before it cost. */
  private before = 0;
  /** What the Well of Souls offers, while the player picks. */
  private choices: Affix[] | undefined;
  /** What the last run came to. */
  private told = '';

  constructor(
    private readonly model: PlanModel,
    private readonly player: RoutePlayer,
    private readonly basePrice: number,
    private readonly host: FollowHost,
  ) {
    this.session = this.start(model.base);
    this.bases = 1;
  }

  private start(item: CraftItem): CraftSession {
    return new CraftSession(bundledCraftPools(), item);
  }

  private get item(): CraftItem {
    return this.session.item;
  }

  /** Takes up an item from the game. */
  take(item: CraftItem): void {
    this.session = this.start(item);
    this.own = true;
    this.bases = this.before = 0;
    this.choices = undefined;
    this.told = '';
  }

  // ---------------------------------------------------------------- what's done

  /** What this base cost so far. */
  private spent(): number {
    const { steps, stepCount } = this.session;
    return (this.own ? 0 : this.basePrice) + steps.slice(0, stepCount).reduce((sum, s) => sum + (stepCost(s.spent) ?? 0), 0);
  }

  private newBase(): void {
    this.before = this.own ? 0 : this.before + this.spent();
    this.bases = this.own ? 1 : this.bases + 1;
    this.own = false;
    this.session = this.start(this.model.base);
    this.choices = undefined;
    this.told = '';
  }

  private readonly act = (run: () => void) => () => {
    run();
    this.host.render();
  };

  private move(move: PlannedMove): void {
    this.told = '';
    this.session.play(this.player.play(this.item, move, Math.random));
  }

  /** Makes every move the route has for this item, until it's finished or given up. */
  private runOut(): void {
    this.told = '';
    for (;;) {
      if (this.finished()) return;
      const move = this.player.at(this.item)?.move;
      if (!move) return;
      this.session.play(this.player.play(this.item, move, Math.random));
    }
  }

  /** One base after another, until an item is finished. */
  private runUntilFinished(): void {
    const until = Date.now() + RUN_MS;
    this.before = this.own ? 0 : this.before + this.spent();
    const first = this.own ? 0 : this.bases;
    this.choices = undefined;
    for (let tries = 1; ; tries++) {
      const one = this.player.try(this.basePrice, Math.random);
      if (one.finished || Date.now() > until) {
        this.own = false;
        this.bases = first + tries;
        this.session = this.start(this.model.base);
        this.session.play(one.steps);
        const count = `${tries.toLocaleString('en-US')} ${tries === 1 ? 'base' : 'bases'}`;
        this.told = one.finished ? `Finished after ${count}.` : `No luck in ${count}. Run it again to go on.`;
        return;
      }
      this.before += one.cost;
    }
  }

  private finished(): boolean {
    return this.model.done(this.model.codesOf(this.item));
  }

  // ---------------------------------------------------------------- the page

  view(): HTMLElement {
    const total = this.before + this.spent();
    return el(
      'div',
      'follow',
      el('div', 'follow-now', this.itemCard(), this.next()),
      el(
        'div',
        'follow-log',
        el(
          'div',
          'follow-head',
          el('span', 'pane-title', this.own ? 'Your item' : `Base ${this.bases.toLocaleString('en-US')}`),
          el('span', 'follow-cost', `${priceText(this.spent(), total)} on this one`, this.before > 0 && ` · ${priceText(total)} in all`),
        ),
        stepList(this.session, this.own ? 'Your item' : baseName(this.model.base), (count) => {
          this.session.goTo(count);
          this.choices = undefined;
          this.told = '';
          this.host.render();
        }),
        el('div', 'plan-small', this.own ? 'After a move in the game, press the key over the item again and this follows along.' : 'Simulated: nothing here touches your items. Click a step to go back to it.'),
      ),
    );
  }

  /** The item, the wanted stats it has marked. */
  private itemCard(): HTMLElement {
    const { item, model } = this;
    const pool = model.poolOf(item);
    const limits = affixLimits({ ...item, rarity: 'Rare' });
    const side = (s: Side) => {
      const on = item.affixes.filter((a) => a.side === s);
      const rows = on.map((a) => {
        const good = !a.pending && model.kinds[model.kindOfMod(a.mod, s)]!.hit >= 0;
        return el('div', `affix side-${s} ${affixStyle(a).tone}${good ? ' good' : ''}`, ...affixRows(pool, a, good && el('span', 'good-mark', '✓')));
      });
      for (let i = on.length; i < limits[s]; i++) rows.push(el('div', `affix side-${s} slot`, lineRow(s, '', '·')));
      return rows;
    };
    return el(
      'div',
      'item',
      banner(item.rarity, item.base, item.name),
      el('div', 'tooltip', el('div', 'item-level', `Item level ${item.itemLevel}`), socketRow(item), ...fixedRows(item), ...side('P'), el('div', 'tt-sep'), ...side('S'), itemFlags(item)),
    );
  }

  private next(): HTMLElement {
    const { item, player, choices } = this;
    const newBase = button('chip-button', this.act(() => this.newBase()), 'New base');
    const box = (cls: string, title: string, ...children: Child[]) =>
      el('div', `next-box ${cls}`, el('div', 'omens-title', title), ...children, this.told && el('div', 'plan-small', this.told), this.runs());
    if (this.finished()) return box('done', 'Finished', el('div', 'plan-now', 'It has every stat you want.'), el('div', 'button-row', newBase, this.toCraft()));
    if (item.corrupted || item.mirrored || item.sanctified) return box('stop', 'Next', el('div', 'plan-now', 'Nothing can be crafted on this one any more.'), el('div', 'button-row', newBase));
    if (choices) return box('', 'The Well of Souls offers', ...this.wellChoices(choices));
    if (item.affixes.some((a) => a.pending?.kind === 'desecrated')) return box('', 'Next: reveal it at the Well of Souls', ...this.reveal());
    if (item.affixes.some((a) => a.pending)) return box('', 'Next', el('div', 'plan-now', 'Mark every modifier the path names, then reforge it at the bench.'), this.toCraft());
    const at = player.at(item);
    if (!at) return box('', 'Next', el('div', 'plan-now', 'The path has no answer for this item. Start on a new base.'), el('div', 'button-row', newBase));
    if (!at.move) return box('stop', 'Next: give this one up', el('div', 'plan-now', 'Starting over on a new base is cheaper than fixing this one.'), el('div', 'button-row', newBase));
    const { move } = at;
    return box(
      '',
      'Next',
      el(
        'div',
        'plan-move',
        icon(move.id),
        el(
          'div',
          'step-body',
          el('span', 'step-name', move.id),
          ...moveLines(move),
          player.needsSocket(item, move) && !move.spent.includes("Artificer's Orb") && el('span', 'step-change', 'Add a socket first'),
          ...player.marked(item, move).map((a) => el('span', 'step-change', `On ${affixText(a)}`)),
          !!move.marks && el('span', 'step-change', 'Then reforge it at the bench'),
        ),
        button('chip-button primary', this.act(() => this.move(move)), 'Do it here'),
      ),
      el('div', 'plan-small', `${priceText(at.cost)} from here on average. ${percent(at.chance)} that this one makes it.`),
    );
  }

  private runs(): HTMLElement {
    const over = this.finished() || !this.player.at(this.item)?.move;
    const run = button('chip-button', this.act(() => this.runOut()), 'Run this one to the end');
    run.disabled = over;
    run.title = 'Makes every move the path has for it, until it’s finished or given up';
    const all = button('chip-button', this.act(() => this.runUntilFinished()), 'Run until one is finished');
    all.title = 'One base after another';
    return el('div', 'button-row runs', run, all);
  }

  private toCraft(): HTMLElement {
    const b = button('chip-button', () => this.host.openInCraft(this.item), 'Open it in Craft');
    b.title = 'Go on with it by hand';
    return b;
  }

  // ---------------------------------------------------------------- the Well of Souls

  /** What to look for among the three offers in the game, or a draw of them here. */
  private reveal(): Child[] {
    const name = (i: number) => modText(this.wantedMod(i));
    const seen = new Set<string>();
    const rows = this.player.offers(this.item).flatMap(({ hit, blocks, cost }) => {
      const text = hit >= 0 ? `${name(hit)} or better` : blocks.length ? `A lower tier of ${statName(name(blocks[0]!))}` : 'Anything else';
      if (seen.has(text)) return [];
      seen.add(text);
      return [el('li', hit >= 0 ? 'good' : '', el('span', 'offer-text', text), el('span', 'plan-often', `${priceText(cost)} to go`))];
    });
    return [
      el('div', 'plan-small', 'Take the first of these that’s on offer:'),
      el('ol', 'offers', ...rows),
      el(
        'div',
        'button-row',
        button('chip-button primary', this.act(() => (this.choices = wellChoices({ pool: this.model.poolOf(this.item), item: this.item, omens: new Set() }, Math.random))), 'Reveal it here'),
      ),
    ];
  }

  private wantedMod(i: number) {
    return this.model.targets[i]!.mods[0]!;
  }

  private wellChoices(choices: Affix[]): Child[] {
    const best = choices.length ? this.player.choose(this.item, choices) : undefined;
    return choices.map((c) =>
      button(
        'well-choice',
        this.act(() => {
          this.choices = undefined;
          this.session.play([{ label: 'Well of Souls', item: takeWellChoice(this.item, c), spent: [] }]);
        }),
        el('span', 'well-veil', hiddenGlyphs(c.side, '')),
        el('span', 'well-line', affixText(c)),
        c === best && el('span', 'tt-tag plan-best-choice', 'Best for the path'),
      ),
    );
  }
}

/** "+(80-99) to maximum Life" -> "maximum Life". */
export const statName = (text: string) =>
  text
    .replace(/\([^)]*\)|\d+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[+%\s-]+(to )?/, '')
    .replace(/ %/g, '%')
    .trim();

/** What a move uses besides the currency itself: its omens, and the orb for a rune's socket. */
export function moveLines(move: PlannedMove): HTMLElement[] {
  const omens = move.omens.map((id) => omen(id).id);
  const others = move.marks ? [] : move.spent.filter((name) => name !== move.id && !omens.includes(name));
  return [...others, ...omens].map((name) => el('span', 'step-omen', icon(name), name));
}
