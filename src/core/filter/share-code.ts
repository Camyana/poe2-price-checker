import { blocks, parseFilter, serializeFilter } from './document';
import { asShown, editAsShown } from './strictness';
import { applyStyle, readStyle } from './style';
import { tokenize } from './tokens';
import { clampVolume, isReactionClip, MAX_ALERT_VOLUME } from './tts';
import { clipFileName, isVoiceId, isVoiceScale, type VoiceScale } from './voices';

/**
 * Share codes: a whole loot filter as one line of text to paste to a friend,
 * who pastes it into their own copy of the app. The code holds the filter
 * itself, so there is no server and it works for good.
 *
 *   BUDDY1-KLUv/WTKAX0…-
 *
 * "1" says how the rest is packed: version 1 is packShared's text, squeezed
 * by zstd against a fixed dictionary of NeverSink filters, so a code mostly
 * holds what is different (src/main/filter-share.ts), as plain base64. The
 * closing "-" tells a whole code from one that was cut short.
 *
 * Codes people have already sent must keep opening: never change what a
 * version means, or its dictionary. Add a version instead.
 */
export const SHARE_VERSION = 1;

/** The most text a code may unpack to; the biggest filters are around half a megabyte. */
export const MAX_SHARED_BYTES = 8 * 1024 * 1024;
/** Discord's limit for one message without Nitro (Dec 2026); a longer paste is sent as a text file. */
export const DISCORD_MESSAGE_LENGTH = 2000;

/** How the filter speaks, which the app keeps in its settings and not in the file. Unset: the app's defaults. */
export interface SharedVoice {
  /** Spoken names are switched off. */
  off?: boolean;
  /** Parent tiers that keep their tier's sound. */
  offTiers?: string[];
  /** Those of `offTiers` that went quiet for a sound picked instead (TtsSettings.namesReplaced). */
  replaced?: string[];
  /** Voice pack id. */
  id?: string;
  scale?: VoiceScale;
  volume?: number;
}

export interface SharedFilter {
  /** The filter's name, without ".filter". */
  name: string;
  /** The filter as the player edits it: no [SAY], [SOUND] or [BORDER] rules, which saving writes again. */
  text: string;
  voice?: SharedVoice;
}

/** A share code that can't be opened; the message says why in the player's words. */
export class ShareCodeError extends Error {}

// ---------------------------------------------------------------------------
// The code's text

export function formatShareCode(base64: string, version = SHARE_VERSION): string {
  return `BUDDY${version}-${base64.replace(/=+$/, '')}-`;
}

/**
 * Finds the code in whatever was pasted: a whole chat message, with the code
 * in backticks or broken over lines, is fine.
 */
export function findShareCode(pasted: string): { version: number; base64: string; whole: boolean } | undefined {
  // Zero-width characters come along when copying from some chats.
  const text = pasted.replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
  const whole = /BUDDY(\d{1,4})-([A-Za-z0-9+/\s]+)-/i.exec(text);
  const m = whole ?? /BUDDY(\d{1,4})-([A-Za-z0-9+/]*)/i.exec(text);
  return m ? { version: Number(m[1]), base64: m[2]!.replace(/\s+/g, ''), whole: !!whole } : undefined;
}

// ---------------------------------------------------------------------------
// What a code holds: a line of JSON (name, voice), then the filter

const HEADER = /^(Show|Hide|Minimal)\b/;

/**
 * Takes the "#" off every line of a switched-off rule and marks its header
 * "~" instead: "#Show…", "#\tRarity Rare" become "~Show…", "\tRarity Rare".
 * The strictness slider switches hundreds of rules on or off, and this way
 * their lines are the same text either way, which is what keeps codes short.
 * A blank line or the next rule ends a switched-off one; before anything
 * else, a "~" line does.
 */
export function foldOffRules(text: string): string {
  const out: string[] = [];
  let off = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('#') && HEADER.test(line.slice(1))) {
      off = true;
      out.push(`~${line.slice(1)}`);
      continue;
    }
    // A bare "#" would come out blank, and "#Show" is a header: neither is taken off here.
    if (off && line.length > 1 && line.startsWith('#')) {
      const inner = line.slice(1);
      out.push(inner.startsWith('~') ? `~${inner}` : inner);
      continue;
    }
    if (off && line !== '' && !HEADER.test(line)) out.push('~');
    off = false;
    out.push(line.startsWith('~') ? `~${line}` : line);
  }
  return out.join('\n');
}

/** Undoes foldOffRules exactly. */
export function unfoldOffRules(text: string): string {
  const out: string[] = [];
  let off = false;
  for (const line of text.split('\n')) {
    if (line === '~') {
      off = false;
      continue;
    }
    if (line.startsWith('~') && HEADER.test(line.slice(1))) {
      off = true;
      out.push(`#${line.slice(1)}`);
      continue;
    }
    if (line === '' || HEADER.test(line)) off = false;
    const plain = line.startsWith('~~') ? line.slice(1) : line;
    out.push(off ? `#${plain}` : plain);
  }
  return out.join('\n');
}

/** The text a version 1 code squeezes. */
export function packShared(shared: SharedFilter): string {
  const text = shared.text.replace(/^\ufeff/, '');
  const crlf = text.includes('\r\n');
  const voice = cleanVoice(shared.voice);
  const head = { name: shared.name, ...(crlf ? { crlf } : {}), ...(voice ? { voice } : {}) };
  return `${JSON.stringify(head)}\n${foldOffRules(crlf ? text.replace(/\r\n/g, '\n') : text)}`;
}

export function unpackShared(packed: string): SharedFilter {
  const end = packed.indexOf('\n');
  let head: Record<string, unknown>;
  try {
    head = JSON.parse(packed.slice(0, end)) as Record<string, unknown>;
  } catch {
    throw new ShareCodeError('That code does not hold a loot filter.');
  }
  const text = unfoldOffRules(packed.slice(end + 1));
  if (!head || typeof head !== 'object' || !/^\s*(Show|Hide)\b/m.test(text)) throw new ShareCodeError('That code does not hold a loot filter.');
  const voice = cleanVoice(head.voice);
  return {
    name: typeof head.name === 'string' && head.name.trim() ? head.name.trim() : 'Shared filter',
    text: head.crlf === true ? text.replace(/\n/g, '\r\n') : text,
    ...(voice ? { voice } : {}),
  };
}

/** Only what is well formed: a code can come from anyone. Undefined when nothing is left. */
function cleanVoice(value: unknown): SharedVoice | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const tiers = (list: unknown) => (Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string' && /^[a-z]{1,12}$/.test(t)).slice(0, 20) : []);
  const offTiers = tiers(v.offTiers);
  const replaced = tiers(v.replaced).filter((t) => offTiers.includes(t));
  const out: SharedVoice = {
    ...(v.off === true ? { off: true } : {}),
    ...(offTiers.length ? { offTiers } : {}),
    ...(replaced.length ? { replaced } : {}),
    ...(typeof v.id === 'string' && isVoiceId(v.id) ? { id: v.id } : {}),
    ...(isVoiceScale(v.scale) ? { scale: v.scale } : {}),
    ...(typeof v.volume === 'number' && Number.isFinite(v.volume) ? { volume: clampVolume(v.volume) } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------------------
// Sound files, which a code can't carry

const SOUND_LINE = /^([\s#~]*(?:@sound was\s+)?)CustomAlertSound(Optional)?(?=[\s"]|$)(.*)$/i;
const MENTIONS_SOUND = /CustomAlertSound|@sound/i;
const IMPORT_LINE = /^\s*Import\b/i;

/** The alert a rule falls back to when its sound file is missing and it has no alert of its own: NeverSink's for a good drop. */
const FALLBACK_ALERT = '2';

/** Whether a sound's path stays in the filter folder. Anything else (a drive, a network share) is no business of a shared filter. */
function staysInFolder(path: string): boolean {
  // "a.mp3;b.mp3" is "or this file" (pathofexile.com/item-filter/about).
  return path.split(';').every((p) => !/[:\u0000-\u001f]/.test(p) && !/^[/\\]/.test(p) && !p.split(/[/\\]/).includes('..'));
}

/** The files a filter plays, by their path from the filter folder, each once. Off and hidden rules count too. */
export function customSoundFiles(text: string): string[] {
  const files = new Set<string>();
  for (const block of blocks(parseFilter(text))) {
    const sound = readStyle(asShown(block)).customSound;
    if (sound && sound !== 'none') files.add(sound.file);
  }
  for (const [, file] of text.matchAll(/^#\s*@sound\s+(?:unique\s+)?"[^"]*"\s+"([^"]+)"/gm)) files.add(file!);
  return [...files];
}

/**
 * Of a filter's sound files, the player's own: not a voice pack's, and not a
 * reaction clip ("_Woah Jackpot.mp3"), which every pack has its own of.
 */
export function ownSoundFiles(text: string): string[] {
  return customSoundFiles(text).filter((f) => !f.startsWith('voices/') && !isReactionClip(clipFileName(f)));
}

/**
 * Makes a filter from someone else safe to load here. The game refuses a
 * filter whose CustomAlertSound file is missing, so lines for files not in
 * `have` (paths from the filter folder) become CustomAlertSoundOptional, over
 * an alert of the game's. Paths that lead out of the folder go, and an Import
 * of another filter file, which the code doesn't hold, is commented out.
 */
export function settleShared(text: string, have: ReadonlySet<string>): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const known = new Set([...have].map((f) => f.toLowerCase()));
  const here = (file: string) => file.split(';').some((f) => known.has(f.replace(/\\/g, '/').toLowerCase()));
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (IMPORT_LINE.test(line)) {
      lines.push(`# ${line.trim()} (not in the share code)`);
      continue;
    }
    if (!MENTIONS_SOUND.test(line)) {
      lines.push(line);
      continue;
    }
    const sound = SOUND_LINE.exec(line);
    const values = tokenize(sound ? sound[3]! : line.replace(/^[\s#~]*/, '')).tokens;
    if (!values.every(staysInFolder)) continue;
    const file = values[0];
    if (!sound || sound[2] || !file || file === 'None' || here(file)) lines.push(line);
    else lines.push(`${sound[1]}CustomAlertSoundOptional${sound[3]}`);
  }
  const doc = parseFilter(lines.join(eol));
  let changed = false;
  for (const block of blocks(doc)) {
    const { alertSound, customSound } = readStyle(asShown(block));
    if (alertSound || !customSound || customSound === 'none' || here(customSound.file)) continue;
    editAsShown(block, () => applyStyle(block, { alertSound: { id: FALLBACK_ALERT, volume: customSound.volume ?? MAX_ALERT_VOLUME } }));
    changed = true;
  }
  return changed ? serializeFilter(doc) : lines.join(eol);
}
