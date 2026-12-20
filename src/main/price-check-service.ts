import { ItemParseError, parseItem } from '../core/item/parser';
import type { ParsedItem } from '../core/item/types';
import type { PriceChecker } from '../core/pricing/price-checker';
import type { ExchangeDraft, HistoryRange, PriceHistory, QueryDraft } from '../core/pricing/types';
import { weighKey } from '../core/pricing/stat-weights';
import { itemSignature, lastPriceKey, type LastPrices } from '../core/pricing/last-prices';
import { isWaystone, waystoneTier } from '../core/pricing/waystone';
import type { ItemSummary, StaleResult } from '../shared/ipc';
import type { ModifierKey } from '../core/copy-keys';
import { userActivity } from '../core/trade/activity';
import { describeCheckError } from '../core/trade/check-error';
import { captureItemText } from './item-capture';
import { logItemText, logResult } from './check-log';
import { log } from './logger';
import type { OverlayWindow } from './overlay-window';

/**
 * The hotkey flow: copy item -> parse -> show overlay -> price -> update
 * overlay. Each step is a separate module so any of them can be replaced.
 */
export class PriceCheckService {
  /** Increments per check so a slow, stale response can't overwrite a newer one. */
  private generation = 0;
  /** Increments per weighing, so pressing Weigh again stops the one before. */
  private weighing = 0;
  /** The last check or search, for the error card's Try again. */
  private last?: { text: string } | { draft: QueryDraft };
  /** The league of the last answer, for finding a unique's last price before this one answers. */
  private league?: string;

  /**
   * `advancedCopy`: whether the hotkey may copy with Ctrl+Alt+C. It's off
   * while the game pins tooltips on Alt (see core/game-keys.ts).
   * `lastPrices`: each unique's last check, shown greyed out while it is checked again.
   */
  constructor(
    private readonly overlay: OverlayWindow,
    private checker: PriceChecker,
    private readonly advancedCopy: () => boolean = () => true,
    private readonly lastPrices?: LastPrices,
  ) {
    // Closing the overlay abandons the check in flight: its result is dropped.
    overlay.onHidden(() => this.generation++);
  }

  setChecker(checker: PriceChecker): void {
    this.checker = checker;
  }

  /** The checker the overlay uses, for windows that run their own price checks (the sale tracker). */
  currentChecker(): PriceChecker {
    return this.checker;
  }

  /** The current league, trade API and market, for windows that price things. */
  context(): ReturnType<PriceChecker['context']> {
    return this.checker.context();
  }

  /** `held`: modifiers the user is holding for the hotkey (see captureItemText). */
  async checkItemUnderCursor(held?: ReadonlySet<ModifierKey>): Promise<void> {
    const startedAt = Date.now();
    // The advanced copy (Ctrl+Alt+C) adds each mod's roll range, which says
    // which of a unique's mods vary between copies. It parses the same. But
    // its Alt pins the hovered tooltip in the game while "Pin popups" is on
    // Alt (the game's default), so then the plain copy (Ctrl+C) is used and
    // uniques start with every numbered mod on.
    const text = await captureItemText({ advanced: this.advancedCopy(), held });
    if (!text) {
      log.info('No item text on the clipboard');
      return;
    }
    await this.checkText(text, startedAt);
  }

  /** `startedAt`: when the hotkey was pressed, for the check log's timing. */
  async checkText(text: string, startedAt = Date.now()): Promise<void> {
    const gen = ++this.generation;
    this.last = { text };
    logItemText(text);
    let item: ParsedItem;
    try {
      item = parseItem(text);
    } catch (err) {
      if (err instanceof ItemParseError) log.info(err.message);
      else log.error(err);
      return;
    }

    const summary = summarizeItem(item);
    // A unique checked before shows that check, greyed out, until this one answers.
    const unique = this.lastPrices ? lastPriceKey(item) : undefined;
    const stale = unique ? this.lastPrice(unique, item) : undefined;
    this.overlay.show();
    await this.overlay.send({ status: 'loading', item: summary, stale });

    // Background trade work (the sale tracker, art lookups) waits while this runs.
    const done = userActivity.begin();
    try {
      // Nothing listed as good as the item: the closest listings, so there is still a price.
      const result = await this.checker.check(item, { findClosest: true });
      this.league = result.league;
      // Kept even when the overlay was closed meanwhile: it is still the latest price.
      if (unique && result.draft.kind === 'search') this.lastPrices?.remember(unique, itemSignature(item), result);
      if (gen === this.generation) {
        await this.overlay.send({ status: 'result', item: summary, result });
        logResult(Date.now() - startedAt);
        done();
        this.findUniqueArt(result.draft);
      }
    } catch (err) {
      log.error('Price check failed', err);
      if (gen === this.generation) {
        await this.overlay.send({ status: 'error', item: summary, message: errorMessage(err), error: describeCheckError(err), stale });
      }
    } finally {
      done();
    }
  }

  /**
   * The unique's last check in the league being checked, if it was a trade
   * search. The league is the one in the settings, else the one the last
   * check answered in; before any has, the one the player last checked in.
   */
  private lastPrice(key: string, item: ParsedItem): StaleResult | undefined {
    const last = this.lastPrices?.find(key, this.checker.configuredLeague() || this.league);
    if (!last || last.result.draft.kind !== 'search') return undefined;
    return { result: last.result, at: last.at, of: last.signature === itemSignature(item) ? 'item' : 'copy' };
  }

  /**
   * Called when the overlay closes: drops any check still in flight (its
   * result is ignored when it lands) and blanks the overlay, so the next
   * open starts fresh instead of showing a stuck "Checking prices...".
   */
  cancel(): void {
    this.generation++;
    this.overlay.reset();
  }

  /**
   * An unidentified unique's picker shows each unique on its base by its
   * art: art not seen yet is looked up in the background and sent to the
   * overlay as it comes.
   */
  private findUniqueArt(draft: QueryDraft): void {
    this.checker
      .findUniqueArt(draft, (name, icon) => void this.overlay.sendUniqueArt({ [name]: icon }))
      .catch((err) => log.warn('Could not look up unique art', err));
  }

  /** Price history for the overlay's chart; null when it can't be had. */
  async history(draft: ExchangeDraft, range: HistoryRange, currency: string): Promise<PriceHistory | null> {
    try {
      return await this.checker.history(draft, range, currency);
    } catch (err) {
      log.error('Price history failed', err);
      return null;
    }
  }

  /**
   * Weighs a unique's rolls for the overlay (see core/pricing/stat-weights.ts),
   * sending progress after every search. A new check, a search from the
   * overlay or closing it stops the weighing; its searches already sent
   * still answer, and are remembered for a minute.
   */
  async weigh(draft: QueryDraft): Promise<void> {
    if (draft.kind !== 'search') return;
    const gen = this.generation;
    const run = ++this.weighing;
    const stopped = () => gen !== this.generation || run !== this.weighing;
    const done = userActivity.begin();
    try {
      await this.checker.weigh(draft, (report) => {
        if (!stopped()) void this.overlay.sendWeights(report);
      }, stopped);
    } catch (err) {
      log.error('Weighing stats failed', err);
      if (!stopped()) {
        void this.overlay.sendWeights({ key: weighKey(draft), baseState: 'failed', stats: [], same: [], done: true, error: describeCheckError(err).summary });
      }
    } finally {
      done();
    }
  }

  /**
   * The error card's Try again: runs the last check or search again. A
   * failed request isn't remembered (see TradeApi.remembered), so it is
   * asked again; a search that worked is reused for a minute.
   */
  async retry(): Promise<void> {
    const last = this.last;
    if (!last) return;
    if ('draft' in last) await this.rerun(last.draft);
    else await this.checkText(last.text);
  }

  async rerun(draft: QueryDraft): Promise<void> {
    const startedAt = Date.now();
    const gen = ++this.generation;
    this.last = { draft };
    const item = this.overlay.state?.item;
    await this.overlay.send({ status: 'loading', item });
    const done = userActivity.begin();
    try {
      const result = await this.checker.rerun(draft);
      this.league = result.league;
      if (gen === this.generation) {
        await this.overlay.send({ status: 'result', item, result });
        logResult(Date.now() - startedAt);
        done();
        this.findUniqueArt(result.draft);
      }
    } catch (err) {
      log.error('Re-search failed', err);
      if (gen === this.generation) {
        await this.overlay.send({ status: 'error', item, message: errorMessage(err), error: describeCheckError(err), afterSearch: true });
      }
    } finally {
      done();
    }
  }
}

function summarizeItem(item: ParsedItem): ItemSummary {
  return {
    name: item.name,
    baseType: item.baseType,
    rarity: item.rarity,
    exceptional: item.exceptional,
    itemLevel: item.itemLevel,
    quality: item.quality,
    waystoneTier: isWaystone(item) ? waystoneTier(item) : item.waystoneTier,
    corrupted: item.corrupted,
    stack: item.stackSize?.current,
  };
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
