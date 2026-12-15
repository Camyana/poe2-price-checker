/**
 * PoE2's key bindings, from poe2_production_Config.ini (Documents\My Games\
 * Path of Exile 2). A binding reads "pin_popups=18": a Windows virtual-key
 * code, then an optional modifier mask ("81 2"). 0 means unbound.
 */

/** VK_MENU, VK_LMENU, VK_RMENU. */
const ALT_KEYS = new Set([18, 164, 165]);

/**
 * Whether pressing Alt pins the hovered item's tooltip in the game ("Pin
 * popups", on Alt by default). The advanced item copy (Ctrl+Alt+C) presses
 * Alt, so while this is true it leaves the tooltip pinned. Without the file
 * or the binding, the game's default is assumed.
 */
export function altPinsPopups(ini: string | undefined): boolean {
  if (ini === undefined) return true;
  const keys = [...ini.matchAll(/^\s*pin_popups\s*=\s*(\d+)/gim)].map((m) => Number(m[1]));
  if (!keys.length) return true;
  return keys.some((key) => ALT_KEYS.has(key));
}
