/**
 * Searching the passive tree: by name, by what a passive does (its stats, and
 * the stats of the options it offers), by kind ("keystone", "jewel socket")
 * and by ascendancy. Every word typed has to be found somewhere on the
 * passive; "quoted words" have to be found together.
 */
import type { TreeNode, TreeNodeKind } from './tree';

export const KIND_WORDS: Record<TreeNodeKind, string> = {
  normal: 'small passive',
  notable: 'notable',
  keystone: 'keystone',
  jewel: 'jewel socket',
  attribute: 'attribute',
  bonus: 'bonus passive',
  classStart: 'class start',
  ascendancyStart: 'ascendancy start',
};

/** Keystones first, then notables, jewel sockets and the rest. */
const KIND_ORDER: Record<TreeNodeKind, number> = { keystone: 0, notable: 1, jewel: 2, bonus: 3, attribute: 4, normal: 5, ascendancyStart: 6, classStart: 7 };

export interface PassiveHit {
  node: TreeNode;
  /** The line that matched the most words: a stat, or an option's ("Option: its stat"). */
  line?: string;
  /** All the words are in the name. */
  inName: boolean;
}

/** The words to find: lower-case, "quoted words" kept together. */
export function searchWords(query: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"?|(\S+)/g;
  for (let m = re.exec(query.toLowerCase()); m; m = re.exec(query.toLowerCase())) {
    const word = (m[1] ?? m[2] ?? '').trim();
    if (word) out.push(word);
  }
  return out;
}

/** The passives the query finds, best first: one named exactly that, then by kind (keystones first), name matches first. */
export function searchPassives(nodes: readonly TreeNode[], query: string): PassiveHit[] {
  const words = searchWords(query);
  if (!words.length || words.join(' ').length < 2) return [];
  const phrase = words.join(' ');
  const hits: (PassiveHit & { rank: number })[] = [];
  for (const node of nodes) {
    if (node.kind === 'classStart' || node.kind === 'ascendancyStart') continue;
    const name = node.name.toLowerCase();
    const lines = [...node.stats, ...(node.options ?? []).flatMap((o) => (o.stats.length ? o.stats.map((s) => `${o.name}: ${s}`) : [o.name]))];
    const all = [name, ...lines.map((l) => l.toLowerCase()), KIND_WORDS[node.kind], (node.ascendancy ?? '').toLowerCase()].join('\n');
    if (!words.every((w) => all.includes(w))) continue;
    const inName = words.every((w) => name.includes(w));
    let line: string | undefined;
    let best = 0;
    for (const l of lines) {
      const low = l.toLowerCase();
      const n = words.filter((w) => low.includes(w)).length;
      if (n > best) {
        best = n;
        line = l;
      }
    }
    const rank = name === phrase ? 0 : name.startsWith(phrase) ? 1 : inName ? 2 : 3;
    hits.push({ node, ...(line ? { line } : {}), inName, rank });
  }
  // A passive named exactly that first; then keystones, notables, sockets, small passives; name matches first in each.
  hits.sort(
    (a, b) =>
      Number(a.rank !== 0) - Number(b.rank !== 0) || KIND_ORDER[a.node.kind] - KIND_ORDER[b.node.kind] || a.rank - b.rank || a.node.name.localeCompare(b.node.name),
  );
  return hits.map(({ rank: _rank, ...hit }) => hit);
}

/** A line cut into plain and matched parts, for drawing the matched words picked out. */
export function markWords(text: string, words: readonly string[]): { text: string; hit: boolean }[] {
  const low = text.toLowerCase();
  const hit = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    if (!w) continue;
    for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) hit.fill(true, i, i + w.length);
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; ) {
    let j = i;
    while (j < text.length && hit[j] === hit[i]) j++;
    out.push({ text: text.slice(i, j), hit: hit[i]! });
    i = j;
  }
  return out;
}

/** Matches that are the same passive in different places (the many "Evasion" small passives), as one entry. */
export interface PassiveHitGroup {
  hits: PassiveHit[];
}

/** Groups matches that read the same (kind, name and stats), keeping the order of their first one. */
export function groupHits(hits: readonly PassiveHit[]): PassiveHitGroup[] {
  const byKey = new Map<string, PassiveHitGroup>();
  const out: PassiveHitGroup[] = [];
  for (const hit of hits) {
    const n = hit.node;
    // Notables and keystones are one of a kind; sockets and small passives repeat.
    const key = n.kind === 'notable' || n.kind === 'keystone' ? `#${n.id}` : `${n.kind}|${n.name}|${n.ascendancy ?? ''}|${n.stats.join('|')}`;
    let group = byKey.get(key);
    if (!group) {
      byKey.set(key, (group = { hits: [] }));
      out.push(group);
    }
    group.hits.push(hit);
  }
  return out;
}
