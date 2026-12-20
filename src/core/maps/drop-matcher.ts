/**
 * Finds valuable drops in what Windows OCR reads off the game screen while
 * you are in a map: the item labels on the ground. Fed one screen read at a
 * time (a "frame"), it says when a watched item's label first shows, and
 * how many of them.
 *
 * Ported from Cam's PoE2 Recorder (Sep 2026, Loot.cs, scan version 7),
 * which read the same labels from map recordings at one frame a second.
 * What it learned from real runs, kept here:
 * - Ground labels are upper case and have no colon. Chat ("Name: message"),
 *   overlays and most UI are mixed case or carry a colon, so they are skipped.
 * - An item named inside a sentence (the quest tracker, an omen's
 *   description) is not a drop, and for a few seconds either side neither is
 *   a label of that name (it was likely the same sentence read in part).
 * - Hovering an item shows its tooltip: its heading repeats the name, so in
 *   such a frame each item counts once. Items in the inventory or a stash show
 *   tooltips too, so a tooltip alone counts only when no such panel is open.
 * - Picking an item up means hovering its label, and the cursor hides part of
 *   it: a piece of a label ("OMEN OF") with that item's tooltip is the drop.
 * - A short watched name inside a longer item name ("Simulacrum" in
 *   "Simulacrum Splinter") is that other item.
 * - The Ritual Favours shop lists Divine Orbs and omens: nothing counts while
 *   it is open.
 * - A label that vanishes for a moment (walked past, a monster over it, an
 *   OCR miss) is the same drop when it comes back within SAME_DROP_MS.
 *
 * Pure: no Electron, no files. src/main/map-tracker.ts feeds it.
 */

/** A drop: the frame its label first showed in, and how many of that item appeared. */
export interface Drop {
  name: string;
  count: number;
  /** Time of the frame (ms), as given to add(). */
  time: number;
}

/** Words that only appear on item tooltips (hovering an item), never on ground labels. */
const TOOLTIP_WORDS = ['STACK SIZE', 'RIGHT CLICK', 'ITEM LEVEL', 'REQUIRES', 'PLACE INTO'];
/** Panel titles (a line of their own) whose items show tooltips too: no lone tooltip near one is a drop. */
const PANEL_WORDS = ['INVENTORY', 'COSMETICS', 'STASH', 'ACCEPT'];
/** How long a label may vanish (out of view, under a monster, an OCR miss) and still be the same drop. */
export const SAME_DROP_MS = 12_000;
/** How long either side a sentence naming an item vetoes a label of that name. */
export const SHADOW_MS = 3_000;
/** Everyday English found in tooltip and quest sentences but never in item names on labels. */
const PROSE = new Set([
  'WILL', 'YOUR', 'YOU', 'THIS', 'THAT', 'IS', 'ARE', 'TO', 'THE', 'WHEN', 'WHILE', 'ONLY', 'IN', 'AND',
  'CAN', 'BE', 'USED', 'ITEM', 'WITH', 'FOR', 'IT', 'AN', 'NEXT', 'CLICK', 'RIGHT', 'REMOVE', 'ADD', 'ADDS',
]);
/** "• 1/10": a stack size read on a line of its own. */
const STACK_FRACTION = /^\W*\d+\s*\/\s*\d+\W*$/;

interface Watched {
  name: string;
  norm: string;
  tokens: number;
  /** OCR slips forgiven, in letters (0 = exact only). */
  allowance: number;
  /** Other item names that contain this one ("SIMULACRUM SPLINTER" for "SIMULACRUM"). */
  longer: string[];
}

interface Frame {
  time: number;
  counts: Map<string, number>;
  /** Watched names read inside a sentence in this frame. */
  shadows: Set<string>;
  /** Watched names whose tooltip is up with no label read: a drop unless a panel is open near this frame. */
  hovered: Set<string>;
  /** The inventory, a stash or a trade was open. */
  panel: boolean;
}

/** Upper-case letters and digits only, single spaced; apostrophes dropped (OCR reads them inconsistently). */
export function normName(text: string): string {
  return text
    .toUpperCase()
    .replace(/['\u2019`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export class DropMatcher {
  private readonly watched: Watched[];
  /** Every other item name (normalised), to tell merged labels apart. */
  private readonly known: Set<string>;
  private readonly knownMaxTokens: number;
  /** Frames read but not yet judged: they wait SHADOW_MS for later frames. */
  private pending: Frame[] = [];
  /** Judged frames still near enough to shadow a pending one. */
  private recent: Frame[] = [];
  private readonly seen = new Map<string, { active: number; last: number }>();

  /**
   * @param items names to watch for, as the game writes them
   * @param vocabulary every other item name there is (the Currency Exchange's), so a
   *   watched name inside a longer one is not taken for it
   */
  constructor(items: readonly string[], vocabulary: readonly string[] = []) {
    const norms = new Map<string, string>();
    for (const name of items) {
      const norm = normName(name);
      if (norm.length >= 4 && !norms.has(norm)) norms.set(norm, name);
    }
    const others = [...new Set(vocabulary.map(normName))].filter((v) => v && !norms.has(v));
    this.known = new Set(others);
    this.knownMaxTokens = others.reduce((max, o) => Math.max(max, o.split(' ').length), 0);
    this.watched = [...norms]
      .map(([norm, name]) => {
        const tokens = norm.split(' ').length;
        // OCR slips are forgiven only on longer names of several words: a one-word
        // name read with a typo is more likely a cut-off longer label. Names with a
        // number never are: "Level 19" is one letter from "Level 20".
        const allowance = tokens >= 2 && norm.length >= 8 && !/\d/.test(norm) ? Math.floor(norm.length / 8) : 0;
        const longer = others.filter((o) => ` ${o} `.includes(` ${norm} `));
        return { name, norm, tokens, allowance, longer };
      })
      .sort((a, b) => b.norm.length - a.norm.length);
  }

  get watching(): number {
    return this.watched.length;
  }

  /**
   * One screen read: its time (ms) and the text lines OCR found. Returns the
   * drops judged so far: a frame is judged once SHADOW_MS of later frames
   * are in, so drops come back a few seconds after they show.
   */
  add(time: number, lines: readonly string[]): Drop[] {
    this.pending.push(this.read(time, lines));
    return this.judge(time - SHADOW_MS);
  }

  /** Judges every frame still waiting (the run ended). */
  flush(): Drop[] {
    return this.judge(Infinity);
  }

  private judge(upTo: number): Drop[] {
    const drops: Drop[] = [];
    while (this.pending.length && this.pending[0]!.time <= upTo) {
      const frame = this.pending.shift()!;
      const near = (g: Frame) => Math.abs(g.time - frame.time) <= SHADOW_MS;
      if (frame.hovered.size && ![...this.recent, frame, ...this.pending].some((g) => near(g) && g.panel)) {
        for (const name of frame.hovered) if (!frame.counts.has(name)) frame.counts.set(name, 1);
      }
      for (const [name, k] of frame.counts) {
        const shadowed = [...this.recent, frame, ...this.pending].some((g) => near(g) && g.shadows.has(name));
        if (shadowed) continue;
        const state = this.seen.get(name) ?? { active: 0, last: -Infinity };
        const active = frame.time - state.last > SAME_DROP_MS ? 0 : state.active;
        if (k > active) drops.push({ name, count: k - active, time: frame.time });
        this.seen.set(name, { active: Math.max(active, k), last: frame.time });
      }
      this.recent.push(frame);
      this.recent = this.recent.filter((g) => frame.time - g.time <= SHADOW_MS);
    }
    return drops;
  }

  /** Pass 1, one frame: label lines to count, and watched names read inside a sentence. */
  private read(time: number, lines: readonly string[]): Frame {
    const frame: Frame = { time, counts: new Map(), shadows: new Set(), hovered: new Set(), panel: false };
    const joined = normName(lines.join(' '));
    // The Ritual Favours shop lists Divines, omens etc. for Tribute: everything
    // named while it's open is shop stock, not loot.
    if (joined.includes('TRIBUTE') && (joined.includes('FAVOURS') || joined.includes('DEFER'))) return frame;
    // Hovering a ground item shows its tooltip, which repeats the name, so in
    // such frames each item counts once (skipping them would miss the pickup moment).
    const tooltip = TOOLTIP_WORDS.some((w) => joined.includes(w));
    // Its title on a line of its own: omen tooltips say "in your inventory" too.
    frame.panel = lines.some((l) => PANEL_WORDS.includes(normName(l)));

    /** Watched items whose tooltip heading is up, and lines no name was found in. */
    const headings: Watched[] = [];
    const unmatched: string[][] = [];
    lines.forEach((raw, li) => {
      // Chat and overlays ("Name: message", mixed case) are neither labels nor game
      // UI, so they're ignored outright: trade chat names items constantly.
      if (raw.includes(':') || raw.length > 80 || !mostlyCaps(raw)) return;
      const tokens = normName(raw).split(' ').filter(Boolean);
      const used = tokens.map(() => false);
      const found: Watched[] = [];
      for (const item of this.watched) {
        for (let at = matchAt(tokens, used, item); at >= 0; at = matchAt(tokens, used, item)) {
          for (let i = at; i < at + item.tokens; i++) used[i] = true;
          if (!partOfLongerName(tokens, at, item)) found.push(item);
        }
      }
      if (!found.length) {
        if (!isTooltipBody(raw)) unmatched.push(tokens.filter((t) => !isFiller(t)));
        return;
      }
      // A label line is item names plus at most a stack count, gold or an OCR speck.
      // Anything else is a sentence: "ATTACH THE HEAD OF THE KING" (quest),
      // "ORB OF ANNULMENT WILL REMOVE ONLY PREFIX MODIFIERS" (an omen's description).
      this.markKnownNames(tokens, used);
      const leftover = tokens.filter((t, i) => !used[i] && !isFiller(t));
      const sentence = raw.trimEnd().endsWith('.') || leftover.length > 3 || leftover.some((t) => PROSE.has(t));
      // A tooltip's heading is the item name followed by "Stack Size: n/m" or, for
      // things that don't stack, flavour text. Tooltips show for items in shops,
      // stash and inventory too, so a heading is only a drop as below.
      // OCR often splits "Stack Size: 1/10" ("STACK" / "1110" / "• 1/10"), so look two lines on.
      if (isTooltipBody(lines[li + 1]) || isTooltipBody(lines[li + 2])) {
        if (!sentence) headings.push(...found);
        return;
      }
      for (const { name } of found) {
        if (sentence) frame.shadows.add(name);
        else frame.counts.set(name, (frame.counts.get(name) ?? 0) + 1);
      }
    });
    // Picking an item up means hovering its label, and the cursor hides part or all
    // of it while its tooltip is up: "OMEN OF" and, elsewhere, "OMEN OF LIGHT / Stack
    // Size: 1/10" (Greenhouse, Dec 19 2026: picked up within 2 s, the label never read
    // whole). A tooltip in the inventory or a stash has no such label beside it, so
    // that pair is the drop. A tooltip alone is one too, unless a panel is open near
    // that frame (judge() looks at the frames either side).
    for (const item of headings) {
      if (frame.counts.has(item.name)) continue;
      if (unmatched.some((t) => isPartOf(t, item.norm))) frame.counts.set(item.name, 1);
      else frame.hovered.add(item.name);
    }
    if (tooltip) for (const name of frame.counts.keys()) frame.counts.set(name, 1);
    return frame;
  }

  /** Marks words that make up any other item name (labels read as one line). */
  private markKnownNames(tokens: string[], used: boolean[]): void {
    for (let i = 0; i < tokens.length; i++) {
      for (let len = Math.min(this.knownMaxTokens, tokens.length - i); len >= 1; len--) {
        let free = true;
        for (let j = i; j < i + len; j++) free &&= !used[j];
        if (!free || !this.known.has(tokens.slice(i, i + len).join(' '))) continue;
        for (let j = i; j < i + len; j++) used[j] = true;
        break;
      }
    }
  }
}

/** Judges a whole run's frames at once (tests, and anything read after the fact). */
export function findDrops(
  frames: readonly { time: number; lines: readonly string[] }[],
  items: readonly string[],
  vocabulary?: readonly string[],
): Drop[] {
  const matcher = new DropMatcher(items, vocabulary);
  const drops = frames.flatMap((f) => matcher.add(f.time, f.lines));
  return [...drops, ...matcher.flush()];
}

function isTooltipBody(line: string | undefined): boolean {
  if (line === undefined) return false;
  const norm = normName(line);
  // "STACK SIZE" comes out as "STACK", "STACCSIZE", "STAC'< S'ZE:"...
  if (norm.startsWith('STAC') || STACK_FRACTION.test(line.trim())) return true;
  const tokens = norm.split(' ').filter(Boolean);
  return tokens.length >= 5 && tokens.filter((t) => PROSE.has(t)).length >= 2; // "TO BEAR THE HEAD OF A KING IS..."
}

/**
 * True when a label line is a piece of an item's name: two or more of its words
 * in a row ("OMEN OF" of "OMEN OF LIGHT"), the rest hidden by the cursor.
 */
function isPartOf(tokens: readonly string[], norm: string): boolean {
  return tokens.length >= 2 && ` ${norm} `.includes(` ${tokens.join(' ')} `);
}

/** Stack counts ("53X"), numbers, gold piles and single-letter OCR specks. */
function isFiller(token: string): boolean {
  return token.length === 1 || token === 'GOLD' || /^\d+X?$/.test(token);
}

function mostlyCaps(text: string): boolean {
  let letters = 0;
  let upper = 0;
  for (const c of text) {
    if (c.toLowerCase() === c.toUpperCase()) continue; // not a letter
    letters++;
    if (c === c.toUpperCase()) upper++;
  }
  return letters >= 3 && upper >= letters * 0.8;
}

function matchAt(tokens: string[], used: boolean[], item: Watched): number {
  for (let i = 0; i + item.tokens <= tokens.length; i++) {
    let free = true;
    for (let j = i; j < i + item.tokens; j++) free &&= !used[j];
    if (!free) continue;
    const window = tokens.slice(i, i + item.tokens).join(' ');
    if (window === item.norm || (item.allowance > 0 && levenshtein(window, item.norm) <= item.allowance)) return i;
  }
  return -1;
}

/** True when the words around a match spell a longer item name that isn't watched. */
function partOfLongerName(tokens: string[], at: number, item: Watched): boolean {
  for (const longer of item.longer) {
    const extra = longer.split(' ').length - item.tokens;
    const allowance = longer.length >= 8 ? Math.floor(longer.length / 8) : 0;
    for (let before = 0; before <= extra; before++) {
      const s = at - before;
      const e = at + item.tokens + (extra - before);
      if (s < 0 || e > tokens.length) continue;
      const window = tokens.slice(s, e).join(' ');
      if (window === longer || levenshtein(window, longer) <= allowance) return true;
    }
  }
  return false;
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(cur[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]!;
}
