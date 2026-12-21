import { uIOhook, type UiohookMouseEvent, type UiohookWheelEvent } from 'uiohook-napi';
import { log } from './logger';

/** What a listener hears; points are physical pixels on the desktop. */
export interface MouseListener {
  wheel?(x: number, y: number): void;
  mouseDown?(x: number, y: number): void;
  mouseUp?(x: number, y: number): void;
}

/**
 * Mouse events from anywhere on the desktop, the game included, through
 * uiohook's low-level hook (Exiled Exchange 2 hears the wheel over the
 * stash the same way). Nothing is taken from the game: it only listens. The
 * hook runs only while something listens (the screen check's tags, while
 * they're up), not all the time.
 */
export class GlobalMouse {
  private readonly listeners = new Set<MouseListener>();
  private running = false;
  private wired = false;

  /** @param useHook false in e2e runs: no real hook, events come from `emit`. */
  constructor(private readonly useHook = true) {}

  /** Starts listening; call the returned function to stop. */
  listen(listener: MouseListener): () => void {
    this.listeners.add(listener);
    this.update();
    return () => {
      this.listeners.delete(listener);
      this.update();
    };
  }

  /** Hands an event to the listeners, as the hook does. e2e runs use it to scroll. */
  emit(type: keyof MouseListener, x: number, y: number): void {
    for (const l of [...this.listeners]) l[type]?.(x, y);
  }

  stop(): void {
    this.listeners.clear();
    this.update();
  }

  private update(): void {
    if (!this.useHook) return;
    const wanted = this.listeners.size > 0;
    if (wanted === this.running) return;
    try {
      if (wanted) {
        this.wire();
        uIOhook.start();
      } else {
        uIOhook.stop();
      }
      this.running = wanted;
    } catch (err) {
      log.warn(`Mouse hook could not ${wanted ? 'start' : 'stop'}`, err);
    }
  }

  private wire(): void {
    if (this.wired) return;
    this.wired = true;
    uIOhook.on('wheel', (e: UiohookWheelEvent) => this.emit('wheel', e.x, e.y));
    uIOhook.on('mousedown', (e: UiohookMouseEvent) => this.emit('mouseDown', e.x, e.y));
    uIOhook.on('mouseup', (e: UiohookMouseEvent) => this.emit('mouseUp', e.x, e.y));
  }
}
