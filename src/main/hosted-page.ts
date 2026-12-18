import { BrowserWindow, WebContentsView, type BrowserWindowConstructorOptions, type LoadFileOptions, type WebContents } from 'electron';
import type { PageId } from '../core/dashboard';

export type { PageId };

/**
 * What an app's code does with its window, whether that is a page inside the
 * main window (HostedPage) or a window of its own (BrowserWindow, when no
 * host is set). BrowserWindow already fits this shape.
 */
export interface AppWindow {
  readonly webContents: WebContents;
  isDestroyed(): boolean;
  isVisible(): boolean;
  isFocused(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  minimize(): void;
  on(event: 'closed', listener: () => void): unknown;
  loadFile(filePath: string, options?: LoadFileOptions): Promise<void>;
}

/** The main window, as the pages inside it see it. */
export interface PageHost {
  /** Makes the app's page (the first time it opens) and brings it up in the main window. */
  page(id: PageId, options: BrowserWindowConstructorOptions): HostedPage;
}

/** What a page asks of the main window it lives in. */
export interface PageShell {
  window(): BrowserWindow | null;
  isShowing(id: PageId): boolean;
  show(id: PageId): void;
}

/**
 * One app's page inside the main window: a WebContentsView laid over the
 * window's content area. Pages keep their state while another one shows,
 * and close with the window.
 */
export class HostedPage implements AppWindow {
  readonly view: WebContentsView;
  private readonly closedListeners: (() => void)[] = [];
  private closed = false;

  constructor(
    readonly id: PageId,
    readonly title: string,
    private readonly shell: PageShell,
    options: BrowserWindowConstructorOptions,
  ) {
    this.view = new WebContentsView({ webPreferences: options.webPreferences ?? {} });
    this.view.setBackgroundColor(options.backgroundColor ?? '#0d0d10');
    this.view.webContents.once('destroyed', () => this.markClosed());
  }

  get webContents(): WebContents {
    return this.view.webContents;
  }

  /** The main window this page is in (dialogs open over it). */
  get window(): BrowserWindow | null {
    return this.shell.window();
  }

  isDestroyed(): boolean {
    return this.closed || this.view.webContents.isDestroyed();
  }

  /** On screen: the page showing in a visible, not minimised main window. */
  isVisible(): boolean {
    const win = this.window;
    return !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && this.shell.isShowing(this.id);
  }

  isFocused(): boolean {
    return this.isVisible() && !!this.window?.isFocused();
  }

  isMinimized(): boolean {
    return !!this.window?.isMinimized();
  }

  restore(): void {
    this.window?.restore();
  }

  show(): void {
    this.shell.show(this.id);
  }

  focus(): void {
    this.shell.show(this.id);
    this.window?.focus();
    if (!this.isDestroyed()) this.view.webContents.focus();
  }

  minimize(): void {
    this.window?.minimize();
  }

  on(event: 'closed', listener: () => void): this {
    if (event === 'closed') this.closedListeners.push(listener);
    return this;
  }

  loadFile(filePath: string, options?: LoadFileOptions): Promise<void> {
    return this.view.webContents.loadFile(filePath, options);
  }

  /** Closes the page (the main window closed). */
  destroy(): void {
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.markClosed();
  }

  private markClosed(): void {
    if (this.closed) return;
    this.closed = true;
    for (const listener of this.closedListeners.splice(0)) listener();
  }
}

/** A page in the main window when there is one to host it, else a window of its own. */
export function openAppWindow(host: PageHost | undefined, id: PageId, options: BrowserWindowConstructorOptions): AppWindow {
  return host ? host.page(id, options) : new BrowserWindow(options);
}

/** The real window an app's page or window is in, for dialogs. */
export function windowOf(win: AppWindow | null | undefined): BrowserWindow | undefined {
  if (!win || win.isDestroyed()) return undefined;
  if (win instanceof BrowserWindow) return win;
  return (win as HostedPage).window ?? undefined;
}
