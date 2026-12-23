import type { BlockLine, FilterBlock } from './document';
import type { SoundChoice } from './item-sounds';
import { asShown, editAsShown } from './strictness';
import { applyStyle, readStyle, type CustomSound } from './style';
import { quote, tokenize } from './tokens';
import { clampVolume, MAX_ALERT_VOLUME } from './tts';

/**
 * The sound a rule plays, and giving a whole tier's rules one of the
 * player's own files. A picked file is a CustomAlertSoundOptional line over
 * the rule's own alert, which the game falls back to when the file is gone
 * (pathofexile.com/item-filter/about). A rule that already played a file
 * remembers it in a comment, so taking the pick away brings that back:
 *
 *   # @sound was "voices/herald/_Woah Jackpot.mp3" 300
 */
const WAS = /^\s*#\s*@sound was\s+(.*)$/;

const isFileLine = (l: BlockLine) => /^CustomAlertSound(Optional)?$/.test(l.keyword);
const rememberedLine = (block: FilterBlock) => block.lines.findIndex((l) => !l.keyword && WAS.test(l.raw ?? ''));

/** What a rule plays (a hidden one: once it shows): its sound file if it has one, else its alert; undefined when it is silent. */
export function ruleSound(block: FilterBlock): SoundChoice | undefined {
  const { alertSound, customSound } = readStyle(asShown(block));
  if (customSound && customSound !== 'none') return { file: customSound.file, volume: customSound.volume ?? 100 };
  if (alertSound && alertSound !== 'none') return { alert: alertSound.id, volume: alertSound.volume ?? 100 };
  return undefined;
}

/** Whether the player picked the rule's sound file: there is a sound of the filter's own to go back to. */
export function hasPickedSound(block: FilterBlock): boolean {
  const custom = readStyle(asShown(block)).customSound;
  return !!custom && custom !== 'none' && (!!custom.optional || rememberedLine(block) >= 0);
}

/** Makes a rule play a file, one of the game's alerts, or nothing. */
export function setRuleSound(block: FilterBlock, sound: SoundChoice): void {
  editAsShown(block, () => writeSound(block, sound));
}

function writeSound(block: FilterBlock, sound: SoundChoice): void {
  if (!sound.file) {
    forget(block);
    const old = readStyle(block).alertSound;
    const positional = old && old !== 'none' ? old.positional : undefined;
    applyStyle(block, { customSound: undefined, alertSound: sound.alert ? { id: sound.alert, volume: sound.volume, positional } : 'none' });
    return;
  }
  const old = readStyle(block).customSound;
  const at = block.lines.findIndex(isFileLine);
  if (old && old !== 'none' && !old.optional && rememberedLine(block) < 0) {
    const was = `${quote(old.file, true)}${old.volume === undefined ? '' : ` ${old.volume}`}`;
    block.lines.splice(at, 0, { keyword: '', values: [], quoted: [], indent: '', raw: `${block.lines[at]!.indent}# @sound was ${was}` });
  }
  setFile(block, { file: sound.file, volume: sound.volume, optional: true });
}

/** Swaps the rule's sound file where its line is, so the lines around it keep their order. */
function setFile(block: FilterBlock, sound: CustomSound | undefined): void {
  const at = block.lines.findIndex(isFileLine);
  applyStyle(block, { customSound: sound });
  const now = block.lines.findIndex(isFileLine);
  if (at >= 0 && now >= 0) block.lines.splice(at, 0, ...block.lines.splice(now, 1));
}

/** Takes the player's file off a rule, back to what the filter played there before. */
export function clearRuleSound(block: FilterBlock): void {
  if (hasPickedSound(block)) editAsShown(block, () => setFile(block, forget(block)));
}

/** Drops the comment naming the file a rule played before, and returns that sound. */
function forget(block: FilterBlock): CustomSound | undefined {
  const at = rememberedLine(block);
  if (at < 0) return undefined;
  const [line] = block.lines.splice(at, 1);
  const { tokens } = tokenize(WAS.exec(line!.raw!)![1]!);
  if (!tokens[0]) return undefined;
  return { file: tokens[0], volume: tokens[1] === undefined ? undefined : clampVolume(Number(tokens[1])), optional: false };
}

/** The one sound a tier's showing rules share, or that they differ. `usual` is what most of them play. */
export function sharedSound(rules: FilterBlock[]): { mixed: boolean; sound?: SoundChoice; usual?: SoundChoice } {
  const showing = rules.filter((b) => b.enabled && b.visibility !== 'Hide');
  const counts = new Map<string, { sound?: SoundChoice; n: number }>();
  for (const block of showing.length ? showing : rules) {
    const sound = ruleSound(block);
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
