/** The parts of a BrowserWindow the gate uses (a fake in unit tests). */
export interface GatedWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  hide(): void;
  showInactive(): void;
}

/**
 * Brief foreground changes (clicking the tray icon passes through the
 * taskbar on its way to the app's menu) shouldn't blink the overlays.
 */
export const HIDE_DELAY_MS = 150;

/**
 * Keeps the always-on-top overlays (price check, mod tiers, reveal badges,
 * campaign guide) on screen only while the game or this app is in front.
 *
 * When another app takes focus, every overlay that's up is hidden and
 * remembered; when the game or the app comes back, they reappear without
 * taking focus. An overlay asked to show while another app is in front
 * waits for the game too. Each overlay shows and hides through here, so it
 * knows the difference between "closed" and "waiting for the game".
 */
export class OverlayGate {
  private active = true;
  private enabled = true;
  /** The last thing the foreground watcher said, for when the gate is re-enabled. */
  private allowed = true;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly tracked = new Set<GatedWindow>();
  /** Overlays that are open but hidden until the game is back in front. */
  private readonly waiting = new Set<GatedWindow>();
  private readonly listeners: ((active: boolean) => void)[] = [];

  /** True while overlays may be on screen. */
  get isActive(): boolean {
    return this.active;
  }

  /** Called after overlays were hidden or brought back. */
  onChange(listener: (active: boolean) => void): void {
    this.listeners.push(listener);
  }

  /** Off: overlays stay on top whatever has focus (the old behaviour). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.clearTimer();
    this.apply(enabled ? this.allowed : true);
  }

  /**
   * Feeds the foreground state: true when the game or this app is in
   * front. Overlays come back at once and leave after HIDE_DELAY_MS.
   */
  update(allowed: boolean): void {
    this.allowed = allowed;
    if (!this.enabled) return;
    if (allowed) {
      this.clearTimer();
      this.apply(true);
    } else if (this.active && !this.hideTimer) {
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null;
        if (!this.allowed) this.apply(false);
      }, HIDE_DELAY_MS);
    }
  }

  /** Registers an overlay window so it's hidden when the game loses focus. */
  track(win: GatedWindow): void {
    this.tracked.add(win);
  }

  /** Shows an overlay without focus now, or as soon as the game is in front. */
  show(win: GatedWindow): void {
    this.track(win);
    if (this.active) {
      this.waiting.delete(win);
      win.showInactive();
    } else {
      this.waiting.add(win);
      if (win.isVisible()) win.hide();
    }
  }

  /**
   * Closes an overlay, including one waiting for the game. Returns whether
   * it was open (on screen or waiting).
   */
  hide(win: GatedWindow): boolean {
    const wasWaiting = this.waiting.delete(win);
    if (win.isDestroyed()) return wasWaiting;
    const onScreen = win.isVisible();
    if (onScreen) win.hide();
    return onScreen || wasWaiting;
  }

  /** Open: on screen, or hidden only because another app is in front. */
  isOpen(win: GatedWindow): boolean {
    return this.waiting.has(win) || (!win.isDestroyed() && win.isVisible());
  }

  private apply(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    if (active) {
      for (const win of this.waiting) if (!win.isDestroyed()) win.showInactive();
      this.waiting.clear();
    } else {
      for (const win of this.tracked) {
        if (win.isDestroyed()) {
          this.tracked.delete(win);
        } else if (win.isVisible()) {
          this.waiting.add(win);
          win.hide();
        }
      }
    }
    for (const listener of this.listeners) listener(active);
  }

  private clearTimer(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }
}

/** The app's one gate, shared by every overlay; index.ts feeds it the foreground. */
export const overlayGate = new OverlayGate();
