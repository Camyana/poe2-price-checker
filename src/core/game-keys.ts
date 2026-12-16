/**
 * PoE2's settings, from poe2_production_Config.ini (Documents\My Games\
 * Path of Exile 2). A key binding reads "pin_popups=18": a Windows
 * virtual-key code, then an optional modifier mask ("81 2"). 0 means unbound.
 */

/** VK_MENU, VK_LMENU, VK_RMENU. */
const ALT_KEYS = new Set([18, 164, 165]);

/** VK_RETURN. */
const ENTER = 13;

/** Every binding of one action, from both movement modes ([ACTION_KEYS] and [WASD_ACTION_KEYS]). */
function bindings(ini: string, action: string): { key: number; mods: number }[] {
  return [...ini.matchAll(new RegExp(`^[ \\t]*${action}[ \\t]*=[ \\t]*(\\d+)(?:[ \\t]+(\\d+))?`, 'gim'))].map((m) => ({
    key: Number(m[1]),
    mods: Number(m[2] ?? 0),
  }));
}

/**
 * Whether pressing Alt pins the hovered item's tooltip in the game ("Pin
 * popups", on Alt by default). The advanced item copy (Ctrl+Alt+C) presses
 * Alt, so while this is true it leaves the tooltip pinned. Without the file
 * or the binding, the game's default is assumed.
 */
export function altPinsPopups(ini: string | undefined): boolean {
  if (ini === undefined) return true;
  const keys = bindings(ini, 'pin_popups');
  if (!keys.length) return true;
  return keys.some((b) => ALT_KEYS.has(b.key));
}

/**
 * Whether a plain Enter opens chat ("chat=13", the game's default). "Reload
 * in game" opens chat with Enter, so it types nothing while chat sits on
 * another key, where Enter might do something else. Without the file or the
 * binding, the default is assumed.
 */
export function enterOpensChat(ini: string | undefined): boolean {
  if (ini === undefined) return true;
  const keys = bindings(ini, 'chat');
  if (!keys.length) return true;
  return keys.some((b) => b.key === ENTER && b.mods === 0);
}

/**
 * The item filter picked under Options > Game > Item Filter ("item_filter=
 * My filter.filter" in [UI], Dec 16 2026). /reloaditemfilter reloads this one.
 * Undefined without the file or the setting, or when no filter is picked.
 */
export function selectedItemFilter(ini: string | undefined): string | undefined {
  const name = ini?.match(/^[ \t]*item_filter[ \t]*=(.*)$/im)?.[1]?.trim();
  return name || undefined;
}
