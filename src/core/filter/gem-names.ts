/**
 * Uncut gem names. Each gem level is a base of its own ("Uncut Skill Gem
 * (Level 18)", as the trade site and the ground label write it), and a
 * filter tiers them by level: NeverSink's rules say `BaseType "Uncut Skill
 * Gem"` (a part of the name) with `GemLevel 18`. A tier list by name, such
 * as currency's, is for other item classes, so a gem level put there
 * catches nothing: gem-levels.ts gives the level a look of its own instead.
 */

export interface LevelledGem {
  /** "Uncut Skill Gem (Level 18)", the gem's full base name. */
  name: string;
  /** The part every level shares, which a filter names: "Uncut Skill Gem". */
  base: string;
  itemClass: string;
  level: number;
}

const GEM_CLASSES: Readonly<Record<string, string>> = {
  'Uncut Skill Gem': 'Uncut Skill Gems',
  'Uncut Spirit Gem': 'Uncut Spirit Gems',
  'Uncut Support Gem': 'Uncut Support Gems',
};

/** "Uncut Skill Gem", "Uncut Spirit Gem", "Uncut Support Gem". */
export const UNCUT_GEM_BASES: readonly string[] = Object.keys(GEM_CLASSES);

const LEVELLED = /^(Uncut (?:Skill|Spirit|Support) Gem) \(Level (\d{1,2})\)$/;

/** The uncut gem a full name stands for, or undefined for any other item. */
export function levelledGem(name: string): LevelledGem | undefined {
  const m = LEVELLED.exec(name.trim());
  if (!m) return undefined;
  const base = m[1]!;
  const level = Number(m[2]);
  return { name: `${base} (Level ${level})`, base, itemClass: GEM_CLASSES[base]!, level };
}

/** Stops a gem level going into a tier list by name, where it would catch nothing. */
export function refuseGemLevelName(name: string): void {
  const gem = levelledGem(name);
  if (gem) throw new Error(`Uncut gems are tiered by gem level, not in lists by name: give ${gem.name} its look on the Items page.`);
}
