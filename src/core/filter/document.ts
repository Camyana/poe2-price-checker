import { isKnownKeyword, type Visibility } from './constants';
import { quote, tokenize } from './tokens';

/**
 * A loot filter file as an editable document that writes back byte-for-byte
 * identical text for everything you did not change: comments, spacing, rule
 * order and line endings survive a load/save round trip.
 */

/** One "Keyword [operator] values… [# comment]" line inside a block. */
export interface BlockLine {
  keyword: string;
  operator?: string;
  values: string[];
  /** Which values were written in quotes. */
  quoted: boolean[];
  comment?: string;
  indent: string;
  /** Original text (without a disabled block's leading "#"). Cleared when edited. */
  raw?: string;
}

export interface FilterBlock {
  kind: 'block';
  /** Stable index of the block in the file, used as an id by the UI. */
  id: number;
  visibility: Visibility;
  /** False for a commented-out block such as "#Show …". */
  enabled: boolean;
  /** Text after the "#" on the header line, if any. */
  headerComment?: string;
  /** NeverSink-style tags from the header comment: "$type->currency $tier->a". */
  type?: string;
  tier?: string;
  /** Original header text (without a disabled block's "#"). Cleared when edited. */
  rawHeader?: string;
  lines: BlockLine[];
  /** Original line number of the header, 1-based. */
  line: number;
}

/** Lines between blocks (comments, blank lines, section banners). */
export interface RawChunk {
  kind: 'raw';
  lines: string[];
}

export type FilterNode = FilterBlock | RawChunk;

export interface FilterDocument {
  nodes: FilterNode[];
  eol: '\r\n' | '\n';
  bom: boolean;
  /** True when the file did not end with a newline. */
  noFinalNewline: boolean;
}

const HEADER = /^(\s*)(#)?(Show|Hide|Minimal)(?=\s|#|$)(.*)$/;
const OPERATOR = /^(==|!=|<=|>=|=|<|>|!)(.*)$/;

export function parseFilter(text: string): FilterDocument {
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const noFinalNewline = text.length > 0 && !text.endsWith('\n');
  const lines = text.split(/\r?\n/);
  if (!noFinalNewline) lines.pop();

  const nodes: FilterNode[] = [];
  let raw: RawChunk | null = null;
  let block: FilterBlock | null = null;
  let nextId = 0;

  const pushRaw = (line: string) => {
    block = null;
    if (!raw) nodes.push((raw = { kind: 'raw', lines: [] }));
    raw.lines.push(line);
  };

  lines.forEach((line, index) => {
    const header = HEADER.exec(line);
    // A header line starts a new block. "#Show" counts only directly after a blank
    // line or another block, so prose like "#Show me" inside comments is left alone.
    if (header && (!header[2] || header[1] === '')) {
      const enabled = !header[2];
      const rest = header[4] ?? '';
      if (enabled || looksLikeDisabledHeader(rest)) {
        raw = null;
        block = {
          kind: 'block',
          id: nextId++,
          visibility: header[3] as Visibility,
          enabled,
          rawHeader: enabled ? line : line.replace('#', ''),
          lines: [],
          line: index + 1,
        };
        const comment = rest.includes('#') ? rest.slice(rest.indexOf('#') + 1) : undefined;
        setHeaderComment(block, comment);
        block.rawHeader = enabled ? line : line.replace('#', '');
        nodes.push(block);
        return;
      }
    }
    if (block && line.trim() !== '') {
      const parsed = parseBlockLine(block.enabled ? line : line.replace(/^(\s*)#/, '$1'));
      const disabledOk = block.enabled || /^\s*#/.test(line);
      if (parsed && disabledOk) {
        block.lines.push(parsed);
        return;
      }
      // An enabled block keeps stray comment lines inside it.
      if (block.enabled && /^\s*#/.test(line)) {
        block.lines.push({ keyword: '', values: [], quoted: [], indent: '', raw: line });
        return;
      }
      // So does a switched-off one ("#\t#~PlayEffect Red": a hidden rule's tucked-away beam, commented out).
      const inner = line.replace(/^(\s*)#/, '$1');
      if (!block.enabled && /^\s*#/.test(line) && /^\s*#/.test(inner)) {
        block.lines.push({ keyword: '', values: [], quoted: [], indent: '', raw: inner });
        return;
      }
    }
    pushRaw(line);
  });
  return { nodes, eol, bom, noFinalNewline };
}

function looksLikeDisabledHeader(rest: string): boolean {
  return rest.trim() === '' || /^\s*#/.test(rest);
}

/** Reads one rule line ("PlayEffect Red Temp"), or null when it is not one. */
export function parseRuleLine(line: string): BlockLine | null {
  return parseBlockLine(line);
}

function parseBlockLine(line: string): BlockLine | null {
  const m = /^(\s*)([A-Za-z]+)(.*)$/.exec(line);
  if (!m || !isKnownKeyword(m[2]!)) return null;
  const { tokens, quoted, comment } = tokenize(m[3]!);
  let operator: string | undefined;
  const first = tokens[0];
  if (first !== undefined && !quoted[0]) {
    const op = OPERATOR.exec(first);
    if (op) {
      operator = op[1];
      if (op[2]) {
        tokens[0] = op[2];
      } else {
        tokens.shift();
        quoted.shift();
      }
    }
  }
  return { keyword: m[2]!, operator, values: tokens, quoted, comment, indent: m[1]!, raw: line };
}

function setHeaderComment(block: FilterBlock, comment: string | undefined): void {
  block.headerComment = comment;
  block.type = /\$type->(\S+)/.exec(comment ?? '')?.[1];
  block.tier = /\$tier->(\S+)/.exec(comment ?? '')?.[1];
}

export function serializeFilter(doc: FilterDocument): string {
  const out: string[] = [];
  for (const node of doc.nodes) {
    if (node.kind === 'raw') {
      out.push(...node.lines);
      continue;
    }
    const prefix = node.enabled ? '' : '#';
    out.push(prefix + (node.rawHeader ?? formatHeader(node)));
    for (const line of node.lines) out.push(prefix + (line.raw ?? formatLine(line)));
  }
  const body = out.join(doc.eol) + (doc.noFinalNewline ? '' : doc.eol);
  return (doc.bom ? '﻿' : '') + body;
}

function formatHeader(block: FilterBlock): string {
  return block.visibility + (block.headerComment !== undefined ? ` #${block.headerComment}` : '');
}

export function formatLine(line: BlockLine): string {
  const parts = [line.keyword];
  if (line.operator) parts.push(line.operator);
  line.values.forEach((v, i) => parts.push(quote(v, line.quoted[i])));
  const comment = line.comment !== undefined ? ` #${line.comment}` : '';
  return line.indent + parts.join(' ') + comment;
}

// ---------------------------------------------------------------------------
// Helpers for editing blocks. Each one clears the cached raw text it touches.

export function blocks(doc: FilterDocument): FilterBlock[] {
  return doc.nodes.filter((n): n is FilterBlock => n.kind === 'block');
}

export function findLine(block: FilterBlock, keyword: string): BlockLine | undefined {
  return block.lines.find((l) => l.keyword === keyword);
}

export function setVisibility(block: FilterBlock, visibility: Visibility): void {
  if (block.visibility === visibility) return;
  block.visibility = visibility;
  block.rawHeader = undefined;
}

export function setEnabled(block: FilterBlock, enabled: boolean): void {
  block.enabled = enabled;
}

/**
 * Sets (or with `values === null`, removes) a line by keyword. New lines go
 * before a trailing Continue and reuse the block's indentation.
 */
export function setLine(block: FilterBlock, keyword: string, values: string[] | null, operator?: string): void {
  const index = block.lines.findIndex((l) => l.keyword === keyword);
  if (values === null) {
    if (index !== -1) block.lines.splice(index, 1);
    return;
  }
  const quoted = values.map((v) => keyword === 'BaseType' || keyword === 'Class' || /\s/.test(v));
  if (index !== -1) {
    const line = block.lines[index]!;
    Object.assign(line, { values, quoted, operator: operator ?? line.operator, raw: undefined });
    return;
  }
  const indent = block.lines.find((l) => l.keyword)?.indent ?? '\t';
  const line: BlockLine = { keyword, operator, values, quoted, indent };
  const continueAt = block.lines.findIndex((l) => l.keyword === 'Continue');
  block.lines.splice(continueAt === -1 ? block.lines.length : continueAt, 0, line);
}

/** Puts a condition line right after the last existing condition. */
export function insertCondition(block: FilterBlock, line: BlockLine): void {
  let at = 0;
  block.lines.forEach((l, i) => {
    if (l.keyword && !isAction(l.keyword)) at = i + 1;
  });
  block.lines.splice(at, 0, line);
}

function isAction(keyword: string): boolean {
  return keyword.startsWith('Set') || keyword.startsWith('Play') || keyword.includes('Sound') ||
    keyword === 'MinimapIcon' || keyword === 'Continue';
}

export function hasContinue(block: FilterBlock): boolean {
  return block.lines.some((l) => l.keyword === 'Continue');
}
