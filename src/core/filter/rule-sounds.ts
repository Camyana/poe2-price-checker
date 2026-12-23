import { formatLine, parseRuleLine, type BlockLine, type FilterBlock } from './document';
import type { SoundChoice } from './item-sounds';
import { asShown, editAsShown } from './strictness';
import { applyStyle, readStyle, type CustomSound } from './style';
import { clampVolume, MAX_ALERT_VOLUME } from './tts';

/**
 * The sound a rule plays, and giving a whole tier's rules another: one of
 * the game's alerts, nothing, or one of the player's own files. A picked file
 * is a CustomAlertSoundOptional line over the rule's own alert, which the
 * game falls back to when the file is gone (pathofexile.com/item-filter/about).
 *
 * The first change writes the rule's own sound lines down as comments, each
 * where its line is, so "Default" puts back exactly what the filter had:
 *
 *   # @sound was PlayAlertSound 6 300
 *   # @sound was CustomAlertSound "voices/herald/_Woah Jackpot.mp3" 300
 *   # @sound was none
 */
const WAS = /^(\s*)#\s*@sound was\s+(.*)$/;
/** v0.1.15 wrote only a replaced file down, without its keyword, and only while another file played. */
const OLD_WAS = /^(\s*#\s*@sound was\s+)(".*)$/;

const isFileLine = (l: BlockLine) => /^CustomAlertSound(Optional)?$/.test(l.keyword);
const isSoundLine = (l: BlockLine) => isFileLine(l) || /^PlayAlertSound(Positional)?$/.test(l.keyword);
const isMark = (l: BlockLine) => !l.keyword && WAS.test(l.raw ?? '');
const isOldMark = (l: BlockLine) => !l.keyword && OLD_WAS.test(l.raw ?? '');
/** A file v0.1.15 put on a rule that had none, which it left no comment for: this is the folder the app copies added files to. */
const isOldPick = (l: BlockLine) => l.keyword === 'CustomAlertSoundOptional' && !!l.values[0]?.startsWith('sounds/');

const comment = (raw: string): BlockLine => ({ keyword: '', values: [], quoted: [], indent: '', raw });

/** A rule's lines with its own sound written down, unless an earlier change did that already. */
function remember(lines: BlockLine[]): BlockLine[] {
  const old = lines.some(isOldMark);
  if (!old && lines.some(isMark)) return lines;
  const out = lines.flatMap((l) => {
    if (isOldMark(l)) return [comment(l.raw!.replace(OLD_WAS, '$1CustomAlertSound $2'))];
    if (!isSoundLine(l) || (old ? isFileLine(l) : isOldPick(l))) return [l];
    return [comment(`${l.indent}# @sound was ${(l.raw ?? formatLine(l)).slice(l.indent.length)}`), l];
  });
  if (out.some(isMark)) return out;
  const end = out.findIndex((l) => isSoundLine(l) || l.keyword === 'Continue');
  out.splice(end < 0 ? out.length : end, 0, comment(`${out.find((l) => l.keyword)?.indent ?? '\t'}# @sound was none`));
  return out;
}

/** A rule's lines with the filter's own sound back in its place, and the comments gone. */
function restored(lines: BlockLine[]): BlockLine[] {
  return remember(lines).flatMap((l) => {
    if (!isMark(l)) return isSoundLine(l) ? [] : [l];
    const [, indent, text] = WAS.exec(l.raw!)!;
    const line = parseRuleLine(indent! + text!);
    return line && isSoundLine(line) ? [line] : [];
  });
}

/** What a rule plays (a hidden one: once it shows): its sound file if it has one, else its alert; undefined when it is silent. */
export function ruleSound(block: FilterBlock): SoundChoice | undefined {
  const { alertSound, customSound } = readStyle(asShown(block));
  if (customSound && customSound !== 'none') return { file: customSound.file, volume: customSound.volume ?? 100 };
  if (alertSound && alertSound !== 'none') return { alert: alertSound.id, volume: alertSound.volume ?? 100 };
  return undefined;
}

/** What the filter plays there by itself, whatever was picked since. */
export function defaultSound(block: FilterBlock): SoundChoice | undefined {
  if (!isSoundChanged(block)) return ruleSound(block);
  const shown = asShown(block);
  return ruleSound({ ...shown, visibility: 'Show', lines: restored(shown.lines) });
}

/** Whether the rule's sound was changed, so there is one of the filter's own to go back to. */
export function isSoundChanged(block: FilterBlock): boolean {
  return asShown(block).lines.some((l) => isMark(l) || isOldPick(l));
}

/** Writes a rule's own sound down before a change to it, so clearRuleSound can bring it back. */
export function rememberSound(block: FilterBlock): void {
  editAsShown(block, () => (block.lines = remember(block.lines)));
}

/** Makes a rule play a file, one of the game's alerts, or nothing. */
export function setRuleSound(block: FilterBlock, sound: SoundChoice): void {
  editAsShown(block, () => {
    block.lines = remember(block.lines);
    if (sound.file) return setFile(block, { file: sound.file, volume: sound.volume, optional: true });
    const old = readStyle(block).alertSound;
    const positional = old && old !== 'none' ? old.positional : undefined;
    applyStyle(block, { customSound: undefined, alertSound: sound.alert ? { id: sound.alert, volume: sound.volume, positional } : 'none' });
  });
}

/** Swaps the rule's sound file where its line is, so the lines around it keep their order. */
function setFile(block: FilterBlock, sound: CustomSound): void {
  const at = block.lines.findIndex(isFileLine);
  applyStyle(block, { customSound: sound });
  const now = block.lines.findIndex(isFileLine);
  if (at >= 0 && now >= 0) block.lines.splice(at, 0, ...block.lines.splice(now, 1));
}

/** Puts back the sound the filter itself has for a rule, byte for byte. */
export function clearRuleSound(block: FilterBlock): void {
  if (isSoundChanged(block)) editAsShown(block, () => (block.lines = restored(block.lines)));
}

/** Gives a new rule styled after another that one's own sound to go back to as well. */
export function copySoundMemory(from: FilterBlock, to: FilterBlock): void {
  if (from.visibility === 'Hide' || to.visibility === 'Hide' || !isSoundChanged(from)) return;
  const at = to.lines.findIndex(isSoundLine);
  const lines = from.lines.filter((l) => isSoundLine(l) || isMark(l)).map((l) => ({ ...l, values: [...l.values], quoted: [...l.quoted] }));
  to.lines = to.lines.filter((l) => !isSoundLine(l));
  to.lines.splice(at < 0 ? to.lines.length : at, 0, ...lines);
}

/** The one sound a tier's showing rules share, or that they differ. `usual` is what most of them play. `of` reads a rule's sound. */
export function sharedSound(rules: FilterBlock[], of: (block: FilterBlock) => SoundChoice | undefined = ruleSound): { mixed: boolean; sound?: SoundChoice; usual?: SoundChoice } {
  const showing = rules.filter((b) => b.enabled && b.visibility !== 'Hide');
  const counts = new Map<string, { sound?: SoundChoice; n: number }>();
  for (const block of showing.length ? showing : rules) {
    const sound = of(block);
    const key = sound ? (sound.file ?? `#${sound.alert}`) : '';
    const seen = counts.get(key);
    if (seen) seen.n++;
    else counts.set(key, { sound, n: 1 });
  }
  const mixed = counts.size > 1;
  const heard = [...counts.values()].filter((c) => c.sound).sort((a, b) => b.n - a.n);
  return { mixed, sound: mixed ? undefined : [...counts.values()][0]?.sound, usual: heard[0]?.sound };
}

/** The volume to start a new pick at: as loud as what it replaces, else the game's loudest. */
export function startVolume(sound: SoundChoice | undefined): number {
  return clampVolume(sound?.volume ?? MAX_ALERT_VOLUME);
}
