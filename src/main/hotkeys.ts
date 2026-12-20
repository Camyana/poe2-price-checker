import { globalShortcut } from 'electron';
import { log } from './logger';

/**
 * Registers named global hotkeys and lets you swap them at runtime (e.g.
 * after the config file changes). Returns the accelerators that failed,
 * usually because another app already owns them.
 */
export class HotkeyManager {
  private readonly registered = new Map<string, string>();
  /** Hotkeys whose last registration failed. */
  private readonly failed = new Set<string>();

  set(name: string, accelerator: string, handler: () => void): boolean {
    this.clear(name);
    if (!accelerator) return true;
    try {
      const ok = globalShortcut.register(accelerator, handler);
      if (ok) this.registered.set(name, accelerator);
      else {
        this.failed.add(name);
        log.warn(`Hotkey ${accelerator} (${name}) is already taken by another app`);
      }
      return ok;
    } catch (err) {
      this.failed.add(name);
      log.error(`Invalid hotkey "${accelerator}" for ${name}`, err);
      return false;
    }
  }

  clear(name: string): void {
    const accelerator = this.registered.get(name);
    if (accelerator) globalShortcut.unregister(accelerator);
    this.registered.delete(name);
    this.failed.delete(name);
  }

  clearAll(): void {
    globalShortcut.unregisterAll();
    this.registered.clear();
    this.failed.clear();
  }

  /** Whether this hotkey's key could not be registered (another app owns it, or it isn't a valid key). */
  isTaken(name: string): boolean {
    return this.failed.has(name);
  }
}
