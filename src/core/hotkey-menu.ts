/**
 * The tray menu's Hotkeys list: one line per feature with its key, or why it
 * has none. Pure so it can be unit tested; src/main/index.ts builds the menu.
 */
import type { AppConfig } from './config';

/** "CommandOrControl+Shift+G" as the player reads it: "Ctrl+Shift+G". */
export function keyLabel(accelerator: string): string {
  return accelerator.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl');
}

type Hotkeys = AppConfig['hotkeys'];

/** Which features' keys could not be registered (another app owns them). Missing = fine. */
export type HotkeyProblems = Partial<Record<'priceCheck' | 'filterDesigner' | 'moneyGuides' | 'currencyExchange' | 'dashboard' | 'tierCheck' | 'craftSim' | 'screenCheck' | 'guide', boolean>>;

const keys = (...accelerators: string[]) => accelerators.filter(Boolean).map(keyLabel);

function line(name: string, accelerators: string[], taken = false): string {
  if (!accelerators.length) return `${name}: off (set in the settings file)`;
  return `${name}: ${accelerators.join(' or ')}${taken ? ' (taken by another app)' : ''}`;
}

export function hotkeyMenuLines(hotkeys: Hotkeys, taken: HotkeyProblems = {}): string[] {
  const guideSteps = keys(hotkeys.guideNext, hotkeys.guidePrev);
  return [
    line('Price check', keys(hotkeys.priceCheck), taken.priceCheck),
    line('Mod tiers', keys(hotkeys.tierCheck), taken.tierCheck),
    line('Crafting simulator', keys(hotkeys.craftSim), taken.craftSim),
    line('Screen check', keys(hotkeys.screenCheck, hotkeys.revealCheck), taken.screenCheck),
    line('Loot filter designer', keys(hotkeys.filterDesigner), taken.filterDesigner),
    line('Money making guides', keys(hotkeys.moneyGuides), taken.moneyGuides),
    line('Currency exchange', keys(hotkeys.currencyExchange), taken.currencyExchange),
    line('Campaign guide', keys(hotkeys.guideToggle), taken.guide),
    ...(guideSteps.length ? [`Guide next / previous step: ${guideSteps.join(' / ')}`] : []),
    line('Dashboard', keys(hotkeys.dashboard), taken.dashboard),
    line('Close an overlay', keys(hotkeys.closeOverlay)),
  ];
}

/** "Loot filter designer (Ctrl+F)": a menu entry with its key, while the key works. */
export function withKey(name: string, accelerator: string, ok = true): string {
  return ok && accelerator ? `${name} (${keyLabel(accelerator)})` : name;
}
