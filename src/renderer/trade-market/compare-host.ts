/**
 * The Compare view on a page (the Trade market's and the Path of Building
 * page's #compare): asks main to compare, draws the answer with
 * renderCompare, redraws it as Path of Building's numbers arrive, keeps the
 * scroll of each column across redraws, and pins or unpins the item.
 */
import type { CompareInput, CompareResult, CompareView, PinInput, TradeMarketBridge, TradeMarketState } from '../../shared/trade-market-ipc';
import { renderCompare } from './compare-view';
import { el, hideTooltip } from './doll';
import { POB_DOWNLOAD, toast } from './ui';

export interface CompareHostOptions {
  api: TradeMarketBridge;
  /** The page's #compare section. */
  box: HTMLElement;
  state(): TradeMarketState | null;
  apply(state: TradeMarketState): void;
  /** No build yet: the page asks for one, then compares `input`. */
  needsBuild(input: CompareInput): void;
  /** Pins (the item in Compare). */
  pin(input: PinInput): Promise<void>;
  /** The view closed. */
  onClose?(): void;
}

export class CompareHost {
  /** The compare on show. */
  view?: CompareView;
  /** What it shows of Path of Building, to redraw only when that changes. */
  private drawn = '';
  /** The changes to the build it was compared with (BuildEditsView.rev). */
  private rev = 0;

  constructor(private readonly opts: CompareHostOptions) {
    const { api, box } = opts;
    // Clicking the dim area around the view closes it.
    box.addEventListener('click', (e) => {
      if (e.target === box) this.close();
    });
    api.onCompareUpdate((next) => {
      if (!this.view || next.key !== this.view.key) return;
      this.view = next;
      this.draw(true);
    });
  }

  get open(): boolean {
    return !!this.view || !this.opts.box.hidden;
  }

  async compare(input: CompareInput): Promise<void> {
    const { box, api } = this.opts;
    box.hidden = false;
    box.replaceChildren(el('div', 'cmp-loading', 'Reading the item...'));
    this.show(await api.compare(input), input);
  }

  show(res: CompareResult, input?: CompareInput, redraw = false): void {
    if (res.ok) {
      this.view = res.view;
      this.opts.box.hidden = false;
      document.getElementById('toast')?.classList.remove('show');
      this.draw(redraw);
      return;
    }
    this.close();
    if (res.needsBuild && input) {
      this.opts.needsBuild(input);
      return;
    }
    toast(res.message);
  }

  /** The page's state changed: Path of Building started, read the build or failed, and the view says so. */
  stateChanged(): void {
    const edits = this.opts.state()?.build.edits;
    const rev = edits?.rev ?? 0;
    if (rev !== this.rev && !edits?.working) {
      // The build was changed: the item is compared with it as it is now.
      this.rev = rev;
      if (this.view?.slot) void this.opts.api.compareSlot(this.view.slot).then((r) => this.view && this.show(r, undefined, true));
    }
    if (this.view && !this.opts.box.hidden && this.signature() !== this.drawn) this.draw(true);
  }

  close(): void {
    const had = this.open;
    this.view = undefined;
    this.opts.box.hidden = true;
    this.opts.box.replaceChildren();
    hideTooltip();
    if (had) this.opts.onClose?.();
  }

  private signature(): string {
    const b = this.opts.state()?.build;
    return b ? JSON.stringify([b.engine, b.skills?.map((s) => s.id), b.picked]) : '';
  }

  /** Draws the compare on show; a redraw (new numbers, another skill) keeps the scroll and skips the entrance animation. */
  draw(redraw = false): void {
    const { box, api } = this.opts;
    const build = this.opts.state()?.build;
    const view = this.view;
    if (!view || !build?.view) return;
    // Every part that scrolls (the columns, the skill list) stays where it was.
    const scrolls = new Map<string, number>();
    if (redraw) {
      const grid = box.querySelector('.cmp-grid');
      if (grid) scrolls.set('grid', grid.scrollTop);
      for (const part of box.querySelectorAll<HTMLElement>('[data-scroll]')) scrolls.set(part.dataset.scroll!, part.scrollTop);
    }
    box.classList.toggle('no-anim', redraw);
    this.drawn = this.signature();
    renderCompare(
      box,
      view,
      build.view,
      {
        onSlot: (slot) => void api.compareSlot(slot).then((r) => this.show(r, undefined, true)),
        onClose: () => this.close(),
        onPickSkills: (ids) => {
          // Lit straight away; the numbers follow.
          build.picked = ids;
          this.draw(true);
          void api.pickSkills(ids).then((r) => r && this.show(r, undefined, true));
        },
        onRetryPob: () => void api.retryPob().then((s) => this.opts.apply(s)),
        onGetPob: () => api.openExternal(POB_DOWNLOAD),
        onPin: (pinned) => {
          if (pinned && this.view?.pinId)
            void api.unpin(this.view.pinId).then((s) => {
              this.opts.apply(s);
              toast('Pin taken off.');
            });
          else void this.opts.pin({ source: 'compared' });
        },
      },
      build,
    );
    const grid = box.querySelector('.cmp-grid');
    if (grid && scrolls.get('grid')) grid.scrollTop = scrolls.get('grid')!;
    for (const part of box.querySelectorAll<HTMLElement>('[data-scroll]')) {
      const top = scrolls.get(part.dataset.scroll!);
      if (top) part.scrollTop = top;
    }
  }
}
