import { globalShortcut } from 'electron';
import { log } from './logger';

/**
 * Registers named global hotkeys and lets you swap them at runtime (e.g.
 * after the config file changes). Returns the accelerators that failed,
 * usually because another app already owns them.
 */
export class HotkeyManager {
  private readonly registered = new Map<string, string>();

  set(name: string, accelerator: string, handler: () => void): boolean {
    this.clear(name);
    if (!accelerator) return true;
    try {
      const ok = globalShortcut.register(accelerator, handler);
      if (ok) this.registered.set(name, accelerator);
      else log.warn(`Hotkey ${accelerator} (${name}) is already taken by another app`);
      return ok;
    } catch (err) {
      log.error(`Invalid hotkey "${accelerator}" for ${name}`, err);
      return false;
    }
  }

  clear(name: string): void {
    const accelerator = this.registered.get(name);
    if (accelerator) globalShortcut.unregister(accelerator);
    this.registered.delete(name);
  }

  clearAll(): void {
    globalShortcut.unregisterAll();
    this.registered.clear();
  }
}
