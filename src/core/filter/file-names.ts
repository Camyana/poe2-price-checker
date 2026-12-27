/**
 * Loot filter file names. The game lists a filter by its file name (without
 * ".filter") under Options > Game > Item Filter, so renaming the file is how
 * a player renames the filter.
 */

/** Characters Windows can't put in a file name. */
const BAD_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;
/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const MAX_LENGTH = 120;

/** The name to show for a filter file: "My filter.filter" is "My filter". */
export function filterDisplayName(fileName: string): string {
  return fileName.replace(/\.filter$/i, '');
}

/** A name from someone else's PC, made into one this PC can use: what can't be in a file name goes. */
export function cleanFilterName(name: string): string {
  const base = filterDisplayName(name)
    .replace(new RegExp(BAD_CHARS.source, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_LENGTH - 10)
    .replace(/^ +|[. ]+$/g, '');
  return !base || RESERVED.test(base) ? 'Shared filter' : base;
}

/**
 * The file name for a name a player typed: trimmed, with ".filter" added
 * (typing it is fine too), or why it can't be a file name.
 */
export function filterFileName(typed: string): { name: string } | { error: string } {
  const base = filterDisplayName(typed.trim()).trim();
  if (!base) return { error: 'Type a name.' };
  if (BAD_CHARS.test(base)) return { error: 'A name can\'t have < > : " / \\ | ? or *.' };
  if (/[. ]$/.test(base)) return { error: 'A name can\'t end in a dot.' };
  if (RESERVED.test(base)) return { error: 'Windows keeps that name for itself. Pick another.' };
  if (base.length > MAX_LENGTH) return { error: `Keep it under ${MAX_LENGTH} characters.` };
  return { name: `${base}.filter` };
}
