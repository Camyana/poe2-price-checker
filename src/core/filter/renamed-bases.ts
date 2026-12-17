import { blocks, type FilterBlock, type FilterDocument } from './document';
import { categoryKey } from './tiers';

/**
 * Items the game renamed. A filter that still names the old item will not
 * load: PoE2 stops with "No base types found exactly matching …".
 * Patch 1.0.1 (Dec 2026) renamed the Crimson reforging currencies; poe2db
 * redirects each old name to its new one.
 */
export const RENAMED_BASES: Readonly<Record<string, string>> = {
  'Crimson Copper': 'Sanguar Resin',
  'Crimson Silver': 'Sanguar Oil',
  'Crimson Leather': 'Sanguar Thread',
};

export interface BaseRename {
  from: string;
  to: string;
  /** Line of the rule's header, 1-based. */
  line: number;
  /** True when the old name was dropped because the new one was already placed. */
  dropped: boolean;
}

/**
 * Swaps renamed items for their new names in every BaseType list, switched
 * off rules included. When the new name is already in the same list, or in a
 * later rule of the same tier list (the designer already re-tiered it from
 * fresh prices), the old name is dropped instead, so the earlier, stale tier
 * does not shadow it.
 */
export function migrateRenamedBases(doc: FilterDocument, renames: Readonly<Record<string, string>> = RENAMED_BASES): BaseRename[] {
  const all = blocks(doc);
  const listedBefore = new Map<FilterBlock, Set<string>>();
  for (const block of all) {
    listedBefore.set(block, new Set(block.lines.filter((l) => l.keyword === 'BaseType').flatMap((l) => l.values)));
  }
  const placedLater = (block: FilterBlock, name: string) => {
    const key = categoryKey(block);
    return all.some((b) => b.id > block.id && categoryKey(b) === key && listedBefore.get(b)!.has(name));
  };

  const changes: BaseRename[] = [];
  for (const block of all) {
    for (const line of block.lines) {
      if (line.keyword !== 'BaseType' || !line.values.some((v) => v in renames)) continue;
      const values: string[] = [];
      const quoted: boolean[] = [];
      line.values.forEach((value, i) => {
        const to = renames[value];
        if (to === undefined) {
          values.push(value);
          quoted.push(line.quoted[i]!);
          return;
        }
        const dropped = line.values.includes(to) || values.includes(to) || placedLater(block, to);
        changes.push({ from: value, to, line: block.line, dropped });
        if (dropped) return;
        values.push(to);
        quoted.push(true);
      });
      // A list must name something: if every name was dropped, keep the new names here.
      if (!values.length) {
        for (const change of changes) if (change.line === block.line && change.dropped && !values.includes(change.to)) {
          change.dropped = false;
          values.push(change.to);
          quoted.push(true);
        }
      }
      // Keep the list alphabetical, as generated filters do.
      const order = values.map((v, i) => [v, quoted[i]!] as const).sort((a, b) => a[0].localeCompare(b[0]));
      line.values = order.map((o) => o[0]);
      line.quoted = order.map((o) => o[1]);
      line.raw = undefined;
    }
  }
  return changes;
}
