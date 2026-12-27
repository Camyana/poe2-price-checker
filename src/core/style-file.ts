/**
 * What the player's own style files share, whatever they style (overlay
 * themes, loot filter styles): one JSON object with a name, an author, a
 * description, the built-in it is based on, and colours. A file is written by
 * people and AI agents, so every mistake gets a message that names the key and
 * says what to write, and never costs more than the part it is in.
 */
import { editDistance, squash } from './text-distance';

/** The keys every style file starts with. */
export interface StyleHeader {
  name: string;
  author?: string;
  description?: string;
  /** Id of a built-in style: anything the file leaves out comes from it. */
  basedOn?: string;
}

const NAME_MAX = 60;
const TEXT_MAX = 200;

/**
 * The JSON object in a style file, or in what an AI answered: a code fence
 * and the talk around it are left out. The error is for the player to read.
 */
export function readStyleJson(text: string): { raw: Record<string, unknown> } | { error: string } {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (!body) return { error: 'The file is empty.' };
  const fence = /```[a-z]*\s*\n([\s\S]*?)```/i.exec(body);
  const json = fence ? fence[1]!.trim() : body.startsWith('{') ? body : body.slice(Math.max(0, body.indexOf('{')), body.lastIndexOf('}') + 1);
  if (!json.startsWith('{')) return { error: 'There is no { ... } JSON object in it.' };
  try {
    const raw: unknown = JSON.parse(json);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { raw: raw as Record<string, unknown> };
    return { error: 'It has to be one JSON object: { "name": ..., "colors": { ... } }.' };
  } catch (err) {
    return { error: `It isn't valid JSON${jsonErrorPlace(json, err)}. Check for a missing or extra comma, a missing quote, or a comment.` };
  }
}

/** " (line 4)", from V8's "... at position 57". */
function jsonErrorPlace(json: string, err: unknown): string {
  const at = /position (\d+)/.exec(err instanceof Error ? err.message : '');
  // V8 gives no position when the text just stops.
  const line = json.slice(0, at ? Number(at[1]) : json.length).split('\n').length;
  return ` (line ${line})`;
}

/** The shared keys, with the mistakes in them. A file without a name is called after its file. */
export function readStyleHeader(raw: Record<string, unknown>, file: string, builtIns: readonly string[], problems: string[]): StyleHeader {
  const words = (key: string, max: number): string | undefined => {
    const value = raw[key];
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value !== 'string') {
      problems.push(`"${key}" has to be text in quotes.`);
      return undefined;
    }
    return value.replace(/\s+/g, ' ').trim().slice(0, max) || undefined;
  };
  const name = words('name', NAME_MAX);
  if (!name && raw.name === undefined) problems.push('"name" is missing: the file name is used.');
  const header: StyleHeader = { name: name ?? (file.replace(/\.json$/i, '') || 'My style') };
  const author = words('author', NAME_MAX);
  const description = words('description', TEXT_MAX);
  const basedOn = words('basedOn', NAME_MAX);
  if (author) header.author = author;
  if (description) header.description = description;
  if (basedOn) {
    const id = builtIns.find((b) => b.toLowerCase() === basedOn.toLowerCase());
    if (id) header.basedOn = id;
    else problems.push(`"basedOn": there is no "${basedOn}"${didYouMean(basedOn, builtIns)}. Use one of: ${builtIns.join(', ')}.`);
  }
  return header;
}

/** "#5fa8f0", or "#5fa8f0cc" when it is see-through; null when it isn't a colour. Takes #rgb and #rgba, capitals and a missing # too. */
export function parseStyleColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let hex = value.trim().toLowerCase().replace(/^#/, '');
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
  if (hex.length === 8 && hex.endsWith('ff')) hex = hex.slice(0, 6);
  return hex.length === 6 || hex.length === 8 ? `#${hex}` : null;
}

/** ` (did you mean "frame"?)`, or nothing when no key is close. */
export function didYouMean(key: string, keys: readonly string[]): string {
  const plain = squash(key);
  let best: string | null = null;
  let bestOff = Infinity;
  for (const candidate of keys) {
    const off = editDistance(plain, squash(candidate));
    if (off < bestOff) [best, bestOff] = [candidate, off];
  }
  return best !== null && bestOff <= Math.max(1, Math.floor(plain.length / 3)) ? ` (did you mean "${best}"?)` : '';
}

/** A file name for a style's name that Windows takes and no other style has: "ocean-night.json", then "ocean-night-2.json". */
export function styleFileName(name: string, taken: readonly string[]): string {
  const plain = name
    .normalize('NFKD')
    // Accents come apart from their letters: "é" is saved as "e".
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-+|-+$/g, '');
  // Windows keeps these names for devices, whatever their extension.
  const base = !plain || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(plain) ? `my-style${plain && `-${plain}`}` : plain;
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? `-${n}` : ''}.json`;
    if (!used.has(file)) return file;
  }
}
